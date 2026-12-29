'use strict';

// Frames contain 484 row-major samples. Imported transparency is stored as -1.
const badgeImages = (() => {
  const width = 44,
    height = 11;
  function boardIndex(i, turn) {
    if (!turn) return i;
    const x = i % height,
      y = Math.floor(i / height);
    return turn < 0 ? x * width + (width - 1 - y) : (height - 1 - x) * width + y;
  }
  const invalid = () => {
    throw new Error('Invalid or incomplete GIF.');
  };

  function fit(samples, w, h, portrait = h > w) {
    const targetW = portrait ? height : width,
      targetH = portrait ? width : height;
    const scale = Math.min(1, targetW / w, targetH / h);
    const cols = Math.max(1, Math.round(w * scale)),
      rows = Math.max(1, Math.round(h * scale));
    const dx = (targetW - cols) >> 1,
      dy = (targetH - rows) >> 1;
    const frame = new Int16Array(width * height).fill(-1);
    for (let y = 0; y < rows; y++) {
      const row = Math.floor(((y + 0.5) * h) / rows) * w;
      for (let x = 0; x < cols; x++) {
        frame[(y + dy) * targetW + x + dx] = samples[row + Math.floor(((x + 0.5) * w) / cols)];
      }
    }
    return frame;
  }

  function intensity(r, g, b, a = 255) {
    // Preserve saturated single-color LEDs. -1 denotes transparency or padding.
    return a ? Math.round((Math.max(r, g, b) * a) / 255) : -1;
  }

  function unpack(bytes, bits, size) {
    if (bits < 2 || bits > 8) invalid();
    const clear = 1 << bits,
      end = clear + 1;
    const output = new Uint8Array(size);
    const prefix = new Uint16Array(4096),
      suffix = new Uint8Array(4096);
    const stack = new Uint8Array(4096);
    let offset = 0,
      pos = 0,
      width = bits + 1,
      next = end + 1,
      last = -1,
      first = 0;
    while (pos < size) {
      if (offset + width > bytes.length * 8) invalid();
      const p = offset >> 3;
      const word = bytes[p] | (bytes[p + 1] << 8) | (bytes[p + 2] << 16);
      const code = (word >> (offset & 7)) & ((1 << width) - 1);
      offset += width;
      if (code === clear) {
        width = bits + 1;
        next = end + 1;
        last = -1;
        continue;
      }
      if (code === end || code > next || (code === next && last < 0)) invalid();
      let count = 0,
        entry = code;
      if (entry === next) {
        stack[count++] = first;
        entry = last;
      }
      while (entry >= clear) {
        stack[count++] = suffix[entry];
        entry = prefix[entry];
      }
      stack[count++] = first = entry;
      if (pos + count > size) invalid();
      while (count) output[pos++] = stack[--count];
      if (last >= 0 && next < 4096) {
        prefix[next] = last;
        suffix[next++] = first;
        if (next === 1 << width && width < 12) width++;
      }
      last = code;
    }
    return output;
  }

  function readGIF(bytes) {
    const signature = String.fromCharCode(...bytes.slice(0, 6));
    if (signature !== 'GIF89a' && signature !== 'GIF87a') invalid();
    let pos = 6;
    function byte() {
      if (pos >= bytes.length) invalid();
      return bytes[pos++];
    }
    const short = () => byte() + 256 * byte();
    function palette(flags) {
      if (!(flags & 128)) return null;
      return Uint8Array.from({ length: 2 << (flags & 7) }, () => intensity(byte(), byte(), byte()));
    }
    function blocks() {
      const start = pos;
      let length = 0;
      for (let n = byte(); n; n = byte()) {
        length += n;
        pos += n;
      }
      const result = new Uint8Array(length);
      let i = start,
        j = 0;
      while (bytes[i]) {
        const n = bytes[i++];
        result.set(bytes.subarray(i, i + n), j);
        j += n;
        i += n;
      }
      return result;
    }

    const w = short(),
      h = short(),
      flags = byte(),
      background = byte();
    byte(); // Pixel aspect ratio
    if (!w || !h || w * h > 4_000_000) throw new Error('Use a smaller GIF (up to 4 megapixels).');
    const global = palette(flags);
    const screen = new Int16Array(w * h).fill(-1);
    const frames = [];
    let disposal = 0,
      transparent = -1,
      delay = 100,
      duration = 0;
    for (;;) {
      const tag = byte();
      if (tag === 59) break;
      if (tag === 33) {
        const type = byte(),
          ext = blocks();
        if (type === 249) {
          if (ext.length !== 4) invalid();
          disposal = (ext[0] >> 2) & 7;
          transparent = ext[0] & 1 ? ext[3] : -1;
          delay = 10 * (ext[1] + 256 * ext[2]);
          if (delay < 20) delay = 100;
        }
        continue;
      }
      if (tag !== 44) invalid();
      const x = short(),
        y = short(),
        fw = short(),
        fh = short(),
        flags = byte();
      if (!fw || !fh || x + fw > w || y + fh > h) invalid();
      if (frames.length >= 1000 || (frames.length + 1) * w * h > 48_000_000)
        throw new Error('This GIF is too large. Try a shorter clip or scale it to 44 × 11.');
      const colors = palette(flags) || global;
      if (!colors) invalid();
      const codeSize = byte();
      const pixels = unpack(blocks(), codeSize, fw * fh);
      const bg = transparent < 0 && global ? (global[background] ?? -1) : -1;
      if (!frames.length) screen.fill(bg);
      const prev = disposal === 3 ? screen.slice() : null;
      let at = 0;
      const passes =
        flags & 64
          ? [
              [0, 8],
              [4, 8],
              [2, 4],
              [1, 2],
            ]
          : [[0, 1]];
      for (const [first, step] of passes) {
        for (let row = first; row < fh; row += step) {
          const start = (y + row) * w + x;
          for (let col = 0; col < fw; col++) {
            const index = pixels[at++];
            if (index !== transparent) {
              if (index >= colors.length) invalid();
              screen[start + col] = colors[index];
            }
          }
        }
      }
      frames.push(fit(screen, w, h));
      duration += delay;
      if (disposal === 2) {
        for (let row = y; row < y + fh; row++) screen.fill(bg, row * w + x, row * w + x + fw);
      } else if (prev) screen.set(prev);
      disposal = 0;
      transparent = -1;
      delay = 100;
    }
    if (!frames.length) invalid();
    // The average describes the source GIF. Badge playback uses a fixed rate.
    return { frames, delay: duration / frames.length, portrait: h > w };
  }

  async function load(file) {
    if (file.size > 16 * 1024 * 1024) throw new Error('Choose a file smaller than 16 MB.');
    if (file.type === 'image/gif' || /[.]gif$/i.test(file.name))
      return readGIF(new Uint8Array(await file.arrayBuffer()));
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Choose a GIF, PNG, JPEG or WebP file.');
    const image = await createImageBitmap(file);
    try {
      const portrait = image.height > image.width;
      const scale = Math.min(
        1,
        (portrait ? height : width) / image.width,
        (portrait ? width : height) / image.height
      );
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(image.width * scale));
      c.height = Math.max(1, Math.round(image.height * scale));
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, 0, 0, c.width, c.height);
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      const samples = new Int16Array(c.width * c.height);
      for (let i = 0; i < samples.length; i++) samples[i] = intensity(...data.subarray(i * 4, i * 4 + 4));
      return { frames: [fit(samples, c.width, c.height, portrait)], portrait };
    } finally {
      image.close();
    }
  }

  function gif(frames, delay) {
    // Two colors, whole frames. Clear the GIF dictionary every two pixels so
    // all codes are 3 bits. At this resolution one frame costs only 296 bytes.
    const bytes = [
      ...new TextEncoder().encode('GIF89a'),
      width,
      0,
      height,
      0,
      240,
      0,
      0,
      0,
      0,
      0,
      255,
      255,
      255,
      33,
      255,
      11,
      ...new TextEncoder().encode('NETSCAPE2.0'),
      3,
      1,
      0,
      0,
      0,
    ];
    frames.forEach((frame, i) => {
      const cs = Math.min(
        65535,
        Math.max(2, Math.floor(((i + 1) * delay) / 10) - Math.floor((i * delay) / 10))
      );
      bytes.push(33, 249, 4, 4, cs & 255, cs >> 8, 0, 0, 44, 0, 0, 0, 0, width, 0, height, 0, 0, 2);
      let bits = 0,
        word = 0;
      const data = [];
      function emit(code) {
        word |= code << bits;
        bits += 3;
        if (bits >= 8) {
          data.push(word & 255);
          word >>= 8;
          bits -= 8;
        }
      }
      for (let j = 0; j < frame.length; j += 2) {
        emit(4);
        emit(frame[j]);
        emit(frame[j + 1]);
      }
      emit(5);
      if (bits) data.push(word);
      for (let k = 0; k < data.length; k += 255) {
        const chunk = data.slice(k, k + 255);
        bytes.push(chunk.length, ...chunk);
      }
      bytes.push(0);
    });
    bytes.push(59);
    return Uint8Array.from(bytes);
  }

  function png(frame) {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d'),
      data = ctx.createImageData(width, height);
    frame.forEach((bit, i) => {
      const value = bit * 255;
      data.data.set([value, value, value, 255], i * 4);
    });
    ctx.putImageData(data, 0, 0);
    return new Promise(resolve => c.toBlob(resolve, 'image/png'));
  }
  return { load, readGIF, png, gif, boardIndex };
})();

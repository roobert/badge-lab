'use strict';

// 40C3 stock badge. 44 visible columns in six 8 x 11 tiles per frame.
// Longer animations can restart early on this stock firmware.
// https://github.com/fossasia/badgemagic-art/tree/main/designs/rain
const stockBadge = (() => {
  const maxFrames = 42;
  const reportSize = 64;
  const tilesPerFrame = 6;
  const tileHeight = 11;
  const frameSize = tilesPerFrame * tileHeight;
  // Stock speed 6 corresponds to approximately 4.5 frames per second.
  const fps = 4.5;
  const delay = 1000 / fps;
  const filter = { vendorId: 0x0416, productId: 0x5020, usagePage: 0xff00, usage: 1 };

  function fitImport({ frames, portrait }) {
    // Preserve signed luminance for thresholding and transparent pixels.
    const count = Math.min(maxFrames, frames.length);
    if (!count) throw Error('This image has no frames.');
    const selected = Array.from({ length: count }, (_, i) => frames[Math.round((i * frames.length) / count)]);
    return { frames: selected, portrait };
  }

  function pack(frames, date = new Date(), slots = 1) {
    if (!frames.length || frames.length > maxFrames) throw Error('Invalid frame count.');
    if (!Number.isInteger(slots) || slots < 1 || slots > 8 || frames.length % slots)
      throw Error('Expected equal-length message slots.');
    const tiles = frames.length / slots * tilesPerFrame;
    // The header occupies the first report. Pad the last data report with zeros.
    const reports = 1 + Math.ceil((frames.length * frameSize) / reportSize);
    const bytes = new Uint8Array(reports * reportSize);
    bytes.set([0x77, 0x61, 0x6e, 0x67]); // "wang" stock message header
    bytes.fill(0x55, 8, 16); // Speed 6, animation mode 5, including still images
    for (let i = 0; i < slots; i++) {
      bytes[16 + i * 2] = tiles >> 8;
      bytes[17 + i * 2] = tiles & 255;
    }
    bytes.set(
      [
        date.getFullYear() % 100,
        date.getMonth() + 1,
        date.getDate(),
        date.getHours(),
        date.getMinutes(),
        date.getSeconds(),
      ],
      38
    );
    frames.forEach((frame, t) => {
      if (frame.length !== 484 || !frame.every(bit => bit === 0 || bit === 1))
        throw Error('Expected 44 × 11 monochrome frames.');
      const start = reportSize + t * frameSize;
      for (let x = 0; x < 44; x++) {
        const tile = start + Math.floor(x / 8) * tileHeight;
        for (let y = 0; y < tileHeight; y++) {
          if (frame[y * 44 + x]) bytes[tile + y] |= 0x80 >> (x % 8);
        }
      }
    });
    return bytes;
  }

  function compatible(d) {
    return (
      d.vendorId === filter.vendorId &&
      d.productId === filter.productId &&
      d.productName === 'CH583' &&
      d.collections.some(
        c =>
          c.usagePage === filter.usagePage &&
          c.usage === filter.usage &&
          c.outputReports.some(
            r =>
              r.reportId === 0 &&
              r.items.reduce((bits, i) => bits + i.reportSize * i.reportCount, 0) === reportSize * 8
          )
      )
    );
  }

  async function connect(hid) {
    const previous = hid.getDevices().catch(() => null);
    const [device] = await hid.requestDevice({ filters: [filter] });
    if (!device) return null;
    const known = await previous;
    const temporary = known !== null && !known.includes(device);
    async function release() {
      if (device.opened) await device.close().catch(() => {});
      if (temporary && device.forget) await device.forget().catch(() => {});
    }
    try {
      if (!compatible(device)) throw Error('Unexpected badge or HID report size.');
      await device.open();
      return { device, release };
    } catch (error) {
      await release();
      throw error;
    }
  }

  async function send(device, frames, progress, slots = 1) {
    if (!device.opened || !compatible(device)) throw Error('Badge is disconnected or incompatible.');
    const bytes = pack(frames, new Date(), slots);
    const reports = bytes.length / reportSize;
    progress(0, reports);
    for (let i = 0; i < reports; i++) {
      // Leave time for the badge to process each 64-byte report.
      if (i) await new Promise(resolve => setTimeout(resolve, 80));
      await device.sendReport(0, bytes.slice(i * reportSize, (i + 1) * reportSize));
      progress(i + 1, reports);
    }
  }

  return { fps, delay, maxFrames, fitImport, pack, connect, send };
})();

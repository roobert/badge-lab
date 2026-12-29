const test = require('node:test');
const assert = require('node:assert/strict');
const { readScript, fixture } = require('./helpers');

const badge = readScript('badge', 'stockBadge');
const images = readScript('images', 'badgeImages');
const animations = readScript('gallery', 'animations');
const scenes = [1, ...animations.map(item => item.id)].sort((a, b) => a - b);
const wasm = new WebAssembly.Module(Buffer.from(readScript('core', 'badgeWasm'), 'base64'));
function init(scene, turn = 0, label = 'MOIN', vertical = Boolean(turn)) {
  const core = new WebAssembly.Instance(wasm).exports;
  core.layout(turn, Number(vertical));
  core.reset(scene);
  Buffer.from(core.memory.buffer).write(label, core.message(), 96, 'ascii');
  return core;
}

function frame(core, t) {
  const columns = new Uint16Array(core.memory.buffer, core.render(t), 44);
  assert.ok(columns.every(v => v < 2048));
  return Uint8Array.from({ length: 484 }, (_, i) => (columns[i % 44] >> Math.floor(i / 44)) & 1);
}
function display(board, turn) {
  return Uint8Array.from(board, (_, i) => board[images.boardIndex(i, turn)]);
}

test('the 32-frame MOIN loop matches the badge GIF pixel for pixel and byte for byte', () => {
  const data = fixture('moin.gif');
  const { frames, delay } = images.readGIF(data);
  assert.ok(Math.abs(delay - badge.delay) < 1);
  assert.equal(frames.length, 32);
  const c = init(0);
  const generated = frames.map((f, i) => {
    const bits = frame(c, i);
    assert.deepEqual(
      bits,
      Uint8Array.from(f, v => v > 0)
    );
    return bits;
  });
  assert.deepEqual(Buffer.from(images.gif(generated, badge.delay)), data);
});

test('both portrait mappings cover all 484 LEDs and put the correct end at the top', () => {
  for (const turn of [-1, 0, 1]) {
    const ids = Array.from({ length: 484 }, (_, i) => images.boardIndex(i, turn));
    assert.deepEqual(
      ids.slice().sort((a, b) => a - b),
      Array.from({ length: 484 }, (_, i) => i)
    );
  }
  assert.equal(images.boardIndex(0, -1), 43);
  assert.equal(images.boardIndex(10, -1), 483);
  assert.equal(images.boardIndex(0, 1), 440);
  assert.equal(images.boardIndex(10, 1), 0);
});

test('opposite portrait mountings show the same art, including after both button events', () => {
  for (const scene of scenes) {
    const left = init(scene, -1),
      right = init(scene, 1);
    for (let t = 0; t < 100; t++) {
      if (t === 12 || t === 40) {
        const key = t === 12 ? 1 : 2;
        left.press(key, t);
        right.press(key, t);
      }
      const a = frame(left, t),
        b = frame(right, t);
      assert.deepEqual(display(a, -1), display(b, 1));
      assert.deepEqual(a, b.reverse());
    }
  }
});

test('all scenes loop deterministically and survive a GIF round trip in either orientation', () => {
  for (const scene of scenes) {
    for (const turn of [-1, 0, 1]) {
      const c = init(scene, turn);
      const n = c.period();
      const f = Array.from({ length: n }, (_, i) => frame(c, i));
      assert.ok(f.some(pixels => pixels.some(Boolean)));
      assert.ok(f.some(pixels => !pixels.every((v, i) => f[0][i] === v)));
      assert.deepEqual(f[0], frame(c, n));
      const decoded = images.readGIF(images.gif(f, badge.delay));
      assert.equal(decoded.frames.length, n);
      // GIF durations are integer centiseconds. Accumulated error stays below one.
      assert.ok(Math.abs(decoded.delay - badge.delay) * n < 10);
      assert.equal(decoded.portrait, false);
      decoded.frames.forEach((g, i) =>
        assert.deepEqual(
          f[i],
          Uint8Array.from(g, v => v > 0)
        )
      );
    }
  }
});

test('every animation has a lit preview, two working buttons and a repeatable reset', () => {
  assert.equal(animations.length, 15);
  assert.equal(new Set(animations.map(item => item.slug)).size, 15);
  assert.deepEqual(
    scenes,
    Array.from({ length: 16 }, (_, i) => i)
  );
  for (const { id, name, sample, a, b } of animations) {
    for (const turn of [-1, 0]) {
      const c = init(id, turn, '40C3');
      c.environment(0x5a);
      assert.ok(c.period() <= 42 && sample < c.period(), name);
      const original = Array.from({ length: c.period() }, (_, i) => frame(c, i));
      assert.ok(original[sample].some(Boolean), name);
      for (const key of [1, 2]) {
        assert.ok((key === 1 ? a : b).every(Boolean));
        const initial = c.control(key);
        c.press(key, 0);
        assert.notEqual(c.control(key), initial, name);
        assert.ok(
          original.some((f, i) => !Buffer.from(f).equals(frame(c, i))),
          name + ' key ' + key
        );
        c.reset(id);
        assert.equal(c.control(key), initial);
        assert.deepEqual(frame(c, sample), original[sample], name);
      }
    }
  }
});

test('the simulated peer traits change Contagion deterministically', () => {
  const c = init(animations.find(item => item.slug === 'contact').id);
  c.environment(0x5a);
  const first = frame(c, 8);
  c.environment(0x5b);
  assert.notDeepEqual(frame(c, 8), first);
  c.environment(0x5a);
  assert.deepEqual(frame(c, 8), first);
});

test('all four directions of gravity conserve the grains of sand', () => {
  for (const turn of [0, 1]) {
    const c = init(animations.find(item => item.slug === 'gravity').id, turn);
    for (const count of [84, 175]) {
      for (let dir = 0; dir < 4; dir++) {
        assert.equal(c.control(1), dir);
        for (let i = 0; i < c.period(); i++) assert.equal(frame(c, i).filter(Boolean).length, count);
        c.press(1, 0);
      }
      c.press(2, 0);
    }
  }
});

test('petting, pinning and restarting have predictable results', () => {
  const c = init(0);
  const start = frame(c, 0);
  c.press(1, 0);
  assert.notDeepEqual(frame(c, 0), start);
  assert.deepEqual(frame(c, 32), start);
  c.press(2, 32);
  assert.notDeepEqual(frame(c, 32), start);
  for (let i = 1; i < 1000; i++) c.press(1, 32);
  assert.equal(c.control(1), 1);
  c.reset(0);
  assert.deepEqual(frame(c, 0), start);
});

test('a vertical marquee on the horizontal badge moves one row, reverses in place, and inverts', () => {
  const c = init(1, 0, 'HELLO 40C3', true);
  const before = frame(c, 1),
    after = frame(c, 2);
  assert.deepEqual(before.slice(44), after.slice(0, -44));
  c.press(1, 2);
  assert.deepEqual(frame(c, 2), after);
  assert.deepEqual(frame(c, 3), before);
  c.press(2, 3);
  assert.deepEqual(
    frame(c, 3),
    before.map(v => 1 - v)
  );
});

test('external 11 × 44 GIF with transparency, partial frames, disposal and irregular timing', () => {
  // Three diagonal lines encoded with Pillow, moving in from opposite corners.
  const data = Buffer.from(
    'R0lGODlhCwAsAIEAAAAAAP///wAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQJCgAAACwAAAAACwAsAAAISgADABhIsKDAgggPIjS4kGHDgQobRpT4EGJFABMTXsR4MaPDhx4JhhTZsWTFkRZPmgS5EaXLlSxVyoxJs+bClzNtasx5syXMmwEBACH5BAkOAAAALAMAAAAFACwAgQAAAP///wAAAAAAAAgzAAMAGAhAIEGDAxEWJLiQocKHDiMelJiQYsOKFiFO3Iix48WPCkFmHMlRZMmQGj2mLBgQACH5BAkMAAAALAQAAAADACwAgQAAAP///wAAAAAAAAgiAAEACCCQ4MCCCA8qNMgQYcOFCR9KjEgRosWJBzFqrPgwIAA7',
    'base64'
  );
  const { frames, portrait, delay } = images.readGIF(data);
  assert.equal(portrait, true);
  assert.equal(delay, 120);
  assert.equal(frames.length, 3);
  frames.forEach((f, i) => {
    assert.equal(f.filter(v => v > 0).length, 44);
    assert.equal(f[i * 3], 255);
    assert.equal(f[483 - i * 3], 255);
  });
  assert.throws(() => images.readGIF(data.slice(0, -5)), /Invalid/);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readScript, fixture, mockHid } = require('./helpers');

const badge = readScript('badge', 'stockBadge');
const scenes = readScript('gallery', 'animations');
const images = readScript('images', 'badgeImages');
const c = new WebAssembly.Instance(
  new WebAssembly.Module(Buffer.from(readScript('core', 'badgeWasm'), 'base64'))
).exports;

function render(t) {
  const columns = new Uint16Array(c.memory.buffer, c.render(t), 44);
  return Uint8Array.from({ length: 484 }, (_, i) => (columns[i % 44] >> Math.floor(i / 44)) & 1);
}
function draft(id, turn) {
  c.layout(turn, Number(Boolean(turn)));
  c.reset(id);
  c.environment(0x5a);
  Buffer.from(c.memory.buffer).write('40C3\0', c.message(), 'ascii');
}

test('all scenes and rotations fit stock playback with the correct tiles and a complete loop', () => {
  for (const id of [1, ...scenes.map(s => s.id)])
    for (const turn of [-1, 0, 1]) {
      draft(id, turn);
      const n = c.period();
      const frames = Array.from({ length: n }, (_, i) => render(i));
      assert.ok(frames.length > 1 && frames.length <= 42);
      assert.ok(frames.some(f => !Buffer.from(frames[0]).equals(f)));
      if (id === scenes.find(s => s.slug === 'battery').id) assert.equal(n, 8);
      else if (id >= 4) assert.ok(n === 36 || n === 42);
      const data = badge.pack(frames);
      assert.ok(data.slice(8, 16).every(v => v === 0x55));
      assert.equal(data.length % 64, 0);
      assert.equal(data[16], 0);
      assert.equal(data[17], frames.length * 6);
      assert.ok(data.slice(18, 32).every(v => v === 0));
      for (const [t, f] of frames.entries()) {
        assert.deepEqual(f, render(t + n));
        for (let y = 0; y < 11; y++)
          for (let x = 0; x < 48; x++) {
            const bit = data[64 + 66 * t + Math.floor(x / 8) * 11 + y] & (128 >> (x % 8));
            assert.equal(Boolean(bit), x < 44 && f[y * 44 + x] > 0);
          }
      }
    }
});

test('one fixed rate for stills and animations, with a hard limit of 42 frames', () => {
  const black = new Uint8Array(484);
  assert.equal(badge.fps, 4.5);
  assert.equal(badge.maxFrames, 42);
  assert.equal(badge.pack([black]).length, 192);
  assert.equal(badge.pack(Array(42).fill(black))[17], 252);
  for (const n of [1, 2, 32, 42, 43, 44, 48, 64, 80, 96, 134, 900]) {
    const result = badge.fitImport({ frames: Array(n).fill(black) });
    assert.equal(result.frames.length, Math.min(n, 42));
  }
  assert.throws(() => badge.pack([]));
  assert.throws(() => badge.pack(Array(43).fill(black)));
  assert.throws(() => badge.pack([new Uint8Array(483)]));
  assert.throws(() => badge.pack([new Uint8Array(484).fill(2)]));
  assert.throws(() => badge.fitImport({ frames: [] }));
});

test('36-frame Dissolve matches the reference GIF and USB reports', async () => {
  draft(scenes.find(s => s.slug === 'dissolve').id, -1);
  c.press(1, 0);
  const frames = Array.from({ length: c.period() }, (_, i) => render(i));
  assert.equal(frames.length, 36);
  const reference = fixture('dissolve.gif');
  assert.deepEqual(Buffer.from(images.gif(frames, badge.delay)), reference);
  assert.equal(images.readGIF(reference).delay * frames.length, 8000);
  assert.deepEqual(frames[0], frames.at(-1));
  assert.notDeepEqual(frames[0], frames[14]);
  const hid = mockHid();
  const link = await badge.connect(hid);
  assert.equal(hid.reports.length, 0);
  await badge.send(link.device, frames, (n, total) => {
    assert.equal(total, 39);
    assert.equal(n, hid.reports.length);
  });
  // Verified on a 40C3 badge with vertical 40C3 text, counterclockwise, Swirl on.
  // The six clock bytes vary at upload time. All other bytes must match.
  const result = Buffer.concat(hid.reports);
  result.fill(0, 38, 44);
  assert.equal(
    createHash('sha256').update(result).digest('hex'),
    '67f118c8600a22fc7c7ca02028bb703b7bd3262df171852793f7ec858b4d1a83'
  );
  await link.release();
  assert.ok(!link.device.opened && link.device.forgotten);
});

test('no writes on cancel or mismatched devices, and no retry after a failed report', async () => {
  const cancel = mockHid();
  cancel.requestDevice = async () => [];
  assert.equal(await badge.connect(cancel), null);
  const wrong = mockHid(32);
  await assert.rejects(badge.connect(wrong), /Unexpected/);
  assert.equal(wrong.reports.length, 0);
  const bad = mockHid(64, 2);
  const link = await badge.connect(bad);
  await assert.rejects(
    badge.send(link.device, [new Uint8Array(484)], () => {}),
    /Disconnected/
  );
  assert.equal(bad.reports.length, 2);
  await link.release();
});

test('imports keep one badge loop and preserve transparency before thresholding', () => {
  const frames = Array.from({ length: 64 }, (_, i) => Int16Array.from([-1, i]));
  const result = badge.fitImport({ frames, delay: 125, portrait: true });
  assert.equal(result.portrait, true);
  assert.equal(result.frames.length, 42);
  result.frames.forEach((f, i) => assert.deepEqual(f, frames[Math.round((i * 64) / 42)]));
  const short = badge.fitImport({ frames: frames.slice(0, 42), delay: 125 });
  assert.equal(short.frames.length, 42);
  short.frames.forEach((f, i) => assert.deepEqual(f, frames[i]));
});

test('long marquee messages fit the badge and reverse without jumping', () => {
  for (const turn of [-1, 0, 1]) {
    draft(1, turn);
    Buffer.from(c.memory.buffer).write('TEST'.repeat(24) + '\0', c.message(), 'ascii');
    assert.ok(c.period() <= 42);
    const before = render(4),
      now = render(5);
    c.press(1, 5);
    assert.deepEqual(render(5), now);
    assert.deepEqual(render(6), before);
  }
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { readScript } = require('./helpers');

const createDrawing = readScript('drawing', 'createDrawing');
const badge = readScript('badge', 'stockBadge');
const images = readScript('images', 'badgeImages');

test('strokes, blank inserts, duplicate edits, clear and undo keep frames independent', () => {
  const d = createDrawing(badge.maxFrames);
  assert.equal(d.frames.length, 1);
  assert.equal(d.remove(0), 0);
  assert.equal(d.canUndo, false);
  d.stroke(0).set([1, 1]);
  assert.equal(d.insert(0, true), 1);
  assert.deepEqual(d.frames[1], d.frames[0]);
  d.stroke(1)[0] = 0;
  assert.equal(d.frames[0][0], 1);
  d.stroke(1).fill(0);
  assert.equal(d.undo(0), 1);
  assert.deepEqual([...d.frames[1].slice(0, 2)], [0, 1]);
  assert.equal(d.insert(0), 1);
  assert.ok(d.frames[1].every(v => v === 0));
  assert.equal(d.undo(1), 0);
  assert.equal(d.frames[1][1], 1);
  assert.equal(d.undo(1), 1);
  assert.deepEqual(d.frames[0], d.frames[1]);
  assert.equal(d.undo(1), 0);
  assert.equal(d.frames.length, 1);
  assert.equal(d.undo(0), 0);
  assert.ok(d.frames[0].every(v => v === 0));
  assert.equal(d.canUndo, false);
});

test('moving and deleting frames preserve the selection and can be undone', () => {
  const d = createDrawing(badge.maxFrames);
  d.stroke(0)[0] = 1;
  d.insert(0);
  d.insert(1);
  assert.equal(d.move(0, -1), 0);
  assert.equal(d.move(2, 1), 2);
  assert.equal(d.move(0, 1), 1);
  assert.equal(d.frames[1][0], 1);
  assert.equal(d.move(1, 1), 2);
  assert.equal(d.remove(2), 1);
  assert.ok(d.frames.every(f => !f[0]));
  assert.equal(d.undo(0), 2);
  assert.equal(d.frames[2][0], 1);
  assert.equal(d.undo(2), 1);
  assert.equal(d.frames[1][0], 1);
  assert.equal(d.move(1, -1), 0);
  assert.equal(d.frames[0][0], 1);
});

test('editing an imported sequence is undoable and respects the badge limit', () => {
  const d = createDrawing(badge.maxFrames);
  d.stroke(0)[100] = 1;
  const source = Array.from({ length: 42 }, (_, i) => {
    const frame = new Uint8Array(484);
    frame[i] = 1;
    return frame;
  });
  assert.throws(() => d.replace(0, []));
  assert.throws(() => d.replace(0, source.concat(source)));
  d.replace(0, source);
  source[5][5] = 0;
  assert.equal(d.frames[5][5], 1);
  assert.equal(d.insert(41), 41);
  assert.equal(d.insert(10, true), 10);
  assert.equal(d.frames.length, 42);
  assert.equal(d.undo(41), 0);
  assert.equal(d.frames.length, 1);
  assert.equal(d.frames[0][100], 1);
});

test('reordered portrait drawings use the same frame and pixel order in GIF and USB data', () => {
  for (const turn of [-1, 1]) {
    const d = createDrawing(badge.maxFrames);
    d.stroke(0)[images.boardIndex(0, turn)] = 1;
    d.insert(0);
    d.stroke(1)[images.boardIndex(483, turn)] = 1;
    d.move(1, -1);
    const gif = images.readGIF(images.gif(d.frames, badge.delay));
    const data = badge.pack(d.frames);
    assert.equal(gif.frames.length, 2);
    assert.equal(data[17], 12);
    for (const [t, led] of [483, 0].entries()) {
      const index = images.boardIndex(led, turn);
      assert.equal(gif.frames[t].findIndex(Boolean), index);
      const x = index % 44,
        y = Math.floor(index / 44);
      assert.equal(data[64 + 66 * t + (x >> 3) * 11 + y], 128 >> (x % 8));
    }
  }
});

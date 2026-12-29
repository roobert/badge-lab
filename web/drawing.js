'use strict';

function createDrawing(limit) {
  const blank = () => new Uint8Array(44 * 11);
  let frames = [blank()];
  const history = [];

  // Only the frame being painted needs a new pixel buffer. Other frames can
  // be shared safely between undo states, even after reordering or deletion.
  function checkpoint(index) {
    history.push({ frames: frames.slice(), index });
    if (history.length > 100) history.shift();
  }

  return {
    get frames() {
      return frames;
    },
    get canUndo() {
      return history.length > 0;
    },
    stroke(index) {
      checkpoint(index);
      frames[index] = frames[index].slice();
      return frames[index];
    },
    insert(index, duplicate = false) {
      if (frames.length >= limit) return index;
      checkpoint(index);
      frames.splice(index + 1, 0, duplicate ? frames[index].slice() : blank());
      return index + 1;
    },
    remove(index) {
      if (frames.length === 1) return index;
      checkpoint(index);
      frames.splice(index, 1);
      return Math.min(index, frames.length - 1);
    },
    move(index, delta) {
      const target = index + delta;
      if (target < 0 || target >= frames.length) return index;
      checkpoint(index);
      frames.splice(target, 0, frames.splice(index, 1)[0]);
      return target;
    },
    replace(index, sequence) {
      if (!sequence.length || sequence.length > limit) throw Error('Invalid frame count.');
      checkpoint(index);
      frames = sequence.map(frame => frame.slice());
    },
    undo(index) {
      if (!history.length) return index;
      const previous = history.pop();
      frames = previous.frames;
      return previous.index;
    },
  };
}

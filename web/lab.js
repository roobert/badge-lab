'use strict';

const $ = selector => document.querySelector(selector);
const canvas = $('#leds');
const ctx = canvas.getContext('2d');
let width = 44,
  height = 11,
  turn = 0;
const { boardIndex } = badgeImages;
const library = animations.slice();
const textScene = 1; // MARQUEE in src/badge.h
const fields = { cat: $('#greeting'), dissolve: $('#word') };
let animation = library[0];
let scene,
  tick = 0,
  running = false,
  last = 0,
  accumulated = 0;
let imported,
  inverted = false,
  drawIndex = 0;
const drawing = createDrawing(stockBadge.maxFrames);
const colors = { Amber: '#ff8736', Red: '#ff4136', Green: '#4be881', Blue: '#459cff', Pink: '#ff59ad', White: '#e8eefc' };
let color = 'Amber';

const moduleBytes = Uint8Array.from(atob(badgeWasm), c => c.charCodeAt(0));
const compiled = new WebAssembly.Module(moduleBytes);
// Switching to Draw should leave the source animation and its controls intact.
const modes = {
  gallery: { renderer: new WebAssembly.Instance(compiled).exports },
  text: { renderer: new WebAssembly.Instance(compiled).exports },
  draw: {},
};
let core = modes.gallery.renderer;
core.environment(0x5a); // Contagion's two simulated peers.

function isImport() {
  return scene === 'gallery' && animation === imported;
}

function sceneTitle() {
  if (scene === 'text') return 'Text';
  if (scene === 'draw') return 'Draw';
  return animation.name;
}

const socialLines = [['', ''], ['', ''], ['', '']];
const lineFields = [$('#line0'), $('#line1')];
const stateButtons = socialLines.map((_, i) => $('#state' + i));

const compactCharacter = /^[A-Z0-9 !?:./'+&-]$/;
function writeSocial(renderer) {
  const bytes = new Uint8Array(renderer.memory.buffer, renderer.message(), 60);
  bytes.fill(0);
  let valid = true;
  socialLines.flat().forEach((line, slot) => {
    const value = line.trim().toUpperCase();
    if (value.length > 9) valid = false;
    Array.from(value).slice(0, 9).forEach((c, i) => {
      const supported = compactCharacter.test(c);
      if (!supported) valid = false;
      bytes[10 * slot + i] = supported ? c.charCodeAt(0) : 63;
    });
  });
  return valid;
}

function chooseAnimation(index) {
  animation = library[(index + library.length) % library.length];
  $('#dissolveSettings').hidden = animation.slug !== 'dissolve';
  $('#batterySettings').hidden = animation.slug !== 'battery';
  $('#catSettings').hidden = animation.slug !== 'cat';
  $('#imported').hidden = animation !== imported;
  $('#description').hidden = animation === imported;
  $('#effect').value = animation.slug;
  $('#position').textContent = $('#effect').selectedIndex + 1 + ' / ' + library.length;
  for (const card of $('#library').children) card.setAttribute('aria-pressed', card.value === animation.slug);
  select('gallery', true);
}

function boardBits(renderer, t) {
  const columns = new Uint16Array(renderer.memory.buffer, renderer.render(t), 44);
  const bits = new Uint8Array(44 * 11);
  for (let x = 0; x < 44; x++) {
    for (let y = 0; y < 11; y++) bits[y * 44 + x] = (columns[x] >> y) & 1;
  }
  return bits;
}

function paintThumbnail(strip, bits) {
  strip.width = width * 4;
  strip.height = height * 4;
  const c = strip.getContext('2d');
  c.fillStyle = colors[color];
  for (let i = 0; i < bits.length; i++) {
    if (bits[boardIndex(i, turn)]) c.fillRect((i % width) * 4 + 0.5, Math.floor(i / width) * 4 + 0.5, 3, 3);
  }
}

// A separate renderer keeps thumbnail layout changes out of the active scene.
const preview = new WebAssembly.Instance(compiled).exports;
function drawCard(item, index) {
  const thumb = $('#library').children[index].querySelector('canvas');
  if (item === imported) {
    paintThumbnail(thumb, importedBits(0));
    return;
  }
  preview.reset(item.id);
  if (item.slug === 'battery') writeSocial(preview);
  if (fields[item.slug]) writeLabel(preview, fields[item.slug].value);
  paintThumbnail(thumb, boardBits(preview, item.sample));
}

function drawLibrary() {
  preview.layout(turn, Number(Boolean(turn)));
  preview.environment(0x5a);
  library.forEach(drawCard);
}

function buildLibrary() {
  $('#effect').replaceChildren();
  $('#library').replaceChildren();
  library.forEach(({ slug, name }, index) => {
    $('#effect').add(new Option(name, slug));
    const card = document.createElement('button');
    card.value = slug;
    card.onclick = () => chooseAnimation(index);
    const strip = document.createElement('canvas');
    strip.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = name;
    card.append(strip, label);
    $('#library').append(card);
  });
  drawLibrary();
  $('#prev').onclick = () => chooseAnimation($('#effect').selectedIndex - 1);
  $('#next').onclick = () => chooseAnimation($('#effect').selectedIndex + 1);
  $('#effect').onchange = e => {
    chooseAnimation(e.target.selectedIndex);
    e.target.blur();
  };
}

function writeLabel(renderer, value, row = 0, compact = false) {
  const label = new Uint8Array(renderer.memory.buffer, renderer.message() + row * 97, 97);
  label.fill(0);
  let i = 0,
    supported = true;
  for (const c of value.toUpperCase()) {
    if (i === label.length - 1) break;
    const code = c.charCodeAt(0);
    const valid = compact ? compactCharacter.test(c) : code >= 32 && code <= 95;
    if (!valid) supported = false;
    label[i++] = valid ? code : 63;
  }
  return supported;
}

function frameCount() {
  if (isImport()) return imported.frames.length;
  if (scene === 'draw') return drawing.frames.length;
  return core.period();
}

// Reversed text and the cat's temporary heart depend on the moment of the
// last button press. Start those loops at the playhead to capture that state.
function loopStart() {
  if (scene === 'text') return tick;
  if (scene === 'gallery' && animation.slug === 'cat' && core.control(1)) return tick;
  return 0;
}

function snapshot() {
  const start = loopStart();
  return Array.from({ length: frameCount() }, (_, i) => {
    const frame = pixels(start + i);
    // Draw reuses its pixel buffers. Rendered and imported frames are fresh.
    return scene === 'draw' ? frame.slice() : frame;
  });
}

function saveLoop(frames) {
  const bytes = badgeImages.gif(frames, stockBadge.delay);
  download(new Blob([bytes], { type: 'image/gif' }), 'gif');
}

function twoLines() {
  return ['2', '3'].includes($('#axis').value);
}

function orient(value) {
  const previous = turn;
  const wasVertical = Boolean(turn);
  turn = value;
  width = turn ? 11 : 44;
  height = turn ? 44 : 11;
  $('main').classList.toggle('portrait', Boolean(turn));
  $('#orientation').value = String(turn);
  if (!twoLines() && wasVertical !== Boolean(turn)) $('#axis').value = turn ? '1' : '0';
  $('#dimensions').textContent = width + ' × ' + height;
  canvas.width = width * 40;
  canvas.height = height * 40;
  canvas.setAttribute('aria-label', width + ' × ' + height + ' LED display, ' + sceneTitle());
  if (imported?.portrait && turn) imported.turn = turn;
  if (previous !== turn) {
    modes.gallery.renderer.layout(turn, Number(Boolean(turn)));
    modes.text.renderer.layout(turn, Number($('#axis').value));
    drawLibrary();
  }
}

// Exports and the C framebuffer stay in physical board order in every orientation.
function pixels(t) {
  if (scene === 'draw') return drawing.frames[t % frameCount()];
  if (isImport()) return importedBits(t);
  return boardBits(core, t);
}

function importedBits(t) {
  const bits = new Uint8Array(width * height);
  const samples = imported.frames[t % imported.frames.length];
  const threshold = Number($('#threshold').value);
  samples.forEach((v, i) => {
    bits[boardIndex(i, imported.turn)] = v >= 0 && v >= threshold !== inverted;
  });
  return bits;
}

// Build a reusable LED sprite. The simulated glow never affects exported bits.
const lamp = document.createElement('canvas');
lamp.width = lamp.height = 120;
function updateLamp() {
  const c = lamp.getContext('2d');
  const hex = colors[color];
  const gradient = c.createRadialGradient(60, 60, 0, 60, 60, 60);
  for (const [stop, value] of [
    [0, '#ffffff'],
    [0.11, hex],
    [0.219, hex],
    [0.236, hex + 'ed'],
    [0.25, hex + '53'],
    [0.48, hex + '20'],
    [1, hex + '00'],
  ])
    gradient.addColorStop(stop, value);
  c.clearRect(0, 0, 120, 120);
  c.fillStyle = gradient;
  c.fillRect(0, 0, 120, 120);
}

function paintLeds(ctx, bits, turn) {
  const canvas = ctx.canvas;
  const width = turn ? 11 : 44;
  ctx.fillStyle = '#111110';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#292928';
  ctx.beginPath();
  for (let i = 0; i < bits.length; i++) {
    const x = (i % width) * 40 + 20,
      y = Math.floor(i / width) * 40 + 20;
    ctx.moveTo(x + 13.7, y);
    ctx.arc(x, y, 13.7, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.globalAlpha = Number($('#brightness').value) / 100;
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < bits.length; i++) {
    if (bits[boardIndex(i, turn)])
      ctx.drawImage(lamp, (i % width) * 40 - 40, Math.floor(i / width) * 40 - 40);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

function paint() {
  paintLeds(ctx, pixels(tick), turn);
  const n = frameCount();
  if (scene === 'draw') syncTimeline();
  $('#frame').textContent = n === 1 ? 'Still' : 'Frame ' + (1 + (tick % n)) + ' / ' + n;
}

function playback(play) {
  const still = frameCount() === 1;
  running = play && !still;
  accumulated = 0;
  last = performance.now();
  const action = running ? 'Pause' : 'Play';
  $('#play use').setAttribute('href', running ? '#i-pause' : '#i-play');
  $('#play').title = action + ' (Space)';
  $('#play').setAttribute('aria-label', action);
  $('#play').disabled = $('#step').disabled = still;
  $('#reset').disabled = still;
  $('#state').textContent = still ? 'Still' : running ? stockBadge.fps + ' FPS' : 'Paused';
  $('#state').classList.toggle('on', running);
}

function advance(now) {
  if (running) {
    accumulated += Math.max(0, Math.min(now - last, 250));
    const interval = stockBadge.delay;
    const steps = Math.floor(accumulated / interval);
    if (steps > 0) {
      tick += steps;
      accumulated -= steps * interval;
      paint();
    }
  }
  last = now;
  requestAnimationFrame(advance);
}

function notice(message) {
  $('#notice').textContent = message;
  $('#notice').hidden = !message;
}

function buttons() {
  const a = $('#a'),
    b = $('#b');
  let words;
  a.disabled = b.disabled = false;
  $('#keys').textContent =
    scene === 'draw' || isImport() ? 'Tools' : scene === 'text' ? 'Text controls' : 'Animation controls';
  switch (scene) {
    case 'gallery': {
      if (isImport()) {
        words = [inverted ? 'Restore' : 'Invert', 'Edit in Draw'];
        break;
      }
      const first = core.control(1),
        second = core.control(2);
      words = [animation.a[first % animation.a.length], animation.b[second % animation.b.length]];
      let info = animation.description;
      if (animation.slug === 'battery') {
        stateButtons.forEach((button, i) => button.setAttribute('aria-pressed', i === first));
        lineFields.forEach((field, i) => {
          field.value = socialLines[first][i];
          field.placeholder = animation.lines[first][i];
        });
      }
      if (animation.slug === 'dissolve') info += turn ? ' Shows up to 5 letters.' : ' Shows up to 7 letters.';
      if (animation.slug === 'cat') $('#pets').textContent = first + (first === 1 ? ' pet' : ' pets');
      if (animation.slug === 'space')
        info += ' ' + (first ? 'Boost' : 'Cruise') + ' · Lane ' + (second + 1) + ' of 3';
      if (animation.slug === 'rain')
        info +=
          ' ' +
          (first ? 'Downpour' : 'Light rain') +
          ' · ' +
          ['Wind left', 'No wind', 'Wind right'][second + 1];
      $('#description').textContent = info;
      break;
    }
    case 'text': {
      const vertical = $('#axis').value === '1';
      const direction = core.control(1) === 1 ? (vertical ? 'down' : 'right') : vertical ? 'up' : 'left';
      words = [$('#axis').value === '3' ? 'Reverse both' : 'Scroll ' + direction, core.control(2) ? 'Restore' : 'Invert'];
      break;
    }
    case 'draw':
      words = ['Undo', 'Clear frame'];
      a.disabled = !drawing.canUndo;
      b.disabled = !drawing.frames[drawIndex].some(Boolean);
      break;
  }
  a.querySelector('span').textContent = words[0];
  b.querySelector('span').textContent = words[1];
}

function updateText() {
  const dual = twoLines();
  $('#messageLabel').textContent = dual ? 'Top line' : 'Scrolling text';
  $('#secondLine').hidden = !dual;
  const first = writeLabel(core, $('#message').value, 0, dual);
  const second = !dual || writeLabel(core, $('#message2').value, 1, true);
  const frames = core.period();
  const stride = Math.ceil(core.scroll_distance() / frames);
  const budget = $('#textBudget');
  budget.textContent = frames + ' / ' + stockBadge.maxFrames + ' frames · ' +
    (frames / stockBadge.fps).toFixed(1) + ' s per loop' +
    (stride > 2 ? '. Up to ' + stride + ' pixels per frame. Shorten the text for smoother scrolling.' : '');
  budget.classList.toggle('fast', stride > 2);
  notice(first && second ? '' : 'This font uses basic Latin capitals. Unsupported characters appear as ?.');
}

function resetScene() {
  tick = 0;
  if (scene !== 'draw' && !isImport()) {
    core.reset(scene === 'text' ? textScene : animation.id);
    if (scene === 'text') return updateText();
    const input = fields[animation.slug];
    if (scene === 'gallery' && animation.slug === 'battery') {
      updateSocial();
      return;
    }
    const valid = !input || writeLabel(core, input.value);
    notice(valid ? '' : 'This font uses basic Latin capitals. Unsupported characters appear as ?.');
  }
}

function restart() {
  if (isImport()) {
    inverted = false;
    drawCard(imported, library.length - 1);
  }
  resetScene();
  buttons();
  paint();
  playback(running);
}

function select(name, newAnimation = false) {
  if (scene && scene !== 'draw') {
    modes[scene].tick = tick;
    if (!$('#play').disabled) modes[scene].running = running;
  }
  const mode = modes[name];
  scene = name;
  core = mode.renderer;
  notice('');
  for (const button of document.querySelectorAll('[data-scene]')) {
    const id = button.dataset.scene;
    button.setAttribute('aria-pressed', id === scene);
    $('#' + id).hidden = id !== scene;
  }
  canvas.classList.toggle('edit', scene === 'draw');
  $('#library').hidden = scene !== 'gallery';
  $('#timeline').hidden = scene !== 'draw';
  $('#edit').hidden = scene === 'draw' || isImport();
  $('#hint').textContent =
    scene === 'gallery'
      ? '[ ] to browse · Space to pause · → to step · R to restart'
      : 'Space to pause · → to step · R to restart';
  orient(turn);
  if (scene === 'draw') {
    $('#hint').textContent = 'Space to play or pause · ← → to step · A to undo';
    buildFilmstrip();
    tick = drawIndex;
  } else if (newAnimation || mode.tick === undefined) {
    resetScene();
  } else {
    tick = mode.tick;
    if (scene === 'text') updateText();
  }
  buttons();
  paint();
  const autoplay = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  playback(scene !== 'draw' && (mode.running ?? autoplay));
}

const strip = $('#filmstrip');
function buildFilmstrip() {
  strip.replaceChildren();
  drawing.frames.forEach((bits, i) => {
    const button = document.createElement('button');
    const thumb = document.createElement('canvas');
    thumb.setAttribute('aria-hidden', 'true');
    paintThumbnail(thumb, bits);
    button.append(thumb, String(i + 1));
    button.setAttribute('aria-label', 'Frame ' + (i + 1));
    button.onclick = () => {
      playback(false);
      tick = i;
      paint();
    };
    strip.append(button);
  });
  const n = drawing.frames.length;
  $('#capacity').textContent = n + ' / ' + stockBadge.maxFrames;
  $('#addFrame').disabled = $('#duplicateFrame').disabled = n >= stockBadge.maxFrames;
  $('#deleteFrame').disabled = n === 1;
}

function syncTimeline() {
  drawIndex = tick % drawing.frames.length;
  const active = strip.children[drawIndex];
  if (active.getAttribute('aria-pressed') !== 'true') {
    for (const card of strip.children) card.setAttribute('aria-pressed', card === active);
    $('#earlier').disabled = drawIndex === 0;
    $('#later').disabled = drawIndex === drawing.frames.length - 1;
    const left = active.offsetLeft,
      right = left + active.offsetWidth;
    if (left < strip.scrollLeft) strip.scrollLeft = left;
    if (right > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = right - strip.clientWidth;
  }
  buttons();
}

function focusDrawing(index) {
  tick = index;
  playback(false);
  buildFilmstrip();
  paint();
}

$('#addFrame').onclick = () => focusDrawing(drawing.insert(drawIndex));
$('#duplicateFrame').onclick = () => focusDrawing(drawing.insert(drawIndex, true));
$('#deleteFrame').onclick = () => focusDrawing(drawing.remove(drawIndex));
$('#earlier').onclick = () => focusDrawing(drawing.move(drawIndex, -1));
$('#later').onclick = () => focusDrawing(drawing.move(drawIndex, 1));

function editInDraw() {
  const index = (tick - loopStart()) % frameCount();
  drawing.replace(drawIndex, snapshot());
  drawIndex = index;
  select('draw');
}
$('#edit').onclick = editInDraw;

function press(key) {
  if (scene === 'draw') {
    if (key === 1) focusDrawing(drawing.undo(drawIndex));
    else {
      drawing.stroke(drawIndex).fill(0);
      focusDrawing(drawIndex);
    }
    return;
  } else if (isImport()) {
    if (key === 2) return editInDraw();
    inverted = !inverted;
    drawCard(imported, library.length - 1);
  } else core.press(key, tick);
  buttons();
  paint();
}

for (const tab of document.querySelectorAll('[data-scene]')) {
  tab.onclick = () => {
    if (tab.dataset.scene !== scene) select(tab.dataset.scene);
  };
}
for (const field of [$('#greeting'), $('#message'), $('#message2'), $('#word')]) {
  field.oninput = () => {
    restart();
    if (scene === 'gallery') drawCard(animation, $('#effect').selectedIndex);
  };
  field.onkeydown = e => {
    if (e.key === 'Enter') field.blur();
  };
}
function updateSocial() {
  notice(writeSocial(core) ? '' : 'Use up to nine basic Latin letters, digits or simple punctuation per line.');
}
stateButtons.forEach((button, i) => {
  button.onclick = () => {
    const steps = (i - core.control(1) + stateButtons.length) % stateButtons.length;
    for (let j = 0; j < steps; j++) core.press(1, tick);
    buttons();
    paint();
  };
});
lineFields.forEach((field, i) => {
  field.oninput = () => {
    socialLines[core.control(1)][i] = field.value;
    updateSocial();
    drawCard(animation, $('#effect').selectedIndex);
    paint();
  };
});
$('#a').onclick = () => press(1);
$('#b').onclick = () => press(2);
$('#reset').onclick = () => restart();
$('#play').onclick = () => playback(!running);
$('#step').onclick = () => {
  playback(false);
  tick++;
  paint();
};
$('#threshold').oninput = () => {
  drawCard(imported, library.length - 1);
  paint();
};
$('#brightness').oninput = paint;
$('#orientation').onchange = e => {
  const before = frameCount();
  orient(Number(e.target.value));
  if (scene === 'text') updateText();
  if (scene === 'draw') buildFilmstrip();
  if (before !== frameCount()) {
    tick = 0;
    playback(running);
  }
  buttons();
  paint();
  e.target.blur();
};
$('#axis').onchange = e => {
  core.layout(turn, Number($('#axis').value));
  updateText();
  tick = 0;
  playback(running);
  buttons();
  paint();
  e.target.blur();
};
$('#size').onclick = () => {
  const small = $('.stage').classList.toggle('compact');
  $('#size').setAttribute('aria-pressed', small);
  $('#size span').textContent = small ? 'Expand' : 'Compact';
  $('#size use').setAttribute('href', small ? '#i-expand' : '#i-resize');
};
for (const [name, hex] of Object.entries(colors)) {
  const button = document.createElement('button');
  button.setAttribute('aria-label', name);
  button.setAttribute('aria-pressed', name === color);
  button.title = name;
  button.style.setProperty('--swatch', hex);
  button.onclick = () => {
    color = name;
    for (const swatch of $('#colors').children) swatch.setAttribute('aria-pressed', swatch === button);
    updateLamp();
    drawLibrary();
    if (scene === 'draw') buildFilmstrip();
    paint();
  };
  $('#colors').append(button);
}

const shortcuts = {
  a: '#a',
  b: '#b',
  r: '#reset',
  ' ': '#play',
  ArrowRight: '#step',
  '[': '#prev',
  ']': '#next',
};
document.addEventListener('keydown', e => {
  if ($('#transfer').open) return;
  if (e.key === 'Escape') {
    menu(false);
    e.target.blur();
    return;
  }
  if (stroke || e.altKey || e.target.matches('input,select,textarea')) return;
  if (scene === 'draw' && (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key === 'z') {
    e.preventDefault();
    $('#a').click();
    return;
  }
  if (e.ctrlKey || e.metaKey) return;
  if (scene === 'draw' && e.key === 'ArrowLeft') {
    e.preventDefault();
    playback(false);
    tick = (drawIndex + frameCount() - 1) % frameCount();
    paint();
    return;
  }
  const id = shortcuts[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (!id || ((id === '#prev' || id === '#next') && scene !== 'gallery')) return;
  e.preventDefault();
  if (e.repeat && id !== '#step') return;
  if (!$(id).disabled) {
    $(id).click();
    $(id).classList.add('pressed');
    setTimeout(() => $(id).classList.remove('pressed'), 120);
  }
});

let stroke;
function point(e) {
  const r = canvas.getBoundingClientRect();
  const x = Math.floor(((e.clientX - r.left) * width) / r.width);
  const y = Math.floor(((e.clientY - r.top) * height) / r.height);
  if (x >= 0 && y >= 0 && x < width && y < height) return { x, y };
}
canvas.onpointerdown = e => {
  if (scene !== 'draw' || stroke || e.button !== 0) return;
  const p = point(e);
  if (!p) return;
  canvas.setPointerCapture(e.pointerId);
  playback(false);
  const bits = drawing.stroke(drawIndex);
  stroke = { ...p, id: e.pointerId, bits, value: 1 - bits[boardIndex(p.y * width + p.x, turn)] };
  canvas.onpointermove(e);
};
canvas.onpointermove = e => {
  if (!stroke || stroke.id !== e.pointerId || scene !== 'draw') return;
  const p = point(e);
  if (!p) return;
  const dx = p.x - stroke.x,
    dy = p.y - stroke.y;
  const steps = Math.max(1, Math.abs(dx), Math.abs(dy));
  for (let i = 1; i <= steps; i++) {
    const x = stroke.x + Math.round((dx * i) / steps);
    const y = stroke.y + Math.round((dy * i) / steps);
    stroke.bits[boardIndex(y * width + x, turn)] = stroke.value;
  }
  Object.assign(stroke, p);
  paintThumbnail(strip.children[drawIndex].querySelector('canvas'), stroke.bits);
  paint();
};
canvas.onlostpointercapture = () => {
  stroke = null;
};

let importId = 0;
async function load(file) {
  if (!file || $('#transfer').open) return;
  const id = ++importId;
  // Finish decoding before a USB review can take its snapshot.
  $('#review').disabled = true;
  try {
    const result = await badgeImages.load(file);
    if (id !== importId) return;
    const fitted = stockBadge.fitImport(result);
    if (fitted.portrait && !turn) orient(-1);
    imported = { ...fitted, name: file.name, slug: 'file', turn: fitted.portrait ? turn : 0 };
    library[animations.length] = imported;
    $('#threshold').value = 128;
    inverted = false;
    buildLibrary();
    chooseAnimation(animations.length);
  } catch (e) {
    if (id === importId) notice('Import failed. ' + e.message);
  } finally {
    if (id === importId) $('#review').disabled = false;
  }
}
$('#open').onclick = () => $('#file').click();
$('#file').onchange = e => {
  load(e.target.files[0]);
  e.target.value = '';
};
window.addEventListener('dragover', e => {
  e.preventDefault();
  $('#drop').hidden = false;
});
window.addEventListener('dragleave', e => {
  if (!e.relatedTarget) $('#drop').hidden = true;
});
window.addEventListener('drop', e => {
  e.preventDefault();
  $('#drop').hidden = true;
  load(e.dataTransfer.files[0]);
});

function menu(show) {
  $('#downloads').hidden = !show;
  $('#export').setAttribute('aria-expanded', show);
  if (!show) return;
  const n = frameCount();
  $('#gif').hidden = n === 1;
  $('#gifInfo').textContent =
    n === 1 ? '44 × 11 monochrome image' : n + ' frames · ~' + stockBadge.fps + ' fps · 44 × 11';
}
$('#export').onclick = () => menu($('#downloads').hidden);
document.addEventListener('click', e => {
  if (!e.target.closest('.exports')) menu(false);
});
function download(blob, extension) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  const name = scene === 'gallery' ? animation.slug : scene;
  link.download = name + (turn ? (turn < 0 ? '-ccw' : '-cw') : '') + '-44x11.' + extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
$('#png').onclick = async () => {
  menu(false);
  const png = await badgeImages.png(pixels(tick));
  if (png) download(png, 'png');
  else notice('Could not export this frame.');
};
$('#gif').onclick = () => {
  menu(false);
  saveLoop(snapshot());
};

updateLamp();
buildLibrary();
const [view, initial] = location.hash.slice(1).split('/');
if (view === 'vertical') orient(-1);
const target = view === 'vertical' ? initial || 'rain' : view;
const requested = library.findIndex(item => item.slug === target);
chooseAnimation(requested < 0 ? 0 : requested);
if (target === 'text' || target === 'draw') select(target);
requestAnimationFrame(advance);

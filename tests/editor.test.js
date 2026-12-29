const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { fixture, mockHid, readScript } = require('./helpers');

// Run the actual editor bindings with an in-memory canvas and no USB access.
function element(tag) {
  return {
    tag,
    children: [],
    dataset: {},
    value: '',
    style: { setProperty() {} },
    classList: { toggle() {} },
    getContext() {
      return {
        canvas: this,
        createRadialGradient: () => ({ addColorStop() {} }),
        clearRect() {},
        fillRect() {},
        beginPath() {},
        moveTo() {},
        arc() {},
        fill() {},
        drawImage() {},
      };
    },
    setAttribute(key, value) {
      this[key] = String(value);
    },
    getAttribute(key) {
      return this[key];
    },
    append(...items) {
      this.children.push(...items);
    },
    add(item) {
      this.append(item);
    },
    replaceChildren() {
      this.children = [];
    },
    querySelector(tag) {
      return this.children.find(item => item.tag === tag);
    },
    get selectedIndex() {
      return this.children.findIndex(item => item.value === this.value);
    },
    click() {
      if (!this.disabled) return this.onclick();
    },
    showModal() {
      this.open = true;
    },
    close() {
      this.open = false;
      return this.onclose();
    },
    focus() {},
    blur() {},
  };
}

function editor(hash = '', hid) {
  const html = fs.readFileSync('index.html', 'utf8');
  const elements = { main: element('main'), '#play use': element('use'), '#checkPlay use': element('use') };
  for (const [, tag, id, attrs] of html.matchAll(/<(\w+)[^>]*? id="([^"]+)"([^>]*)>/g)) {
    const node = (elements['#' + id] = element(tag));
    node.value = attrs.match(/value="([^"]*)"/)?.[1] || '';
  }
  elements['#orientation'].selectedOptions = [
    { textContent: hash.includes('vertical') ? 'Vertical ↶' : 'Horizontal' },
  ];
  for (const key of ['#a', '#b']) elements[key].append(element('span'));
  const tabs = {};
  for (const [, name] of html.matchAll(/data-scene="([^"]+)"/g)) {
    tabs[name] = element('button');
    tabs[name].dataset.scene = name;
  }
  const document = {
    querySelector: id => elements[id],
    querySelectorAll: () => Object.values(tabs),
    addEventListener() {},
    createElement: element,
  };
  const source = Array.from(html.matchAll(/<script defer src="([^"]+)"/g), ([, file]) =>
    fs.readFileSync(file, 'utf8')
  ).join('\n');
  const api = vm.runInNewContext(source + '\n({$, snapshot, load, current:()=>pixels(tick)})', {
    document,
    location: { hash },
    window: { addEventListener() {} },
    navigator: { hid },
    atob,
    performance,
    TextEncoder,
    setTimeout: resolve => resolve(),
    clearInterval() {},
    Option: class {
      constructor(name, value) {
        this.value = value;
      }
    },
    matchMedia: () => ({ matches: true }),
    requestAnimationFrame() {},
  });
  return { ...api, tabs };
}

test('all gallery effects copy the displayed frame and the complete configured loop into Draw', () => {
  for (const hash of ['', '#vertical']) {
    const { tabs, $, current, snapshot } = editor(hash);
    assert.deepEqual(Object.keys(tabs), ['gallery', 'text', 'draw']);
    assert.equal($('#effect').value, hash ? 'rain' : 'lava');
    const cards = $('#library').children;
    assert.equal(cards.length, 15);
    for (const card of cards) {
      card.click();
      assert.equal($('#effect').value, card.value);
      assert.equal($('#edit').hidden, false);
      $('#step').click();
      $('#a').click();
      $('#b').click();
      const before = current(),
        loop = snapshot();
      $('#edit').click();
      assert.equal(tabs.draw['aria-pressed'], 'true');
      assert.equal($('#filmstrip').children.length, loop.length);
      assert.deepEqual(current(), before, card.value);
      assert.deepEqual(snapshot(), loop, card.value);
      $('#a').click();
      assert.equal(snapshot().length, 1);
      tabs.gallery.click();
      assert.deepEqual(snapshot(), loop, card.value);
    }
  }
});

test('Text and Pixel cat retain separate settings and Draw can undo a replacement', () => {
  const { tabs, $, current, snapshot } = editor('#cat');
  assert.equal($('#catSettings').hidden, false);
  for (let i = 0; i < 35; i++) $('#step').click();
  $('#a').click();
  const cat = snapshot();
  assert.equal($('#pets').textContent, '1 pet');
  assert.deepEqual(cat[0], current());
  $('#edit').click();
  $('#step').click();
  tabs.text.click();
  $('#a').click();
  $('#b').click();
  const text = snapshot();
  $('#edit').click();
  assert.deepEqual(snapshot(), text);
  $('#a').click();
  assert.deepEqual(snapshot(), cat);
  assert.deepEqual(current(), cat[1]);
  tabs.gallery.click();
  assert.deepEqual(snapshot(), cat);
  tabs.text.click();
  assert.deepEqual(snapshot(), text);
});

test('repeated imports share one gallery entry and transfer the adjusted frames to Draw', async () => {
  const { tabs, $, load, snapshot } = editor();
  for (const name of ['moin.gif', 'dissolve.gif']) {
    await load({ name, type: 'image/gif', arrayBuffer: () => fixture(name) });
    assert.equal($('#effect').value, 'file');
    assert.equal($('#library').children.length, 16);
    assert.equal($('#imported').hidden, false);
    $('#a').click();
    const inverted = snapshot();
    $('#b').click();
    assert.equal(tabs.draw['aria-pressed'], 'true');
    assert.deepEqual(snapshot(), inverted);
    tabs.gallery.click();
    $('#next').click();
    assert.equal($('#effect').value, 'lava');
    $('#prev').click();
    assert.deepEqual(snapshot(), inverted);
  }
});

test('USB review steps through the whole loop and writes only on Upload', async () => {
  const hid = mockHid();
  const { $, snapshot } = editor('#vertical/dissolve', hid);
  $('#a').click();
  const expected = readScript('badge', 'stockBadge').pack(snapshot());
  $('#review').click();
  assert.equal($('#checkTitle').textContent, 'Dissolve');
  assert.equal($('#checkTime').textContent, 'About 8.0 s per loop');
  assert.equal($('#send').disabled, true);
  for (let i = 0; i < 36; i++) {
    assert.equal($('#checkFrame').textContent, 'Frame ' + (i + 1) + ' / 36');
    $('#checkStep').click();
  }
  assert.equal($('#checkFrame').textContent, 'Frame 1 / 36');
  await $('#choose').click();
  assert.equal(hid.reports.length, 0);
  assert.equal($('#send').disabled, false);
  await $('#send').click();
  assert.equal(hid.reports.length, 39);
  assert.deepEqual(Buffer.concat(hid.reports).fill(0, 38, 44), Buffer.from(expected).fill(0, 38, 44));
  assert.equal(hid.device.opened, false);
  assert.equal($('#send').disabled, true);
});

test('closing a connected preview releases the device without any writes', async () => {
  const hid = mockHid();
  const { $ } = editor('#draw', hid);
  $('#review').click();
  assert.equal($('#checkTransport').hidden, true);
  await $('#choose').click();
  assert.ok(hid.device.opened);
  await $('#closeTransfer').click();
  assert.equal(hid.reports.length, 0);
  assert.ok(!hid.device.opened && hid.device.forgotten);
});

test('USB review waits for a pending import and recovers if it fails', async () => {
  const { $, load } = editor();
  const pending = load({
    name: 'invalid.gif',
    type: 'image/gif',
    arrayBuffer: async () => new Uint8Array(0),
  });
  assert.equal($('#review').disabled, true);
  $('#review').click();
  assert.ok(!$('#transfer').open);
  await pending;
  assert.match($('#notice').textContent, /Import failed/);
  assert.equal($('#review').disabled, false);
  assert.equal($('#effect').value, 'lava');
});

test('Social Battery keeps two optional lines per state and uploads selected state first', async () => {
  for (const hash of ['#battery', '#vertical/battery']) {
    const hid = mockHid();
    const { $, snapshot } = editor(hash, hid);
    const change = (i, value) => {
      const field = $('#line' + i);
      field.value = value;
      field.oninput();
    };
    const original = snapshot();
    assert.equal($('#line1').placeholder, 'SAY HI!');
    change(0, 'Ada');
    assert.notDeepEqual(snapshot(), original);
    change(0, '');
    assert.deepEqual(snapshot(), original);
    change(0, 'Ada');
    $('#b').click();
    const open = snapshot();
    $('#state2').click();
    assert.equal($('#line0').value, '');
    change(1, 'RESTING');
    const busy = snapshot();
    $('#a').click();
    assert.equal($('#line0').value, 'Ada');
    assert.deepEqual(snapshot(), open);
    $('#a').click();
    change(0, 'HELLO');
    change(1, '5 MIN');
    const brief = snapshot();
    $('#review').click();
    assert.match($('#checkDetails').textContent, /all 3 messages/);
    await $('#choose').click();
    assert.equal(hid.reports.length, 0);
    await $('#send').click();
    const data = Buffer.concat(hid.reports);
    assert.deepEqual([...data.subarray(16, 32)], [0,48,0,48,0,48,0,0,0,0,0,0,0,0,0,0]);
    const badge = readScript('badge', 'stockBadge');
    for (const [i, frames] of [brief, busy, open].entries()) {
      const start = 64 + i * 8 * 66;
      assert.deepEqual(data.subarray(start, start + 528), Buffer.from(badge.pack(frames)).subarray(64, 592));
    }
    assert.deepEqual(snapshot(), brief);
  }
});

test('Pink selects the preview color without changing badge pixels', () => {
  const { $, snapshot } = editor();
  const before = snapshot();
  const swatches = $('#colors').children;
  swatches.find(button => button['aria-label'] === 'Pink').click();
  assert.deepEqual(swatches.filter(button => button['aria-pressed'] === 'true').map(button => button.title), ['Pink']);
  assert.deepEqual(snapshot(), before);
});

test('two-line scrolling keeps both inputs, reverses in place and uploads the displayed loop', async () => {
  const hid = mockHid();
  const { $, snapshot, tabs, current } = editor('#text', hid);
  const axis = $('#axis');
  function choose(mode) {
    axis.value = mode;
    axis.onchange({ target: axis });
  }
  assert.ok($('#secondLine').hidden);
  choose('2');
  assert.equal($('#secondLine').hidden, false);
  for (const id of ['#message', '#message2']) {
    $(id).value = 'HELLO';
    $(id).oninput();
  }
  const together = snapshot();
  const top = f => f.slice(0, 220);
  const bottom = f => f.slice(264);
  for (const f of together) {
    assert.deepEqual(top(f), bottom(f));
    assert.ok(!f.slice(220, 264).some(Boolean));
  }
  choose('3');
  const opposite = snapshot();
  assert.ok(opposite.length <= 42);
  assert.notDeepEqual(opposite, together);
  for (const [i, f] of opposite.entries()) {
    assert.deepEqual(top(f), top(together[i]));
    assert.deepEqual(bottom(f), top(together[(together.length - i) % together.length]));
  }
  choose('0');
  assert.ok($('#secondLine').hidden);
  choose('3');
  assert.deepEqual(snapshot(), opposite);
  $('#step').click();
  $('#a').click();
  assert.deepEqual(current(), opposite[1]);
  $('#step').click();
  assert.deepEqual(current(), opposite[0]);
  $('#b').click();
  const inverted = snapshot();
  assert.deepEqual(inverted[0], opposite[0].map(v => 1 - v));
  $('#edit').click();
  assert.deepEqual(snapshot(), inverted);
  tabs.text.click();
  $('#review').click();
  await $('#choose').click();
  await $('#send').click();
  const packed = readScript('badge', 'stockBadge').pack(inverted);
  assert.deepEqual(Buffer.concat(hid.reports).fill(0, 38, 44), Buffer.from(packed).fill(0, 38, 44));
});

test('Text caps all scroll styles at 42 frames and flags fast loops based on the longer row', () => {
  for (const hash of ['#text', '#vertical/text']) {
    const { $, snapshot } = editor(hash);
    const axis = $('#axis');
    for (const mode of ['0', '1', '2', '3']) {
      axis.value = mode;
      axis.onchange({ target: axis });
      $('#message').value = 'HI';
      $('#message').oninput();
      const field = $(Number(mode) >= 2 ? '#message2' : '#message');
      field.value = 'W'.repeat(96);
      field.oninput();
      assert.equal(snapshot().length, 42);
      assert.match($('#textBudget').textContent, /42 \/ 42 frames.*Shorten/);
      field.value = 'OK';
      field.oninput();
      assert.doesNotMatch($('#textBudget').textContent, /Shorten/);
    }
  }
});

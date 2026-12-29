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
    assert.equal(cards.length, 14);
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
    assert.equal($('#library').children.length, 15);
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

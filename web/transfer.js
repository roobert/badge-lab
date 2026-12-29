'use strict';

(() => {
  const dialog = $('#transfer');
  const display = $('#checkLeds');
  const choose = $('#choose'),
    send = $('#send'),
    close = $('#closeTransfer');
  const status = $('#usbStatus'),
    progress = $('#usbProgress');
  const hid = navigator.hid;
  let connection = null,
    busy = false,
    resume = false;
  let frames, frame, timer, messages;

  $('#saveCheck').onclick = () => saveLoop(frames);
  function showFrame() {
    paintLeds(display.getContext('2d'), frames[frame], turn);
    $('#checkFrame').textContent = 'Frame ' + (frame + 1) + ' / ' + frames.length;
  }
  function next() {
    frame = (frame + 1) % frames.length;
    showFrame();
  }
  function play(enabled) {
    clearInterval(timer);
    timer = enabled ? setInterval(next, stockBadge.delay) : null;
    $('#checkPlay use').setAttribute('href', enabled ? '#i-pause' : '#i-play');
    $('#checkPlay').setAttribute('aria-label', enabled ? 'Pause preview' : 'Play preview');
  }
  $('#checkStep').onclick = () => {
    play(false);
    next();
  };
  $('#checkPlay').onclick = () => play(!timer);

  function setBusy(value) {
    busy = value;
    close.disabled = value;
    choose.disabled = value || !hid || Boolean(connection);
    send.disabled = value || !connection;
  }

  $('#review').onclick = () => {
    if (dialog.open || busy) return;
    menu(false);
    resume = running;
    playback(false);
    frames = snapshot();
    messages = [frames];
    if (scene === 'gallery' && animation.slug === 'battery') {
      // Render the other slots without changing the editor's selected state.
      preview.reset(animation.id);
      preview.layout(turn, Number(Boolean(turn)));
      writeSocial(preview);
      if (core.control(2)) preview.press(2, 0);
      for (let i = 0; i < core.control(1); i++) preview.press(1, 0);
      for (let i = 1; i < socialLines.length; i++) {
        preview.press(1, 0);
        messages.push(frames.map((_, t) => boardBits(preview, t)));
      }
    }
    frame = 0;
    const still = frames.length === 1;
    const title = sceneTitle();
    const orientation = $('#orientation').selectedOptions[0].textContent;
    $('#checkTitle').textContent = title;
    $('#checkDetails').textContent =
      orientation + ' · ' + (still ? 'Still image' : frames.length + ' frames') +
      (messages.length > 1 ? ' · Uploads all 3 messages, starting with this one.' : '');
    display.width = width * 40;
    display.height = height * 40;
    display.setAttribute('aria-label', title + ' badge preview, ' + orientation);
    dialog.classList.toggle('upright', Boolean(turn));
    for (const id of ['#checkTransport', '#checkTime', '#saveCheck']) $(id).hidden = still;
    $('#checkTime').textContent = 'About ' + (frames.length / stockBadge.fps).toFixed(1) + ' s per loop';
    showFrame();
    play(!still && !matchMedia('(prefers-reduced-motion: reduce)').matches);
    progress.hidden = true;
    status.textContent = hid
      ? 'Ready for CH583 over USB.'
      : 'For USB access, open Badge Lab in desktop Chrome.';
    setBusy(false);
    dialog.showModal();
  };

  close.onclick = () => dialog.close();
  dialog.oncancel = e => {
    if (busy) e.preventDefault();
  };
  dialog.onclose = async () => {
    play(false);
    frames = messages = null;
    playback(resume);
    if (connection) {
      setBusy(true);
      await connection.release();
      connection = null;
      setBusy(false);
    }
  };

  choose.onclick = async () => {
    if (!hid || busy || connection) return;
    setBusy(true);
    status.textContent = 'Select CH583 in Chrome.';
    try {
      connection = await stockBadge.connect(hid);
      status.textContent = connection ? 'CH583 connected. Nothing sent.' : 'No badge selected. Nothing sent.';
    } catch (error) {
      status.textContent = 'Could not connect. ' + error.message;
    } finally {
      setBusy(false);
    }
  };

  hid?.addEventListener('disconnect', e => {
    if (busy || e.device !== connection?.device) return;
    connection = null;
    setBusy(false);
    status.textContent = 'Badge disconnected. Nothing sent.';
  });

  send.onclick = async () => {
    if (!dialog.open || busy || !connection) return;
    setBusy(true);
    let completed = 0;
    try {
      await stockBadge.send(connection.device, messages.flat(), (done, total) => {
        completed = done;
        progress.max = total;
        progress.value = done;
        progress.hidden = false;
        status.textContent = 'Sending ' + done + ' of ' + total + ' · Keep USB connected.';
      }, messages.length);
      status.textContent = 'Sent ' + completed + ' reports to CH583. Check playback on the badge.';
    } catch (error) {
      status.textContent =
        'Stopped after ' + completed + ' reports. ' + error.message + ' Check the badge before retrying.';
    } finally {
      await connection.release();
      connection = null;
      setBusy(false);
      close.focus();
    }
  };
})();

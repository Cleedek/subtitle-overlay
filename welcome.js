// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// The welcome page, opened once by a new install (background.js). It shows the
// result before any how-to: a short muted clip with four lines of our own,
// translated for real into the language automatic mode will use, and drawn
// with the same code that draws subtitles over a video. Step 1 is the popup's
// "Translate to", with an optional second language (the popup's "Second
// subtitles") that the sample shows at once. "Pin the icon" ticks itself.
(async function () {
  'use strict';
  const { SubSettings, SubRender, SubI18n } = globalThis;
  const $ = (id) => document.getElementById(id);
  const t = SubI18n.t;
  await SubI18n.load();
  SubI18n.translatePage(document.body);
  document.title = t(document.title);

  // ---------- the sample ----------

  // English lines of our own (the clip has no sound), in ms like the overlay's cues. `ja` is the
  // original for people who read English: it leaves something to translate for them too.
  const CUES = [
    { start: 400, end: 2900, text: 'Subtitles show up right here.', ja: '字幕はここに表示されます。' },
    { start: 3200, end: 5900, text: 'Translated into your language.', ja: 'あなたの言語に翻訳済み。' },
    { start: 6200, end: 8700, text: 'On any video, on any website.', ja: 'どんな動画でも、どのウェブサイトでも。' },
    { start: 9000, end: 11200, text: 'Don’t wait. Try it now.', ja: '待たないで。今すぐ試そう。' },
  ];
  const video = $('video'), player = $('player'), subs = $('subs'), subs2 = $('subs2');
  const translated = new Map(); // language -> the four lines
  let prefs = await SubSettings.loadTranslation();
  let settings = await SubSettings.load();
  let shown = null; // the cue on screen and its language, so a frame with nothing new draws nothing

  const style = document.createElement('style');
  style.textContent = SubRender.CSS;
  document.head.append(style);

  // The person's own look, sized as if the player were twice as tall: at its
  // real height the text would be too small to read on a page.
  function restyle() {
    const s = Object.assign({}, settings, { scale: true });
    const h = player.clientHeight * 2.2, w = player.clientWidth;
    SubRender.applyStyle(subs, s, h, w);
    // The second set sits at the other edge, as over a video (content.js dualSettings).
    SubRender.applyStyle(subs2, Object.assign({}, s, { place: s.place === 'top' ? 'bottom' : 'top', bottom: s.dualDistance }), h, w);
  }
  restyle();
  new ResizeObserver(restyle).observe(player);
  SubRender.ensureFont(document, settings.font).catch(() => {});

  // The original for a target language: English, or Japanese when the target is English.
  const sourceFor = (to) => CUES.map((c) => (to === 'en' ? c.ja : c.text));
  // The lines in a language once they arrived; 'orig' is what the main subtitles come from.
  const linesIn = (code) => (code === 'orig' ? sourceFor(prefs.translateTo) : translated.get(code));
  const secondOn = () => !!settings.dual;

  function draw() {
    const now = video.currentTime * 1000;
    const i = CUES.findIndex((c) => now >= c.start && now < c.end);
    const lines = linesIn(prefs.translateTo), lines2 = secondOn() ? linesIn(prefs.secondLang) : null;
    const key = [i, lines ? prefs.translateTo : '', lines2 ? prefs.secondLang : '', secondOn()].join('|');
    if (key === shown) return;
    shown = key;
    const original = i < 0 ? '' : sourceFor(prefs.translateTo)[i];
    const text = i < 0 ? '' : lines ? lines[i] : original;
    SubRender.renderCues(subs, text ? [{ text }] : []);
    SubRender.renderCues(subs2, i >= 0 && lines2 ? [{ text: lines2[i] }] : []);
    // The original in the corner only when the line below it differs from it,
    // and not with a second set: that one has the top of the picture.
    const differs = !!text && text !== original && !secondOn();
    $('orig').hidden = !differs;
    if (differs) $('origText').textContent = original;
  }
  function loop() {
    draw();
    if (!video.paused) requestAnimationFrame(loop);
  }
  video.addEventListener('play', () => { player.classList.remove('paused'); $('playPause').setAttribute('aria-label', t('Pause')); loop(); });
  video.addEventListener('pause', () => { player.classList.add('paused'); $('playPause').setAttribute('aria-label', t('Play')); });
  video.addEventListener('seeked', draw);
  $('playPause').addEventListener('click', () => (video.paused ? video.play().catch(() => {}) : video.pause()));

  // Moving pictures only for people who haven't asked for less motion: they
  // get a still with its first line, and the button to start it.
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    player.classList.add('paused');
    $('playPause').setAttribute('aria-label', t('Play'));
    video.currentTime = 1;
  } else {
    video.play().catch(() => { player.classList.add('paused'); });
  }

  // Asks for the main language and, when it is on, the second one.
  async function translate() {
    const wanted = () => [prefs.translateTo].concat(secondOn() && prefs.secondLang !== 'orig' ? [prefs.secondLang] : []);
    const asked = wanted();
    $('demoError').hidden = true;
    let failed = false;
    await Promise.all(asked.filter((to) => !translated.has(to)).map(async (to) => {
      let res = null;
      try { res = await chrome.runtime.sendMessage({ type: 'translate', to, texts: sourceFor(to) }); } catch (e) { /* the worker is asleep or gone */ }
      if (res && res.ok && Array.isArray(res.texts) && res.texts.length === CUES.length) translated.set(to, res.texts.map((s) => String(s).trim()));
      else failed = true;
    }));
    if (asked.join() !== wanted().join()) return; // another choice was made meanwhile: its own call answers
    $('demoError').hidden = !failed;
    shown = null;
    draw();
  }

  // ---------- the language ----------

  const cap = (s) => s.charAt(0).toLocaleUpperCase(SubI18n.lang) + s.slice(1);
  const option = (value, text) => {
    const o = document.createElement('option');
    o.value = value;
    o.textContent = text;
    return o;
  };
  const langOptions = () => SubSettings.LANGUAGES.map(([code]) => option(code, (SubSettings.flag(code) + ' ' + cap(SubSettings.languageName(code))).trim()));
  $('lang').replaceChildren(...langOptions());
  $('lang').value = prefs.translateTo;
  $('lang').addEventListener('change', () => {
    prefs.translateTo = $('lang').value;
    SubSettings.saveTranslation({ translateTo: prefs.translateTo }).then((saved) => {
      prefs.secondLang = saved.secondLang;
      showSecond();
      translate();
    });
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.translateTo && changes.translateTo.newValue !== prefs.translateTo) {
      prefs.translateTo = changes.translateTo.newValue;
      $('lang').value = prefs.translateTo;
      showSecond();
      translate();
    }
    if (changes.secondLang && changes.secondLang.newValue !== prefs.secondLang) {
      prefs.secondLang = changes.secondLang.newValue || 'orig';
      showSecond();
      translate();
    }
    // A look changed in the popup shows here too, and so does its "Second subtitles" switch.
    if (changes.settings) SubSettings.load().then((s) => { settings = s; restyle(); showSecond(); translate(); $('forDeaf').checked = !!s.forDeaf; SubRender.ensureFont(document, s.font).catch(() => {}); });
  });

  // ---------- the optional second language ----------

  // The popup's "Second subtitles" switch and its language: the original, or
  // any language. Off until asked for; the sample shows it the moment it is on.
  $('second').replaceChildren(option('orig', t('Original')), ...langOptions());
  function showSecond() {
    const on = secondOn();
    $('secondAdd').hidden = on;
    $('secondRow').hidden = $('secondNote').hidden = !on;
    SubSettings.lockMain($('second'), prefs.translateTo, (name) => t('{lang} (main subtitles)', { lang: name }));
    $('second').value = prefs.secondLang || 'orig';
  }
  async function setSecond(on) {
    settings = await SubSettings.save({ dual: on });
    showSecond();
    translate();
  }
  $('secondAdd').addEventListener('click', () => setSecond(true).then(() => $('second').focus()));
  $('secondRemove').addEventListener('click', () => setSecond(false).then(() => $('secondAdd').focus()));
  $('second').addEventListener('change', () => {
    prefs.secondLang = $('second').value;
    SubSettings.saveTranslation({ secondLang: prefs.secondLang });
    translate();
  });
  showSecond();
  translate();

  // ---------- deaf or hard of hearing ----------

  // The Controls tab's switch: captions for the deaf first, and sound labels
  // kept (turning it on shows them, as in the popup).
  $('forDeaf').checked = !!settings.forDeaf;
  $('forDeaf').addEventListener('change', async () => {
    const on = $('forDeaf').checked;
    settings = await SubSettings.save(on ? { forDeaf: true, hideSounds: false, holdLines: true } : { forDeaf: false, holdLines: false });
  });

  // ---------- the color, once the icon is pinned ----------

  // Optional: violet stays unless a swatch is clicked. SubTheme (lib/theme.js)
  // recolors this page at once and keeps it for the popup and the cards on videos.
  // Swatch colors as in popup.html's #uiAccent.
  const SWATCHES = { violet: ['#7a41e4', 'Purple'], blue: ['#0162d4', 'Blue'], teal: ['#007374', 'Teal'], pink: ['#bf1c80', 'Pink'], orange: ['#9d5403', 'Orange'], yellow: ['#ffc927', 'Yellow'] };
  const dots = SubTheme.ACCENTS.map((key) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.accent = key;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', t(SWATCHES[key][1]));
    b.title = t(SWATCHES[key][1]);
    b.style.setProperty('--c', SWATCHES[key][0]);
    b.addEventListener('click', () => { SubTheme.setAccent(key); markAccent(); });
    return b;
  });
  function markAccent() {
    for (const b of dots) b.setAttribute('aria-checked', String(b.dataset.accent === SubTheme.getAccent()));
  }
  $('accentDots').append(...dots);
  markAccent();
  addEventListener('storage', (e) => { if (e.key === 'accent') markAccent(); }); // changed in the popup meanwhile

  // ---------- "Pin the icon" ----------

  // Chrome says whether the icon sits in the toolbar. Asked again while the
  // page is in front, until it does. A browser without the call keeps the step
  // as it is.
  const canAsk = !!(chrome.action && chrome.action.getUserSettings);
  let pinTimer = 0;
  async function checkPin() {
    const s = await chrome.action.getUserSettings().catch(() => null);
    if (!s || !s.isOnToolbar) return;
    clearInterval(pinTimer);
    document.removeEventListener('visibilitychange', watchPin);
    $('pinStep').className = 'ok';
    $('pinStep').querySelector('.n').textContent = '✓';
    $('pinTitle').textContent = t($('pinTitle').dataset.done);
    $('playStep').className = 'now';
    $('pinColor').hidden = false;
  }
  function watchPin() {
    clearInterval(pinTimer);
    if (document.hidden) return;
    checkPin();
    pinTimer = setInterval(checkPin, 1500);
  }
  if (canAsk) {
    document.addEventListener('visibilitychange', watchPin);
    watchPin();
  } else {
    $('pinColor').hidden = false; // the step never ticks here, so the color is offered at once
  }

  // ---------- leaving ----------

  $('privacyLink').href = SubSettings.PRIVACY_URL;
  $('done').addEventListener('click', async () => {
    const tab = await chrome.tabs.getCurrent().catch(() => null);
    if (tab) chrome.tabs.remove(tab.id).catch(() => window.close());
    else window.close();
  });
})();

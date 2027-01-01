// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// Popup: loads files, lists found subtitles, edits settings (applied live).
(async function () {
  'use strict';
  const { SubLib, SubSettings, SubRender, SubI18n } = globalThis;
  const $ = (id) => document.getElementById(id);
  const t = SubI18n.t;
  await SubI18n.load();
  SubI18n.translatePage(document.body);

  // ---------- tabs ----------

  // Three tabs fixed at the top: Subtitles (translate, sync, second subtitles, your own files and audio), Style, Controls.
  // The last one used is remembered, so the popup opens where you left it.
  const tabs = [...document.querySelectorAll('.tabbar [role=tab]')];
  let onStyleShown = () => {}; // set once the preview exists; it measures its width when shown
  function showTab(tabBtn, focus) {
    for (const b of tabs) {
      const on = b === tabBtn;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      $(b.getAttribute('aria-controls')).classList.toggle('active', on);
    }
    if (focus) tabBtn.focus();
    window.scrollTo(0, 0);
    try { localStorage.setItem('popupTab', tabBtn.id); } catch (e) { /* just not remembered */ }
    if (tabBtn.id === 'tabStyle') onStyleShown();
  }
  for (const b of tabs) {
    b.addEventListener('click', () => showTab(b));
    b.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      showTab(tabs[(tabs.indexOf(b) + step + tabs.length) % tabs.length], true);
    });
  }
  try {
    const saved = $(localStorage.getItem('popupTab'));
    if (saved && tabs.includes(saved)) showTab(saved);
  } catch (e) { /* first tab */ }

  // ---------- something stopped working ----------

  // One card above the tabs, so a problem doesn't hide inside a folded section.
  // Hidden with × until the problem changes (remembered until the browser closes).
  const isDeadError = (m) => /Receiving end does not exist|Could not establish connection|Extension context invalidated/i.test(String(m || ''));
  let alertNow = null; // { id, sig, onMain }
  async function showAlert({ id, title, text, main, onMain, tips }) {
    const sig = id + ':' + text;
    try {
      const { alertHidden } = await chrome.storage.session.get('alertHidden');
      if (alertHidden === sig) return;
    } catch (e) { /* shown */ }
    alertNow = { id, sig, onMain };
    $('alertTitle').textContent = title;
    $('alertText').textContent = text;
    $('alertMain').textContent = main;
    $('alertTips').replaceChildren(...(tips || []).map((tip) => {
      const li = document.createElement('li');
      // `code` parts can be selected and copied at once.
      tip.split(/`([^`]+)`/).forEach((part, i) => li.append(i % 2 ? Object.assign(document.createElement('code'), { textContent: part }) : part));
      return li;
    }));
    $('alertTips').hidden = true;
    $('alertMore').hidden = !(tips && tips.length);
    $('alertMore').textContent = t('Tips');
    $('alertCard').hidden = false;
  }
  function hideAlert(id) {
    if (alertNow && alertNow.id === id) { $('alertCard').hidden = true; alertNow = null; }
  }
  $('alertMain').addEventListener('click', () => alertNow && alertNow.onMain());
  $('alertMore').addEventListener('click', () => {
    $('alertTips').hidden = !$('alertTips').hidden;
    $('alertMore').textContent = $('alertTips').hidden ? t('Tips') : t('Hide tips');
  });
  $('alertClose').addEventListener('click', () => {
    if (alertNow) chrome.storage.session.set({ alertHidden: alertNow.sig }).catch(() => {});
    $('alertCard').hidden = true;
    alertNow = null;
  });

  // The background part does the finding, the translating and the AI. When
  // Chrome fails to start it again, all of that stops without a word.
  function showDead() {
    showAlert({
      id: 'dead',
      title: t('Subtitle Overlay stopped in the background'),
      text: t('Subtitles from videos, translations and the AI can’t work until it starts again. After Restart, reload the video page.'),
      main: t('Restart'),
      onMain: () => chrome.runtime.reload(),
      tips: [
        t('Chrome sometimes fails to start an extension again after an update or after the computer sleeps.'),
        t('If it keeps happening, open `chrome://extensions` and look at Errors under Subtitle Overlay.'),
      ],
    });
  }
  // A stopped worker either fails at once ("Receiving end does not exist") or never answers.
  Promise.race([
    chrome.runtime.sendMessage({ type: 'ping' }).then(() => 'ok', (e) => (isDeadError(e && e.message) ? 'dead' : 'ok')),
    new Promise((r) => setTimeout(() => r('dead'), 4000)),
  ]).then((state) => { if (state === 'dead') showDead(); });

  // ---------- support the creator ----------

  // The name is a link, so the sentence is split around {name} instead of translated as page text.
  // The 💜 in the sentence becomes the heart icon of "Support the creator", in the accent
  // color (popup.css .credit-heart): it follows the chosen color and light or dark.
  const [before, after] = t('Created with 💜 by {name} in Vietnam').split('{name}');
  const author = Object.assign(document.createElement('a'), { href: 'https://cleedek.com/?utm_source=subtitle-overlay.author', target: '_blank', rel: 'noopener', textContent: 'Cleedek' });
  const withHeart = (text) => text.split(/💜\uFE0F?/u).flatMap((part, i) => {
    if (!i) return [part];
    const heart = document.createElement('span');
    heart.className = 'credit-heart';
    heart.innerHTML = '<svg width="11" height="11" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13.5S2 10 2 6a3 3 0 0 1 6-1 3 3 0 0 1 6 1c0 4-6 7.5-6 7.5Z" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';
    heart.setAttribute('role', 'img');
    heart.setAttribute('aria-label', '♥');
    return [heart, part];
  });
  $('credit').append(...withHeart(before), author, ...withHeart(after || ''));

  // Opening it counts as a tip (whether they paid, nobody can know): the support
  // cards over the video never come again (SubSettings.supportAskPick).
  function showSupport(on) {
    if (on) chrome.storage.local.set({ tipped: Date.now() });
    document.body.classList.toggle('support', on);
    window.scrollTo(0, 0);
    (on ? $('supportBack') : $('supportOpen')).focus();
  }
  $('supportOpen').addEventListener('click', () => showSupport(true));
  $('supportBack').addEventListener('click', () => showSupport(false));
  // The quiet line under the colors on "Theme & color": not an asking card, so no askLast.
  $('prefsSupport').addEventListener('click', () => { document.body.classList.remove('prefs'); showSupport(true); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('support')) { e.preventDefault(); showSupport(false); }
  });
  const payTabs = document.querySelectorAll('#supportView .segmented [role=tab]');
  function selectPayTab(tabBtn) {
    for (const b of payTabs) {
      b.setAttribute('aria-selected', String(b === tabBtn));
      $(b.getAttribute('aria-controls')).hidden = b !== tabBtn;
    }
  }
  for (const tabBtn of payTabs) tabBtn.addEventListener('click', () => selectPayTab(tabBtn));

  // Which tabs show depends on language only, never location: the language picked in the extension,
  // then the browser's own. Ko-fi opens first, except a local bank QR for Czech and Vietnamese speakers.
  // Revolut only for European languages (the extension's own), where people are likely to have it.
  const browserLang = (chrome.i18n ? chrome.i18n.getUILanguage() : navigator.language || '').toLowerCase().split('-')[0];
  const payLangs = [SubI18n.lang, browserLang];
  const REVOLUT_LANGS = ['cs', 'en', 'de', 'fr', 'es', 'it', 'nl', 'pt', 'pl', 'sk', 'hu', 'ro', 'hr', 'el', 'da', 'sv', 'no', 'fi', 'sl', 'lt', 'lv', 'et', 'ca'];
  $('tabRevolut').hidden = !REVOLUT_LANGS.includes(SubI18n.lang); // the extension's language alone: an English browser is too common to say anything
  const bankLang = payLangs.find((l) => l === 'cs' || l === 'vi');
  const localTab = { cs: $('tabBankCz'), vi: $('tabBankVn') }[bankLang];
  if (localTab) {
    localTab.hidden = false;
    selectPayTab(localTab);
  }
  // Alipay (Filip's Stripe link) for Chinese only (Simplified and Traditional): it comes first and opens first.
  if (SubI18n.lang.startsWith('zh')) {
    $('tabAlipay').hidden = false;
    selectPayTab($('tabAlipay'));
  }
  for (const btn of document.querySelectorAll('.pay-card .copy')) {
    const label = btn.textContent;
    btn.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(btn.dataset.copy); btn.textContent = t('Copied'); }
      catch (e) { btn.textContent = t('Copy failed'); }
      setTimeout(() => { btn.textContent = label; }, 1500);
    });
  }

  // ---------- Snap Translate, the creator's other extension ----------

  // Its ID is known once it is in the Chrome Web Store (the store link goes in popup.html then).
  // Until then the card can't tell whether Snap Translate is installed.
  const SNAP_TRANSLATE_ID = '';

  setupFeedback({ ext: 'subtitle-overlay', name: 'Subtitle Overlay', i18n: SubI18n });
  setupPrefsView(['uiLang', 'uiTheme', 'uiAccent']);
  setupWhatsNew({ slug: 'subtitle-overlay', i18n: SubI18n }).catch(() => {});

  // A card in the footer, hidden for good once closed. Not shown when Snap Translate is
  // already installed: it answers a "hello" from another extension, and nothing else is asked.
  // It counts as an asking card (at most one a month, SubSettings.askAllowed), comes only
  // after 2 weeks of use, and has one day: after that it doesn't come back.
  const SISTER_AFTER_DAYS = 14;
  (async () => {
    const data = await chrome.storage.local.get(['sisterClosed', 'sisterShownAt', 'installedAt', 'askLast', 'supportAsk', 'supportAskAudio', 'rateAsk']);
    if (data.sisterClosed) return;
    const now = Date.now();
    if (data.sisterShownAt && now - data.sisterShownAt >= SubSettings.ASK_GAP.sameMs) return; // its day is over
    if (!data.sisterShownAt && (!data.installedAt || now - data.installedAt < SISTER_AFTER_DAYS * 864e5)) return;
    if (!SubSettings.askAllowed(data, 'sister', now)) return;
    const installed = !!SNAP_TRANSLATE_ID && await chrome.runtime.sendMessage(SNAP_TRANSLATE_ID, { type: 'hello' }).then(Boolean, () => false);
    if (installed) return;
    $('sister').hidden = false;
    chrome.storage.local.set({ sisterShownAt: data.sisterShownAt || now, askLast: SubSettings.askMark(data.askLast, 'sister', now) });
  })();
  $('sisterClose').addEventListener('click', () => {
    $('sister').hidden = true;
    chrome.storage.local.set({ sisterClosed: true });
    $('supportOpen').focus();
  });

  const style = document.createElement('style');
  style.textContent = SubRender.CSS;
  document.head.appendChild(style);

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let frames = [];      // [{ frameId, report }]
  let settings = await SubSettings.load();

  // ---------- page state ----------

  async function scan() {
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        func: () => (window.__subOverlay ? window.__subOverlay.report() : null),
      });
      frames = results.filter((r) => r.result).map((r) => ({ frameId: r.frameId, report: r.result }));
    } catch (e) {
      frames = null;
    }
    renderPage();
  }

  const allVideos = () => (frames || []).flatMap((f) => f.report.videos.map((v) => Object.assign({ frameId: f.frameId, host: f.report.host }, v)));
  const loadedFrame = () => (frames || []).find((f) => f.report.loaded);

  // The video subtitles go to: the one showing them now, else the content
  // script's own pick in the top-most frame that has one, else the largest.
  function targetVideo() {
    const vids = allVideos();
    const chosen = $('videoSelect').value;
    if (chosen) {
      const [frameId, index] = chosen.split(':').map(Number);
      const v = vids.find((x) => x.frameId === frameId && x.index === index);
      if (v) return v;
    }
    const lf = loadedFrame();
    const current = vids.filter((v) => v.current && v.visible);
    if (lf) return current.find((v) => v.frameId === lf.frameId) || current[0];
    const playing = current.filter((v) => v.playing);
    const pool = playing.length ? playing : current.length ? current : vids.filter((v) => v.visible);
    return pool.sort((a, b) => b.width * b.height - a.width * a.height)[0];
  }

  function renderPage() {
    if (frames === null) {
      $('status').textContent = t('This page can’t be used (browser pages, the Web Store and PDFs are off limits).');
      for (const id of ['pick', 'clear']) $(id).disabled = true;
      $('loadSection').hidden = true;
      $('captured').replaceChildren();
      return;
    }
    const vids = allVideos().filter((v) => v.visible);
    const lf = loadedFrame();
    const anyPlaying = vids.some((v) => v.playing);
    $('status').textContent = vids.length
      ? t(anyPlaying ? '{n} videos on this page, playing' : '{n} videos on this page', { n: vids.length })
      : t('No video found yet. Start playing one, then reopen this.');

    $('loaded').hidden = !lf;
    // The top section is about what's on this video: nothing loaded and one video, no section (and no empty line).
    $('loadSection').hidden = !lf && vids.length < 2;
    $('syncSection').hidden = !lf; // nothing on the video, nothing to sync
    if (settings.dual) loadDualPic();
    renderRate(lf && lf.report.loaded);
    $('pickText').textContent = t(lf ? 'Load a different file' : 'Load subtitle file');
    if (lf) {
      const l = lf.report.loaded;
      $('loadedFile').textContent = l.name + ' · ' + t('{n} lines', { n: l.count }) + ' ·';
      $('loadedFile').title = l.name;
      $('subsOn').checked = l.on;
      $('encoding').value = l.encoding;
      const auto = $('encoding').querySelector('option[value=auto]');
      auto.textContent = t('Auto') + (l.encoding === 'auto' ? ' (' + l.usedEncoding + ')' : '');
      renderTranslate(l);
      const r = lf.report;
      $('siteHidden').hidden = !(r.siteHidden && r.siteHidden.length) && !r.siteVisible;
      $('siteHidden').classList.toggle('warn', !!r.siteVisible);
      $('siteHidden').textContent = r.siteVisible
        ? t('The site\u2019s own subtitles are still showing. Turn them off in its player.')
        : t('Site\u2019s own subtitles hidden: {list}', { list: (r.siteHidden || []).join(', ') });
    }

    // Video picker only when there is a real choice.
    $('videoPicker').hidden = vids.length < 2;
    if (vids.length > 1) {
      const target = targetVideo();
      $('videoSelect').replaceChildren(...vids.map((v, i) => {
        const o = document.createElement('option');
        o.value = v.frameId + ':' + v.index;
        o.textContent = t('Video {n}', { n: i + 1 }) + ' · ' + v.width + '×' + v.height + (v.playing ? ' · ' + t('playing') : '') + (v.frameId ? ' · ' + v.host : '');
        return o;
      }));
      if (target) $('videoSelect').value = target.frameId + ':' + target.index;
    }

    $('preview').hidden = anyPlaying;
    renderPreview();
    renderCaptured();
  }

  // ---------- loading into the page ----------

  async function loadIntoPage(name, b64, asr) {
    const target = targetVideo();
    if (!target) return { ok: false, error: t('No video found on this page.') };
    const lf = loadedFrame();
    if (lf && lf.frameId !== target.frameId) {
      await chrome.tabs.sendMessage(tab.id, { type: 'clear' }, { frameId: lf.frameId }).catch(() => {});
    }
    const res = await chrome.tabs.sendMessage(tab.id, { type: 'load', name, b64, encoding: 'auto', videoIndex: target.index, asr: !!asr }, { frameId: target.frameId })
      .catch((e) => ({ ok: false, error: t('The page didn’t answer. Reload the page and try again.') }));
    await scan();
    return res;
  }

  $('pick').addEventListener('click', () => $('file').click());
  $('file').addEventListener('change', async () => {
    const f = $('file').files[0];
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    const res = await loadIntoPage(f.name, SubLib.bytesToBase64(bytes));
    if (!res.ok) $('status').textContent = res.error;
    $('file').value = '';
  });

  $('subsOn').addEventListener('change', async () => {
    const lf = loadedFrame();
    if (lf) await chrome.tabs.sendMessage(tab.id, { type: 'run-action', action: { kind: 'toggle' } }, { frameId: lf.frameId }).catch(() => {});
    scan();
  });

  $('clear').addEventListener('click', async () => {
    const lf = loadedFrame();
    if (lf) await chrome.tabs.sendMessage(tab.id, { type: 'clear' }, { frameId: lf.frameId }).catch(() => {});
    scan();
  });

  $('encoding').addEventListener('change', async () => {
    const lf = loadedFrame();
    if (!lf) return;
    await chrome.tabs.sendMessage(tab.id, { type: 'set-encoding', encoding: $('encoding').value }, { frameId: lf.frameId }).catch(() => {});
    scan();
  });

  $('videoSelect').addEventListener('change', async () => {
    const t = targetVideo();
    const lf = loadedFrame();
    if (!t) return;
    if (lf && lf.frameId !== t.frameId) {
      // Move the loaded file to a video in another frame.
      const file = await chrome.tabs.sendMessage(tab.id, { type: 'export' }, { frameId: lf.frameId }).catch(() => null);
      if (file) await loadIntoPage(file.name, file.b64);
    } else {
      await chrome.tabs.sendMessage(tab.id, { type: 'select-video', index: t.index }, { frameId: t.frameId }).catch(() => {});
      scan();
    }
  });

  // ---------- translation ----------

  // The language picker sits right next to the button; whatever you pick is
  // remembered as your favourite and used by every Translate button.
  const prefs = await SubSettings.loadTranslation();
  let lang = prefs.translateTo;
  let dualPicAsked = false; // the picture under Second subtitles, asked for once
  for (const key of ['autoTranslate', 'ytCaptions', 'aiNotices', 'aiSaveFile', 'fixLines']) {
    $(key).checked = prefs[key];
    $(key).addEventListener('change', () => SubSettings.saveTranslation({ [key]: $(key).checked }));
  }
  // Turning subtitles on for you belongs to automatic mode: without it there is nothing to turn on for.
  const showYtCaptions = () => { $('ytCaptionsRow').hidden = !$('autoTranslate').checked; };
  $('autoTranslate').addEventListener('change', showYtCaptions);
  showYtCaptions();
  // How long improved subtitles stay under Saved subtitles.
  const keepNames = { off: t('Don’t keep'), 1: t('1 day'), 7: t('7 days'), 30: t('1 month'), 90: t('3 months'), forever: t('Forever') };
  $('keepFor').replaceChildren(...SubSettings.KEEP_FOR.map((v) => {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = keepNames[v];
    return o;
  }));
  $('keepFor').value = prefs.keepFor;
  $('keepFor').addEventListener('change', () => SubSettings.saveTranslation({ keepFor: $('keepFor').value }));
  // Shared improved subtitles: find (on by default), use automatically, share mine.
  for (const key of ['shareFind', 'shareAuto', 'shareMine']) {
    $(key).checked = prefs[key];
    $(key).addEventListener('change', () => { SubSettings.saveTranslation({ [key]: $(key).checked }); showShare(); });
  }
  async function showShare() {
    $('shareSetting').hidden = !SubSettings.SHARING;
    $('shareAutoRow').hidden = !$('shareFind').checked;
    const { shareCount } = await chrome.storage.local.get('shareCount');
    $('shareCountRow').hidden = !shareCount;
    if (shareCount) $('shareCountText').textContent = t('Shared: {n}', { n: shareCount });
    const on = [$('shareFind').checked && t('Finding'), $('shareFind').checked && $('shareAuto').checked && t('automatic'), $('shareMine').checked && t('sharing mine')].filter(Boolean);
    $('shareSummary').textContent = on.length ? on.join(' · ') : t('Off');
  }
  showShare();
  $('shareDelete').addEventListener('click', async () => {
    if (!confirm(t('Delete every subtitle you shared? This can’t be undone.'))) return;
    $('shareDelete').disabled = true;
    const r = await chrome.runtime.sendMessage({ type: 'share-delete' }).catch(() => null);
    $('shareDelete').disabled = false;
    if (r && r.ok) showShare(); else $('shareCountText').textContent = t('Didn’t work: {error}', { error: (r && r.error) || t('Failed.') });
  });
  // ---------- "Over the video": the language card, a small button, or nothing ----------
  // Also changed by dragging it over the video (content.js dragOver), so it follows the storage.
  const over = { mode: 'card', spot: 'tr' };
  const overSpots = [['tl', 'Top', 'Left'], ['tr', 'Top', 'Right'], ['ml', 'Middle', 'Left'], ['mr', 'Middle', 'Right'], ['bl', 'Bottom', 'Left'], ['br', 'Bottom', 'Right']].map(([spot, v, side]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.dataset.spot = spot;
    b.title = t(v) + ', ' + t(side);
    b.setAttribute('aria-label', b.title);
    b.addEventListener('click', () => { over.spot = spot; showOver(); chrome.storage.local.set({ cardSpot: spot }); });
    return b;
  });
  const overTiles = [...$('overTiles').children];
  $('overSpots').append(...overSpots);
  for (const b of overTiles) b.addEventListener('click', () => { over.mode = b.dataset.over; showOver(); chrome.storage.local.set({ overVideo: over.mode }); });
  // One stop for Tab, the arrows pick, as in any group of choices.
  for (const list of [overTiles, overSpots]) {
    for (const b of list) b.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowDown: list === overSpots ? 2 : 1, ArrowLeft: -1, ArrowUp: list === overSpots ? -2 : -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const next = list[(list.indexOf(b) + step + list.length) % list.length];
      next.focus();
      next.click();
    });
  }
  function showOver() {
    const pick = (list, on) => list.forEach((b) => { b.setAttribute('aria-checked', String(on(b))); b.tabIndex = on(b) ? 0 : -1; });
    pick(overTiles, (b) => b.dataset.over === over.mode);
    pick(overSpots, (b) => b.dataset.spot === over.spot);
    $('overSpots').classList.toggle('round', over.mode === 'button');
    $('overPlace').hidden = over.mode === 'off'; // nothing there to place
    $('overHint').textContent = t(over.mode === 'off' ? 'Switch subtitles in this window or with the keyboard. Short messages and the fullscreen button still show.'
      : 'You can also drag it over the video. It keeps clear of the player’s buttons.');
  }
  const readOver = async () => {
    const v = await chrome.storage.local.get(['overVideo', 'cardSpot']);
    over.mode = v.overVideo || 'card';
    over.spot = v.cardSpot || 'tr';
    showOver();
  };
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && (changes.overVideo || changes.cardSpot)) readOver(); });
  readOver();
  $('fixLinesHint').textContent = t('Pause the video and click Fix to change any translated line by hand.');
  // Lines fixed by hand over the video ('fix:<src>|<lang>', content.js saveFix).
  async function showFixes() {
    const all = await chrome.storage.local.get(null);
    const keys = Object.keys(all).filter((k) => k.startsWith('fix:'));
    const n = keys.reduce((sum, k) => sum + Object.keys((all[k] && all[k].lines) || {}).length, 0);
    $('fixSetting').hidden = !n;
    if (!n) return;
    modelDisk($('fixDisk'), {
      text: t('Fixed lines: {n}', { n }),
      ask: t('Delete all fixed lines ({n})?', { n }),
      after: t('They go from this browser. This can’t be undone.'),
      del: () => chrome.storage.local.remove(keys).then(() => ({ ok: true })),
      done: () => diskDone($('fixDisk'), t('Fixes deleted.')),
    });
  }
  showFixes();
  const cap = (s) => s.charAt(0).toLocaleUpperCase(SubI18n.lang) + s.slice(1);
  const langOption = ([code]) => {
    const o = document.createElement('option');
    o.value = code;
    o.textContent = (SubSettings.flag(code) + ' ' + cap(SubSettings.languageName(code))).trim();
    return o;
  };
  $('lang').replaceChildren(...SubSettings.LANGUAGES.map(langOption));
  $('lang').value = lang;

  // Second subtitles: the original file or any translation language.
  const orig = document.createElement('option');
  orig.value = 'orig';
  orig.textContent = t('Original');
  $('secondLang').replaceChildren(orig, ...SubSettings.LANGUAGES.map(langOption));
  const showSecondLang = (second) => {
    SubSettings.lockMain($('secondLang'), lang, (name) => t('{lang} (main subtitles)', { lang: name }));
    $('secondLang').value = second;
    showDual();
  };
  showSecondLang(prefs.secondLang);
  $('secondLang').addEventListener('change', () => { SubSettings.saveTranslation({ secondLang: $('secondLang').value }); showDual(); });

  // Translator: Google alone, or Google first and then, when you click Improve,
  // Gemini, Claude, OpenAI or a local model rewrites the lines (slower, but reads more
  // naturally). It never starts by itself: a key costs money, a local model the
  // computer's time.
  const TRANSLATOR_HINTS = {
    google: 'Google translates line by line, fast and free. Turn this on and an AI rewrites it with the whole scene in mind.',
    gemini: 'Google translates at once. Click Improve and Gemini rewrites it with the whole scene in mind. Needs an API key.',
    claude: 'Google translates at once. Click Improve and Claude rewrites it with the whole scene in mind. Needs an API key.',
    openai: 'Google translates at once. Click Improve and OpenAI rewrites it with the whole scene in mind. Needs an API key.',
    local: 'Google translates at once. Click Improve and an AI on your own computer rewrites it, so it reads like real speech. Free.',
  };
  let translator = prefs.translator;
  $('geminiKey').value = prefs.geminiKey;
  $('claudeKey').value = prefs.claudeKey;
  $('openaiKey').value = prefs.openaiKey;
  $('localKey').value = prefs.localKey || '';
  $('localUrl').value = prefs.localUrl;
  const modelKey = () => SubSettings.AI[translator].model;

  function aiMsg(text, isError) {
    $('aiMsg').hidden = !text;
    $('aiMsg').textContent = text || '';
    $('aiMsg').classList.toggle('error', !!isError);
    if (isError) $('aiDetails').open = true; // a problem shouldn't stay folded away
  }

  // "Improve with AI" under the translation on the video, once the AI translator has its
  // key and model (its name shows when you point at the button). Then Stop with how far it is,
  // and a line once it's done.
  const improveModel = () => {
    const ai = SubSettings.AI[translator];
    return ai && !(ai.key && !$(ai.key).value.trim()) ? $('aiModel').value : '';
  };
  function renderImprove() {
    const lf = loadedFrame();
    const l = lf && lf.report.loaded;
    const model = l && l.translatedTo ? improveModel() : '';
    const ai = model && l.ai && l.ai.model === model ? l.ai : null;
    const running = !!ai && ai.running;
    const b = $('improveBtn');
    b.hidden = !model || !!(ai && ai.finished) || !$('translateBtn').hidden;
    b.title = running ? '' : model;
    b.textContent = t(running ? 'Stop' : ai && ai.error ? 'Try again' : 'Improve with AI');
    if (!running) b.insertAdjacentHTML('afterbegin', '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M7 2.2 8.4 6 12.2 7.4 8.4 8.8 7 12.6 5.6 8.8 1.8 7.4 5.6 6ZM12.6 10.6l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6Z" fill="currentColor"/></svg>');
    $('improveBar').hidden = $('improveNote').hidden = !running;
    if (running) {
      const part = ai.total ? ai.done / ai.total : 0;
      $('improveBar').firstElementChild.style.width = part * 100 + '%';
      $('improveNote').textContent = t('Improving') + ' · ' + new Intl.NumberFormat(SubI18n.lang, { style: 'percent' }).format(part);
    }
    if (ai && ai.error && !running) translateMsg(ai.error);
    // No next step: what this is, in the button's place.
    const line = $('loadedState');
    line.hidden = !b.hidden || !$('translateBtn').hidden;
    line.classList.toggle('done', !!(ai && ai.finished));
    line.title = ai && ai.finished ? model : '';
    line.textContent = !l || line.hidden ? '' : ai && ai.finished ? t('Improved with AI')
      : !l.translatedTo && $('showOriginal').hidden ? t('Already in your language')
        : l.translatedTo && l.lang ? t('Original: {lang}', { lang: SubSettings.languageName(l.lang) }) : l.translatedTo ? '' : t('Original subtitles');
  }

  // The AI can't be reached: said at the top too, with what to check. Google's
  // translation doesn't depend on it, only Improve does.
  function aiProblem(error, found) {
    $('aiSummary').textContent = t('Not connected');
    $('aiSummary').classList.add('error');
    showAlert({
      id: 'ai',
      title: t('{name} isn’t working', { name: t(SubSettings.AI[translator].name) }),
      text: error + (/[.!?…]$/.test(error) ? ' ' : '. ') + t('Google’s translation still works, only Improve needs the AI.'),
      // Found at its usual address: fixed from here. Otherwise to the field that's wrong.
      main: found ? t('Use {url}', { url: found.url.replace(/^https?:\/\//, '') }) : t('Show settings'),
      onMain: found ? () => useAddress(found.url) : () => {
        showTab($('tabSubs'));
        $('aiDetails').open = true;
        const field = !$('urlMsg').hidden ? $('localUrl') : $('aiDetails');
        field.scrollIntoView({ block: 'center', behavior: 'smooth' });
        if (field === $('localUrl')) field.focus({ preventScroll: true });
      },
      tips: translator === 'local' ? [
        t('Start Ollama (open the app), or turn on the server in LM Studio.'),
        t('Check the address: Ollama uses `http://localhost:11434`, LM Studio `http://localhost:1234`.'),
        t('See which models are installed. In Terminal: `ollama list`'),
        t('If the server refuses the extension, allow it with OLLAMA_ORIGINS.'),
      ] : [
        t('Check that the API key is copied whole, with no spaces.'),
        t('Check that the account has credit or billing turned on.'),
        t('Check your internet connection.'),
      ],
    });
  }

  // Fills the model list from what the key or the local server offers.
  let modelsAsked = 0;
  // The line on top of the AI settings: connecting, connected, or not.
  function aiStatus(state, text) {
    $('aiStatus').hidden = false;
    $('aiStatus').className = 'ai-status' + (state ? ' ' + state : '');
    $('aiStatusText').textContent = text;
    $('aiRetry').hidden = state !== 'bad';
  }
  $('aiRetry').addEventListener('click', () => loadModels());

  // Nothing answers at the address: said under the address, not at the model
  // list (empty then, and not what's wrong). found: Ollama or LM Studio answers
  // at its usual address instead, one click away.
  function addressProblem(error, found) {
    $('localUrl').setAttribute('aria-invalid', 'true');
    $('urlMsg').textContent = error;
    $('urlMsg').hidden = false;
    $('urlFound').hidden = !found;
    if (found) {
      $('urlFoundText').textContent = t('{name} is running at {url}', { name: found.name, url: found.url.replace(/^https?:\/\//, '') });
      $('urlUse').textContent = t('Use');
      $('urlUse').onclick = () => useAddress(found.url);
    }
    $('aiModel').replaceChildren(Object.assign(document.createElement('option'), { value: '', textContent: t('Connect first') }));
    $('aiModel').disabled = true;
    $('aiDetails').open = true;
  }
  function clearAddressProblem() {
    $('localUrl').removeAttribute('aria-invalid');
    $('urlMsg').hidden = true;
    $('urlFound').hidden = true;
    $('aiModel').disabled = false;
  }
  async function useAddress(url) {
    $('localUrl').value = url;
    await SubSettings.saveTranslation({ localUrl: url });
    renderTranslator();
  }

  // Local, first time: a guide instead of "Not connected". Set up = a model was
  // picked once (localModel is saved then). Until then nothing here is an error,
  // the person just hasn't installed it yet. Every 3 s while the popup is open it
  // looks again, so the steps tick themselves. "Set it up yourself" shows the
  // usual settings (LM Studio, another address) instead.
  let localSetUp = !!prefs.localModel;
  let setupByHand = false;
  let setupShown = false; // the guide was on screen in this popup: say "Ready" when it's done
  let setupTimer = 0;
  const inSetup = () => translator === 'local' && !localSetUp && !setupByHand;
  function stopSetupPoll() { clearInterval(setupTimer); setupTimer = 0; }

  function setupStep(n, state) { // 'now' | 'done' | 'later'
    const li = $('lsStep' + n);
    li.className = 'ls-step ' + state;
    li.querySelector('.ls-n').textContent = state === 'done' ? '✓' : String(n);
    const title = li.querySelector('.ls-t');
    if (title.dataset.todo) title.textContent = t(state === 'done' ? title.dataset.done : title.dataset.todo);
    const body = li.querySelector('.ls-body');
    if (body) body.hidden = state !== 'now';
  }

  async function checkLocal() {
    const res = await chrome.runtime.sendMessage({ type: 'ai-models' }).catch((e) => ({ ok: false, error: e.message }));
    if (!inSetup()) return;
    // Something else than "nothing installed": refused, the background is down,
    // or LM Studio answers at its own address. The usual settings say what to do.
    if (!res || (!res.ok && (!res.unreachable || res.found))) {
      setupByHand = true;
      stopSetupPoll();
      $('localSetup').hidden = true;
      return renderTranslator();
    }
    if (res.ok && res.models.length) {
      localSetUp = true;
      stopSetupPoll();
      return renderTranslator();
    }
    setupShown = true;
    $('localSetup').hidden = false;
    $('aiDetails').hidden = true;
    hideAlert('ai');
    setupStep(1, res.ok ? 'done' : 'now');
    setupStep(2, res.ok ? 'now' : 'later');
    setupStep(3, 'later');
    renderSetupPick();
    if (!setupTimer) setupTimer = setInterval(() => (inSetup() ? checkLocal() : stopSetupPoll()), 3000);
  }

  // "Download": the background asks Ollama to download the model and writes the
  // progress to storage.session (also seen by a popup opened later).
  let pull = null;
  const gb = (b) => (b / 1e9).toLocaleString(SubI18n.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  // "1.6 GB" kept in one piece in Arabic/Persian (otherwise it shows as "GB 1.6"
  // or breaks across lines).
  const ltr = (s) => '⁨' + s.replace(' ', ' ') + '⁩';
  // Small DOM helpers (also used by the strips and cards below).
  const DISK_ICON = '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5 10h6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>';
  const h = (tag, cls, text) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, text != null ? { textContent: text } : {});
  const icon = (svg) => { const s = h('span'); s.style.display = 'contents'; s.innerHTML = svg; return s; };
  const bytesText = (b) => ltr(b >= 1e9 ? gb(b) + ' GB' : Math.max(1, Math.round(b / 1e6)) + ' MB');
  let switching = null; // { model, size, box, from }: see switchTo
  let localInfo = null; // { ollama, models: { name: bytes } }: see showLocal
  const pullRunning = () => !!pull && pull.state === 'running' && Date.now() - pull.at < 20000;
  // "running" that nobody updated for 20 s: it stopped (the background was shut down).
  const pullStopped = () => !!pull && (pull.state === 'error' || (pull.state === 'running' && !pullRunning()));

  // ---------- model sizes (local) ----------
  // For the language subtitles are translated into: Most accurate, Balanced,
  // Smallest, each the model that did best in our test (SubSettings.localPicks),
  // or "not yet" when no model of that size translates the language well enough.
  const LM = SubSettings.LOCAL_MODELS;
  const SIZES = SubSettings.LOCAL_SIZES;
  const SIZE_NAMES = { best: t('Most accurate'), balanced: t('Balanced'), small: t('Smallest') };
  const QUALITY = { 5: t('Best we tested'), 4: t('Very good'), 3: t('Good') };
  const modelGb = (m) => ltr(m.gb.toLocaleString(SubI18n.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' GB');
  const nameOf = (model) => (LM[model] ? LM[model].name : model);
  const sizeOk = (s) => SIZES.includes(s) ? s : 'best';
  // The size whose pick for this language is this model ('' if none).
  const sizeOf = (picks, model) => SIZES.find((s) => picks[s] && picks[s].model === model) || '';
  const langPill = (el, code) => { el.textContent = (SubSettings.flag(code) + ' ' + cap(SubSettings.languageName(code))).trim(); el.hidden = false; };
  function dots(q) {
    const s = h('span', 'q');
    s.setAttribute('role', 'img');
    s.setAttribute('aria-label', QUALITY[q] || '');
    for (let i = 1; i <= 5; i++) s.append(h('i', i <= q ? 'f' : ''));
    return s;
  }
  function sizeButtons(box, picks, size, onPick) {
    box.replaceChildren(...SIZES.map((s) => {
      const b = h('button');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(s === size));
      b.append(document.createTextNode(SIZE_NAMES[s]), h('small', '', picks[s] ? modelGb(LM[picks[s].model]) : t('not yet')));
      b.disabled = !picks[s];
      if (onPick) b.addEventListener('click', () => onPick(s));
      else b.tabIndex = -1;
      return b;
    }));
  }
  // "2 GB smaller, 2× faster, a few more small mistakes" (new against base).
  function diffText(model, q, base, baseQ) {
    const a = LM[model], b = LM[base];
    const parts = [];
    const d = b.gb - a.gb;
    const num = (n) => n.toLocaleString(SubI18n.lang, { maximumFractionDigits: 1 });
    if (Math.abs(d) >= 0.3) parts.push(t(d > 0 ? '{size} smaller' : '{size} bigger', { size: ltr(num(Math.abs(d)) + ' GB') }));
    const r = b.secs / a.secs;
    if (r >= 1.3) parts.push(t('{n}× faster', { n: num(r) }));
    else if (r <= 0.77) parts.push(t('{n}× slower', { n: num(1 / r) }));
    if (q && baseQ) parts.push(t(q > baseQ ? 'more accurate' : q >= baseQ ? 'as accurate' : q === baseQ - 1 ? 'a few more small mistakes' : 'more mistakes'));
    try { return new Intl.ListFormat(SubI18n.lang, { type: 'conjunction' }).format(parts); } catch (e) { return parts.join(', '); }
  }
  // The box under the switch: name, quality, speed, memory, and how it
  // compares with base (Most accurate in the guide, your model in the settings).
  function sizePanel(box, pick, isOurBest, base, baseQ, against) {
    const m = LM[pick.model];
    const top = h('div', 'top');
    top.append(h('b', '', m.name));
    if (isOurBest) top.append(h('span', '', t('Our pick')));
    const stats = h('dl', 'size-stats');
    const stat = (k, v, sub) => {
      const d = h('div');
      const dd = h('dd');
      dd.append(v, h('small', '', sub));
      d.append(h('dt', '', k), dd);
      return d;
    };
    stats.append(stat(t('Quality'), dots(pick.q), QUALITY[pick.q] || ''),
      stat(t('Speed'), Object.assign(h('bdi', '', '~' + m.secs + '\u00a0s'), { dir: 'ltr' }), t('for 30 lines')),
      stat(t('Memory'), ltr(m.ram + ' GB'), t('RAM needed')));
    box.replaceChildren(top, stats);
    if (base && base !== pick.model && LM[base]) {
      const diff = diffText(pick.model, pick.q, base, baseQ);
      if (diff) box.append(h('p', 'size-diff', t(against, { diff })));
    }
    box.hidden = false;
  }

  // The guide's step 2.
  let setupSize = sizeOk(prefs.localSize);
  function renderSetupPick() {
    const picks = SubSettings.localPicks(lang);
    if (!picks[setupSize]) setupSize = SIZES.find((s) => picks[s]) || 'best';
    const pick = picks[setupSize];
    langPill($('lsLang'), lang);
    sizeButtons($('lsSizes'), picks, setupSize, (s) => { setupSize = s; renderSetupPick(); });
    // No model translates this language well enough: only "not yet", nothing to download.
    $('lsPullStart').classList.toggle('no-model', !pick);
    if (!pick) {
      $('lsNotYet').hidden = false;
      $('lsNotYet').textContent = t('Smaller models don’t translate this language well enough yet. We check again every month.');
      renderPull();
      return;
    }
    const m = LM[pick.model];
    sizePanel($('lsPanel'), pick, setupSize === 'best', picks.best && picks.best.model, picks.best && picks.best.q, 'Compared with Most accurate: {diff}.');
    $('lsNotYet').hidden = !!picks.small; // a gap in the middle only says "not yet" on its button
    $('lsNotYet').textContent = t('Smaller models don’t translate this language well enough yet. We check again every month.');
    $('lsCmd').textContent = 'ollama pull ' + pick.model;
    $('lsFactSize').textContent = t('About {n} GB download', { n: Math.round(m.gb) });
    $('lsFactRam').textContent = t('Needs at least {n} GB of RAM', { n: m.ram });
    renderPull();
  }
  function renderPull() {
    const picks = SubSettings.localPicks(lang);
    const pick = picks[setupSize];
    const running = pullRunning();
    // A download of another size that stopped: the switch can still change it; Ollama keeps what came.
    const stopped = pullStopped() && !!pick && pull.model === pick.model;
    $('lsPullStart').hidden = running;
    $('lsPullRun').hidden = !running;
    if (running) {
      sizeButtons($('lsSizesLocked'), picks, sizeOf(picks, pull.model) || setupSize, null);
      $('lsPullName').textContent = t(pull.checking ? 'Trying out {model}…' : 'Downloading {model}', { model: nameOf(pull.model) });
      $('lsPullBar').style.width = (pull.total ? Math.min(100, pull.completed / pull.total * 100) : 0) + '%';
      $('lsPullText').textContent = pull.checking ? '' : pull.total
        ? t('{done} of {total} GB', { done: gb(pull.completed), total: gb(pull.total) })
        : t('Starting the download…');
    }
    $('lsPullError').hidden = !(pull && pull.state === 'error');
    $('lsPullError').textContent = pull && pull.state === 'error' ? pull.error : '';
    if (pick) $('lsPull').textContent = stopped ? t('Continue the download') : t('Download · {size}', { size: modelGb(LM[pick.model]) });
    renderSwitch();
  }
  chrome.storage.session.get('localPull').then(({ localPull }) => { pull = localPull || null; renderPull(); }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'session' || !changes.localPull) return;
    pull = changes.localPull.newValue || null;
    renderPull();
    if (pull && pull.state === 'done' && inSetup()) checkLocal();
  });
  function startPull(model) {
    pull = { state: 'running', model, at: Date.now(), completed: 0, total: 0 };
    renderPull();
    chrome.runtime.sendMessage({ type: 'ai-pull', model }).catch(() => {});
  }
  $('lsPull').addEventListener('click', async () => {
    const pick = SubSettings.localPicks(lang)[setupSize];
    if (!pick) return;
    prefs.localSize = setupSize;
    await SubSettings.saveTranslation({ localSize: setupSize });
    startPull(pick.model);
  });
  $('lsWhy').addEventListener('click', () => {
    const open = $('lsWhyText').hidden;
    $('lsWhyText').hidden = !open;
    $('lsWhy').setAttribute('aria-expanded', String(open));
    $('lsWhy').textContent = t(open ? 'Hide' : 'Why this model?');
  });
  $('lsCopy').addEventListener('click', async () => {
    await navigator.clipboard.writeText($('lsCmd').textContent).catch(() => {});
    $('lsCopy').textContent = t('Copied');
    setTimeout(() => { $('lsCopy').textContent = t('Copy'); }, 1500);
  });
  $('lsManual').addEventListener('click', () => {
    setupByHand = true;
    stopSetupPoll();
    $('localSetup').hidden = true;
    renderTranslator();
    $('aiDetails').open = true;
  });

  async function loadModels() {
    if (inSetup()) return checkLocal();
    const ask = ++modelsAsked;
    const saved = (await SubSettings.loadTranslation())[modelKey()];
    $('aiModel').replaceChildren();
    $('localDisk').hidden = true;
    clearAddressProblem();
    $('aiSummary').textContent = saved || '';
    aiStatus('', t('Connecting…'));
    aiMsg('');
    const res = await chrome.runtime.sendMessage({ type: 'ai-models' }).catch((e) => ({ ok: false, error: e.message }));
    if (ask !== modelsAsked) return;
    if (!res || !res.ok) {
      const error = res ? res.error : t('Translation failed.');
      aiStatus('bad', t('Not connected'));
      if (isDeadError(error)) {
        showDead();
        return aiMsg(t('The extension’s background part isn’t running. Press Restart at the top.'), true);
      }
      aiProblem(error, res && res.found);
      if (res && res.unreachable) return addressProblem(error, res.found);
      return aiMsg(error, true);
    }
    if (!res.models.length) {
      const error = translator === 'local' ? t('No models installed. In Terminal run: ollama pull gemma3:12b') : t('No models found for this key.');
      aiStatus('bad', t('Connected, but no models'));
      aiProblem(error);
      return aiMsg(error, true);
    }
    aiStatus('ok', t('Connected'));
    hideAlert('ai');
    $('aiSummary').classList.remove('error');
    $('aiModel').replaceChildren(...res.models.map((m) => Object.assign(document.createElement('option'), { value: m, textContent: m })));
    const pick = SubSettings.pickModel(translator, res.models, saved, lang, prefs.localSize);
    $('aiModel').value = pick;
    $('aiSummary').textContent = pick;
    if (pick !== saved) await SubSettings.saveTranslation({ [modelKey()]: pick });
    aiMsg('');
    renderImprove();
    await showLocal(res.models);
  }

  // The "Audio settings" fold: the translation and what was said (as a
  // second line), each improved by the AI model or not (only with Improve with
  // AI on: Google alone can't fix a transcript), and the note when it's ready.
  const IMPROVE = { both: [true, true], translation: [true, false], transcript: [false, true], none: [false, false] };
  const audioModelNames = { best: t('Most accurate'), balanced: t('Balanced'), small: t('Smallest') };
  $('audioModel').replaceChildren(...Object.keys(SubSettings.AUDIO_MODELS).map((v) => {
    const o = document.createElement('option');
    o.value = v;
    o.textContent = audioModelNames[v] + ' · ' + ltr(SubSettings.AUDIO_MODELS[v].size);
    return o;
  }));
  function showAudioModel() {
    const m = SubSettings.AUDIO_MODELS[prefs.audioModel] || SubSettings.AUDIO_MODELS[SubSettings.TRANSLATION.audioModel];
    $('audioModel').value = SubSettings.AUDIO_MODELS[prefs.audioModel] ? prefs.audioModel : SubSettings.TRANSLATION.audioModel;
    $('audioModelHint').textContent = t('Runs on this computer. About {n} of 100 words right.', { n: m.right });
  }
  showAudioModel();
  $('audioModel').addEventListener('change', () => {
    prefs.audioModel = $('audioModel').value;
    SubSettings.saveTranslation({ audioModel: prefs.audioModel });
    showAudioModel();
  });
  // A model this extension downloaded can be deleted here too: a quiet strip
  // with its size and Delete, the question in the same strip, then what
  // happened. o: { text, ask, after, del () -> { ok, error }, done (after ok) };
  // now: ask at once, with keep as the No button and kept () after it.
  function modelDisk(box, o) {
    function idle(error) {
      const del = h('button', 'danger-link', t('Delete'));
      del.type = 'button';
      del.addEventListener('click', ask);
      box.replaceChildren(h('p', 'info-strip'), ...(error ? [h('p', 'hint error', error)] : []));
      box.firstChild.append(icon(DISK_ICON), h('span', '', o.text), del);
      box.hidden = false;
    }
    function ask() {
      const strip = h('div', 'info-strip confirm');
      strip.setAttribute('role', 'group');
      const q = h('span', '', o.ask + ' ');
      q.append(h('i', '', o.after));
      const cancel = Object.assign(h('button', 'ghost', o.keep || t('Cancel')), { type: 'button' });
      const yes = Object.assign(h('button', 'danger', t('Delete')), { type: 'button' });
      cancel.addEventListener('click', () => (o.now ? o.kept() : idle()));
      yes.addEventListener('click', async () => {
        yes.disabled = cancel.disabled = true;
        yes.textContent = t('Deleting…');
        const res = await o.del().catch((e) => ({ ok: false, error: e.message }));
        if (!res || !res.ok) return idle((res && res.error) || t('Something went wrong.'));
        o.done();
      });
      const acts = h('span', 'strip-acts');
      acts.append(cancel, yes);
      strip.append(q, acts);
      box.replaceChildren(strip);
      if (!o.now) yes.focus({ focusVisible: false }); // the Delete link it replaces is gone: keep keyboard focus here
    }
    if (o.now) ask(); else idle();
  }
  function diskDone(box, text) {
    const strip = h('p', 'info-strip done');
    strip.append(h('span', 'ok-mark', '✓'), h('span', '', text));
    box.replaceChildren(strip);
    box.hidden = false;
  }

  // The speech model, in this browser's storage (background.js speechModelBytes).
  async function showSpeechDisk() {
    const res = await chrome.runtime.sendMessage({ type: 'speech-model' }).catch(() => null);
    if (!res || !res.ok || !res.bytes) { $('speechDisk').hidden = true; return; }
    const size = bytesText(res.bytes);
    modelDisk($('speechDisk'), {
      text: t('Downloaded · {size} in this browser', { size }),
      ask: t('Delete the speech model and free {size}?', { size }),
      after: t('It downloads again the next time you make subtitles from audio.'),
      del: () => chrome.runtime.sendMessage({ type: 'speech-model', op: 'delete' }),
      done: () => diskDone($('speechDisk'), t('Deleted, {size} free. It downloads again the next time you make subtitles from audio.', { size })),
    });
  }
  showSpeechDisk();

  // Our models in Ollama (background localModelInfo): the size row, the
  // "In Ollama · 8.1 GB · Delete" strip under the model list, the card when
  // there's a newer pick, and once, after a month without the local AI, an
  // offer to delete it. Ollama keeps the app; only the model goes.
  const deleteLocal = (model) => chrome.runtime.sendMessage({ type: 'local-model', op: 'delete', model });
  const mine = () => $('aiModel').value;
  function afterLocalDeleted() {
    $('localNudge').hidden = true;
    localSetUp = false; // nothing else installed: the guide comes back
    prefs.localModel = '';
    if (translator === 'local') loadModels();
  }
  async function showLocal(models) {
    for (const id of ['sizeField', 'localPick', 'localDisk']) $(id).hidden = true;
    if (translator !== 'local' || !models.some((m) => LM[m])) return;
    const res = await chrome.runtime.sendMessage({ type: 'local-model' }).catch(() => null);
    if (!res || !res.ok || !res.ollama || translator !== 'local') return;
    localInfo = res;
    // A download from an earlier popup that isn't the model in use: show it where it was started.
    if (!switching && pull && pull.state !== 'done' && LM[pull.model] && pull.model !== mine()) {
      switching = { model: pull.model, size: sizeOf(SubSettings.localPicks(lang), pull.model) || sizeOk(prefs.localSize), box: $('sizeChange'), from: mine() };
    }
    renderLocal();
  }
  function renderLocal() {
    if (!localInfo || translator !== 'local') return;
    const current = mine();
    showLocalDisk(current);
    if (!LM[current]) { $('sizeField').hidden = true; $('localPick').hidden = true; return; }
    const picks = SubSettings.localPicks(lang);
    const size = sizeOf(picks, current) || sizeOk(prefs.localSize);
    $('localSize').replaceChildren(...SIZES.map((s) => Object.assign(document.createElement('option'), {
      value: s, disabled: !picks[s], textContent: SIZE_NAMES[s] + ' · ' + (picks[s] ? modelGb(LM[picks[s].model]) : t('not yet')),
    })));
    $('localSize').value = size;
    $('sizeHint').textContent = sizeOf(picks, current) ? t('{model}, our pick for this language.', { model: nameOf(current) }) : nameOf(current);
    $('sizeField').hidden = false;
    if (switching && switching.box === $('sizeChange')) renderSwitch();
    else $('sizeChange').hidden = true;
    renderPickCard();
  }
  // Another size in the settings: the same panel as the guide, compared with
  // yours, and Download (or straight over if it's already in Ollama).
  $('localSize').addEventListener('change', () => {
    const s = $('localSize').value;
    const picks = SubSettings.localPicks(lang);
    const pick = picks[s];
    const box = $('sizeChange');
    if (!pick) return;
    if (pick.model === mine()) { box.hidden = true; return; }
    if (localInfo && localInfo.models[pick.model]) return switchTo(pick.model, s, box);
    const panel = h('div', 'size-panel');
    const yours = picks[sizeOf(picks, mine())];
    sizePanel(panel, pick, false, mine(), yours && yours.q, 'Compared with yours: {diff}.');
    const dl = Object.assign(h('button', 'primary wide', t('Download · {size}', { size: modelGb(LM[pick.model]) })), { type: 'button' });
    dl.addEventListener('click', () => switchTo(pick.model, s, box));
    box.replaceChildren(panel, dl, h('p', 'ls-d', t('{model} keeps working until the new one is ready. You can delete it afterwards.', { model: nameOf(mine()) })));
    box.hidden = false;
  });

  // Switching to another of our models: download it if needed (progress in the
  // box it started from), then use it and offer to delete the old one.
  function switchTo(model, size, box) {
    switching = { model, size, box, from: mine() };
    if (localInfo && localInfo.models[model]) return finishSwitch();
    startPull(model);
  }
  function renderSwitch() {
    if (!switching || !pull || pull.model !== switching.model) return;
    const { box, model, from } = switching;
    if (pull.state === 'done') return finishSwitch();
    const wrap = h('div', 'size-prog');
    const bar = h('div', 'ls-track');
    const fill = h('i');
    bar.append(fill);
    if (pullRunning()) {
      fill.style.width = (pull.total ? Math.min(100, pull.completed / pull.total * 100) : 0) + '%';
      wrap.append(h('b', '', t(pull.checking ? 'Trying out {model}…' : 'Downloading {model}', { model: nameOf(model) })), bar,
        h('p', 'ls-d', [pull.checking ? '' : pull.total ? t('{done} of {total} GB', { done: gb(pull.completed), total: gb(pull.total) }) : t('Starting the download…'),
          LM[from] ? t('{model} keeps working meanwhile.', { model: nameOf(from) }) : ''].filter(Boolean).join(' · ')));
      box.replaceChildren(wrap);
    } else {
      fill.style.width = (pull.total ? Math.min(100, pull.completed / pull.total * 100) : 0) + '%';
      wrap.append(h('b', '', t('The download stopped')), bar);
      if (pull.error) wrap.append(h('p', 'hint error', pull.error));
      const again = Object.assign(h('button', 'primary wide', t('Continue the download')), { type: 'button' });
      again.addEventListener('click', () => startPull(model));
      box.replaceChildren(wrap, again);
    }
    box.hidden = false;
  }
  let finishing = false;
  async function finishSwitch() {
    if (finishing || !switching) return;
    finishing = true;
    const { model, size, from } = switching;
    switching = null;
    prefs.localModel = model;
    prefs.localSize = size;
    await SubSettings.saveTranslation({ localModel: model, localSize: size });
    await chrome.storage.session.remove('localPull').catch(() => {});
    await loadModels();
    finishing = false;
    // Said at the top of the translation settings, where the card was.
    const box = $('localPick');
    const done = h('div', 'size-done');
    done.append(h('p', 'ls-ready', '✓ ' + t('Now translating with {model}.', { model: nameOf(model) })));
    const bytes = localInfo && localInfo.models[from];
    if (from && from !== model && LM[from] && bytes) {
      const strip = h('div', 'model-disk');
      done.append(strip);
      const size = bytesText(bytes);
      modelDisk(strip, {
        now: true, keep: t('Keep it'), kept: () => strip.remove(),
        text: t('In Ollama · {size}', { size }),
        ask: t('Delete {model} and free {size}?', { model: nameOf(from), size }),
        after: t('You can download it again anytime.'),
        del: () => deleteLocal(from),
        done: () => { diskDone(strip, t('Deleted, {size} free.', { size })); delete localInfo.models[from]; },
      });
    }
    box.replaceChildren(done);
    box.hidden = false;
  }

  // At the top: a newer pick for your language and size (a new version of the
  // extension brought it), or your size doesn't translate this language well
  // enough. Once per pick; the X hides it.
  const STAR = '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5 9.8 5.6l4.4.4-3.3 2.9 1 4.3L8 11 4.1 13.2l1-4.3L1.8 6l4.4-.4Z" fill="currentColor"/></svg>';
  const X_ICON = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 2.5l7 7m0-7l-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
  async function renderPickCard() {
    const box = $('localPick');
    if (switching && switching.box === box) return renderSwitch();
    const current = mine();
    const picks = SubSettings.localPicks(lang);
    const size = sizeOk(prefs.localSize);
    const want = picks[size] || picks.best;
    if (!want || sizeOf(picks, current)) { box.hidden = true; return; }
    const warn = !picks[size];
    const key = (warn ? 'warn|' : 'new|') + lang + '|' + (warn ? current : want.model);
    const { localPickOff = [] } = await chrome.storage.local.get('localPickOff');
    if (localPickOff.includes(key) || mine() !== current) { box.hidden = true; return; }
    const off = () => {
      box.hidden = true;
      chrome.storage.local.set({ localPickOff: localPickOff.concat(key).slice(-50) });
    };
    const have = localInfo && localInfo.models[want.model];
    const wantSize = warn ? sizeOf(picks, want.model) || 'best' : size;
    const card = h('div', 'pick-card' + (warn ? ' warn' : ''));
    const x = Object.assign(h('button', 'x'), { type: 'button' });
    x.setAttribute('aria-label', t('Not now'));
    x.append(icon(X_ICON));
    x.addEventListener('click', off);
    const ic = h('span', 'ic');
    ic.append(icon(STAR));
    const text = h('div');
    const head = h('div', 'pick-head');
    const pill = h('span', 'lang-pill');
    langPill(pill, lang);
    head.append(h('b', '', warn ? t('{size} isn’t good enough for this language yet', { size: SIZE_NAMES[size] })
      : t('New pick: {model}', { model: nameOf(want.model) })), pill);
    text.append(head);
    const yours = picks[sizeOf(picks, current)];
    const upgrade = SubSettings.modelUpgrade(lang, current);
    text.append(h('p', '', warn ? t('We recommend {size} ({gb}) for it.', { size: SIZE_NAMES[wantSize], gb: modelGb(LM[want.model]) })
      : t('Compared with yours: {diff}.', { diff: diffText(want.model, want.q, current, yours ? yours.q : upgrade && (upgrade.better ? want.q - 1 : want.q)) })
        + (upgrade ? ' ' + t('We test new models every month.') : '')));
    const go = Object.assign(h('button', 'primary', have ? t('Switch') : (warn ? t('Download · {size}', { size: modelGb(LM[want.model]) }) : t('Switch · {size}', { size: modelGb(LM[want.model]) }))), { type: 'button' });
    go.addEventListener('click', () => switchTo(want.model, wantSize, box));
    const acts = h('div', 'acts');
    acts.append(go);
    if (warn) {
      const anyway = Object.assign(h('button', '', t('Use it anyway')), { type: 'button' });
      anyway.addEventListener('click', off);
      acts.append(anyway);
    } else {
      const cmp = Object.assign(h('button', '', t('Compare')), { type: 'button' });
      cmp.setAttribute('aria-expanded', 'false');
      cmp.addEventListener('click', () => {
        const table = compareTable(current, yours ? yours.q : upgrade && (upgrade.better ? want.q - 1 : want.q), want);
        text.after(table);
        cmp.remove();
        acts.classList.add('one');
      });
      acts.append(cmp);
    }
    card.append(x, ic, text, acts);
    box.replaceChildren(card);
    box.hidden = false;
  }
  function compareTable(current, q, want) {
    const a = LM[current], b = LM[want.model];
    const wrap = h('div', 'full');
    const grid = h('div', 'pick-cmp');
    grid.setAttribute('role', 'table');
    const cell = (cls, v) => { const c = h('span', cls); c.append(v); return c; };
    const num = (text) => Object.assign(h('bdi', '', text), { dir: 'ltr' }); // "~60 s" stays in one piece in Arabic
    const better = (x, y) => (x < y ? ' up' : '');
    grid.append(cell('h', ''), cell('h', t('Yours')), cell('h new', t('New')),
      cell('k', t('Model')), cell('', a.name), cell('new', b.name),
      cell('k', t('Quality')), cell('', q ? dots(q) : '–'), cell('new', dots(want.q)),
      cell('k', t('Speed')), cell('', num('~' + a.secs + ' s')), cell('new' + better(b.secs, a.secs), num('~' + b.secs + ' s')),
      cell('k', t('Size')), cell('', modelGb(a)), cell('new' + better(b.gb, a.gb), modelGb(b)),
      cell('k', t('Memory')), cell('', ltr(a.ram + ' GB')), cell('new' + better(b.ram, a.ram), ltr(b.ram + ' GB')));
    wrap.append(grid);
    return wrap;
  }

  function showLocalDisk(current) {
    const bytes = localInfo && localInfo.models[current];
    if (translator !== 'local' || !LM[current] || !bytes) { $('localDisk').hidden = true; return; }
    const size = bytesText(bytes);
    modelDisk($('localDisk'), {
      text: t('In Ollama · {size}', { size }),
      ask: t('Delete {model} and free {size}?', { model: nameOf(current), size }),
      after: t('The Ollama app stays. You can download the model again anytime.'),
      del: () => deleteLocal(current),
      done: afterLocalDeleted,
    });
  }
  const NUDGE_AFTER = 30 * 24 * 3600 * 1000;
  async function maybeOfferLocalDelete() {
    const { localUsedAt, localNudgeOff } = await chrome.storage.local.get(['localUsedAt', 'localNudgeOff']);
    if (localNudgeOff) return;
    // Counted from now for people who had it before this version.
    if (!localUsedAt) return chrome.storage.local.set({ localUsedAt: Date.now() });
    if (Date.now() - localUsedAt < NUDGE_AFTER) return;
    const res = await chrome.runtime.sendMessage({ type: 'local-model' }).catch(() => null);
    if (!res || !res.ok || !res.models) return;
    // The one in use, else any of ours (the biggest: the most space to free).
    const names = Object.keys(res.models).sort((a, b) => res.models[b] - res.models[a]);
    const model = res.models[prefs.localModel] ? prefs.localModel : names[0];
    if (!model) return;
    const size = bytesText(res.models[model]);
    const box = $('localNudge');
    const text = h('div');
    text.append(h('strong', '', t('{model} takes {size}', { model: nameOf(model), size })),
      h('p', '', t('You haven’t translated with the local AI for a month. Delete it to free the space? You can download it again anytime.')));
    const yes = Object.assign(h('button', 'danger', t('Delete')), { type: 'button' });
    const keep = Object.assign(h('button', 'ghost', t('Keep it')), { type: 'button' });
    const acts = h('div', 'nudge-acts');
    acts.append(yes, keep);
    text.append(acts);
    box.replaceChildren(icon('<span class="nudge-ic">' + DISK_ICON + '</span>'), text);
    box.hidden = false;
    keep.addEventListener('click', () => {
      box.hidden = true;
      chrome.storage.local.set({ localNudgeOff: true });
    });
    yes.addEventListener('click', async () => {
      yes.disabled = keep.disabled = true;
      yes.textContent = t('Deleting…');
      const r = await deleteLocal(model).catch((e) => ({ ok: false, error: e.message }));
      if (!r || !r.ok) {
        yes.disabled = keep.disabled = false;
        yes.textContent = t('Delete');
        text.querySelector('.error')?.remove();
        return text.append(h('p', 'hint error', (r && r.error) || t('Something went wrong.')));
      }
      chrome.storage.local.set({ localNudgeOff: true });
      afterLocalDeleted();
      diskDone(box, t('Deleted, {size} free.', { size }));
      box.className = 'model-disk';
      box.hidden = false;
    });
  }
  maybeOfferLocalDelete();

  function showAudioImprove() {
    if (!$('audioSummary')) return;
    const ai = translator !== 'google';
    const [main, orig] = IMPROVE[prefs.audioImprove] || IMPROVE.both;
    const code = ($('lang') && $('lang').value) || prefs.translateTo;
    const lang = SubSettings.languageName(code);
    // The group's name: the same emoji flag as in the language list, then the language.
    $('audioMainLabel').textContent = (SubSettings.flag(code) + ' ' + lang).trim();
    $('audioImproveMain').checked = ai && main;
    $('audioImproveOrig').checked = ai && orig;
    $('audioImproveMain').disabled = $('audioImproveOrig').disabled = !ai;
    $('audioSecond').checked = prefs.audioSecond !== false;
    // Off: one line above both switches says why they're grey and leads to the AI switch.
    $('audioAiOff').hidden = ai;
    $('audioImproveHint').hidden = !ai;
    const shown = prefs.audioSecond !== false ? t('{lang} + what was said', { lang }) : lang;
    const better = !ai ? t('Google only') : main && orig ? t('AI: both') : main ? t('AI: translation') : orig ? t('AI: what was said') : t('no AI');
    $('audioSummary').textContent = [shown, better, $('audioNotify').checked && t('notification')].filter(Boolean).join(' · ');
  }
  // "Show where ›" under Audio settings: up to "Improve with AI", which lights up for a moment.
  $('audioAiGo').addEventListener('click', () => {
    const row = $('translatorSetting');
    row.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    row.classList.remove('flash');
    void row.offsetWidth; // restarts the animation on a second click
    row.classList.add('flash');
  });
  function renderTranslator() {
    showAudioImprove();
    $('aiOn').checked = translator !== 'google';
    $('aiNoticesSetting').hidden = translator === 'google'; // Controls tab: nothing to say without an AI
    $('aiPicker').hidden = translator === 'google';
    for (const b of document.querySelectorAll('[data-translator]')) {
      // aria-checked for screen readers, aria-selected for the shared segmented style.
      b.setAttribute('aria-checked', String(b.dataset.translator === translator));
      b.setAttribute('aria-selected', String(b.dataset.translator === translator));
    }
    $('translatorHint').textContent = t(TRANSLATOR_HINTS[translator] || TRANSLATOR_HINTS.google);
    $('geminiFields').hidden = translator !== 'gemini';
    $('claudeFields').hidden = translator !== 'claude';
    $('openaiFields').hidden = translator !== 'openai';
    $('localFields').hidden = translator !== 'local';
    const keyField = SubSettings.AI[translator] && SubSettings.AI[translator].key;
    const needsKey = !!keyField && !$(keyField).value.trim();
    // The AI settings stay folded once set up (the model shows on the fold); a missing key opens them.
    $('aiDetails').hidden = translator === 'google' || inSetup();
    $('localSetup').hidden = !inSetup() || !setupShown;
    $('localReady').hidden = !(translator === 'local' && localSetUp && setupShown);
    if (!inSetup()) stopSetupPoll();
    if (translator === 'google' || inSetup()) hideAlert('ai');
    $('aiStatus').hidden = true;
    clearAddressProblem();
    $('aiSummary').classList.remove('error');
    if (needsKey) {
      $('aiDetails').open = true;
      $('aiSummary').textContent = '';
    }
    $('modelField').hidden = translator === 'google' || needsKey;
    if (!$('modelField').hidden) loadModels();
    renderImprove();
  }
  for (const b of document.querySelectorAll('[data-translator]')) {
    b.addEventListener('click', async () => {
      translator = b.dataset.translator;
      prefs.aiPick = translator;
      await SubSettings.saveTranslation({ translator, aiPick: translator });
      renderTranslator();
    });
  }
  // Off = Google alone (it always translates first anyway). On = the AI picked last time, Local at first.
  $('aiOn').addEventListener('change', async () => {
    const known = prefs.aiPick === 'local' || !!SubSettings.AI[prefs.aiPick];
    translator = $('aiOn').checked ? (known ? prefs.aiPick : 'local') : 'google';
    if (translator !== 'google') prefs.aiPick = translator;
    await SubSettings.saveTranslation({ translator });
    renderTranslator();
  });
  $('geminiKey').addEventListener('change', async () => {
    await SubSettings.saveTranslation({ geminiKey: $('geminiKey').value.trim() });
    renderTranslator();
  });
  $('claudeKey').addEventListener('change', async () => {
    await SubSettings.saveTranslation({ claudeKey: $('claudeKey').value.trim() });
    renderTranslator();
  });
  $('openaiKey').addEventListener('change', async () => {
    await SubSettings.saveTranslation({ openaiKey: $('openaiKey').value.trim() });
    renderTranslator();
  });
  $('localKey').addEventListener('change', async () => {
    await SubSettings.saveTranslation({ localKey: $('localKey').value.trim() });
    renderTranslator();
  });
  $('localUrl').addEventListener('change', async () => {
    await SubSettings.saveTranslation({ localUrl: $('localUrl').value.trim() || SubSettings.TRANSLATION.localUrl });
    renderTranslator();
  });
  $('aiModel').addEventListener('change', () => {
    $('aiSummary').textContent = $('aiModel').value;
    SubSettings.saveTranslation({ [modelKey()]: $('aiModel').value });
    renderImprove();
  });
  renderTranslator();

  function renderTranslate(l) {
    // Already in the picked language and shown as they are: that counts too, only there is no other version.
    const showing = l.translatedTo || (l.already === lang || SubLib.langMatch(l.lang, lang) ? lang : '');
    const back = !l.translatedTo && !showing && l.known.includes(lang); // the original, while its translation waits
    const name = showing || l.lang;
    $('loadedTitle').textContent = !l.on ? t('Subtitles off') : name ? t('Showing {lang}', { lang: SubSettings.languageName(name) }) : t('Subtitles on');
    $('loadedTitle').classList.toggle('on', l.on);
    const orig = $('showOriginal');
    orig.hidden = !l.translatedTo && !back;
    orig.setAttribute('aria-pressed', String(back));
    orig.setAttribute('aria-label', back ? t('Show {lang}', { lang: SubSettings.languageName(lang) }) : t('Show original'));
    // Already showing the picked language: nothing to translate.
    $('translateBtn').hidden = showing === lang || back;
    $('translateBtn').textContent = t('Translate to {lang}', { lang: SubSettings.languageName(lang) });
    renderImprove();
  }

  function translateMsg(text) {
    $('translateMsg').hidden = !text;
    $('translateMsg').textContent = text || '';
  }

  // Asks the frame with the subtitles to translate them (the background does the Google request).
  async function translateLoaded(frameId) {
    const res = await chrome.tabs.sendMessage(tab.id, { type: 'translate', to: lang }, { frameId })
      .catch(() => ({ ok: false, error: t('The page didn’t answer. Reload the page and try again.') }));
    await scan();
    return res;
  }

  $('lang').addEventListener('change', async () => {
    showAudioImprove();
    lang = $('lang').value;
    showTranscribe();
    showSecondLang((await SubSettings.saveTranslation({ translateTo: lang })).secondLang);
    translateMsg('');
    const lf = loadedFrame();
    if (lf) renderTranslate(lf.report.loaded);
    renderCaptured();
    renderLangChip();
    if (googleFonts.length) renderFonts();
    renderPreview(true);
    // Each language has its own picks: the guide's sizes, the size row and the card follow.
    if (inSetup() && setupShown) renderSetupPick();
    else if (translator === 'local' && localInfo) renderLocal();
    if (lf) relanguage(lf.frameId);
  });

  // Subtitles already translated on the video change to the new language by
  // themselves (content.js); this shows that they're on their way.
  async function relanguage(frameId) {
    const to = lang;
    const b = $('translateBtn');
    b.disabled = true;
    const slow = setTimeout(() => { if (lang === to) b.textContent = t('Translating…'); }, 300);
    const res = await chrome.tabs.sendMessage(tab.id, { type: 'relanguage', to }, { frameId }).catch(() => null);
    clearTimeout(slow);
    if (lang !== to) return; // another one picked meanwhile: its own round ends this
    await scan();
    if (lang !== to) return;
    b.disabled = false;
    if (res && !res.ok) translateMsg(res.error || t('Translation failed.'));
  }

  // ---------- live subtitles (beta) ----------
  // Chrome lets the extension hear this tab only right after you opened the
  // popup on it, so the stream ID is asked for here and handed on.
  // Transcribe (beta): you don't hear the tab; when the video ends, the whole
  // transcript goes to the translation queue (with the AI model chosen below,
  // if any: Improve) and a notification says when it's done.
  let transcribing = false;
  function translatorName() {
    if (translator === 'google') return 'Google';
    return $('aiModel').value || { local: t('your local model'), gemini: 'Gemini', claude: 'Claude', openai: 'OpenAI' }[translator] || 'AI';
  }
  // What the AI model improves in a transcript (only with Improve with AI on):
  // the words heard in their own language, the translation, or both.
  const saveImprove = () => {
    const main = $('audioImproveMain').checked, orig = $('audioImproveOrig').checked;
    prefs.audioImprove = main && orig ? 'both' : main ? 'translation' : orig ? 'transcript' : 'none';
    SubSettings.saveTranslation({ audioImprove: prefs.audioImprove });
    showAudioImprove();
  };
  $('audioImproveMain').addEventListener('change', saveImprove);
  $('audioImproveOrig').addEventListener('change', saveImprove);
  $('audioSecond').addEventListener('change', () => {
    prefs.audioSecond = $('audioSecond').checked;
    SubSettings.saveTranslation({ audioSecond: prefs.audioSecond });
    showAudioImprove();
  });
  // On only with Chrome's permission for notifications, asked for right here.
  chrome.permissions.contains({ permissions: ['notifications'] }).then((has) => {
    $('audioNotify').checked = prefs.audioNotify && has;
    showAudioImprove();
  }, () => {});
  $('audioNotify').addEventListener('change', async () => {
    let on = $('audioNotify').checked;
    if (on) on = await chrome.permissions.request({ permissions: ['notifications'] }).catch(() => false);
    $('audioNotify').checked = on;
    prefs.audioNotify = on;
    SubSettings.saveTranslation({ audioNotify: on });
    showAudioImprove();
  });
  // Not offered for some languages (SubSettings.audioOffered), but a run under way can still be stopped.
  const showTranscribe = () => { $('transcribeBox').hidden = !transcribing && !SubSettings.audioOffered(lang); };
  function renderLive(error) {
    showTranscribe();
    $('transcribeLabel').textContent = transcribing ? t('Stop and translate what’s done') : t('Make subtitles from the audio');
    $('transcribeBtn').classList.toggle('primary', transcribing);
    $('transcribeHint').hidden = transcribing || !!error;
    const msg = error || (transcribing ? t('Listening, muted for you. Keep this tab open; you can close this window. Then it’s translated into {lang} with {model}.', { lang: SubSettings.languageName(prefs.translateTo), model: translatorName() })
      + ($('audioNotify').checked ? ' ' + t('You’ll get a notification.') : '') : '');
    $('liveMsg').textContent = msg;
    $('liveMsg').classList.toggle('error', !!error);
    $('liveMsg').hidden = !msg;
    // Started (or failed) from the card at the top: it goes, and what happened is shown.
    const fromCard = !$('noSubsCard').hidden;
    renderGuide();
    if (fromCard && msg) requestAnimationFrame(() => $('liveMsg').scrollIntoView({ block: 'center' }));
  }
  chrome.runtime.sendMessage({ type: 'live-state', tabId: tab.id }).then((s) => {
    transcribing = !!(s && s.on);
    renderLive(s && s.error);
  }, () => {});
  $('transcribeBtn').addEventListener('click', async () => {
    const b = $('transcribeBtn');
    // Asked first, while the click still counts: a note when the translation is done.
    // Asked once: a no turns "Notify me when ready" off instead of asking again next time.
    const asking = !transcribing && prefs.audioNotify && chrome.permissions ? chrome.permissions.request({ permissions: ['notifications'] }).then((ok) => {
      if (!ok) { prefs.audioNotify = false; $('audioNotify').checked = false; SubSettings.saveTranslation({ audioNotify: false }); showAudioImprove(); }
      return ok;
    }, () => false) : null;
    b.disabled = true;
    try {
      if (transcribing) {
        await chrome.runtime.sendMessage({ type: 'live-stop', tabId: tab.id });
        transcribing = false;
        renderLive();
        return;
      }
      await asking;
      const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: tab.id });
      const res = await chrome.runtime.sendMessage({ type: 'live-start', tabId: tab.id, streamId, mode: 'transcribe' });
      transcribing = !!(res && res.ok);
      renderLive(transcribing ? '' : (res && res.error) || t('Could not listen to this tab.'));
    } catch (e) {
      transcribing = false;
      renderLive(e.message || String(e));
    } finally { b.disabled = false; }
  });

  // "Subtitles from the audio" over the video (content.js) can't start the listening itself:
  // Chrome lets only this window do it. So it says to come here, and for a few minutes the
  // button is shown and lit up when this window opens: the one in the "no subtitles" card at
  // the top, or the one under "Your own subtitles" when that card has no place here.
  var audioNudged = false; // (var: renderGuide may run first)
  const nudgeAudio = () => chrome.storage.local.get('audioNudge').then(({ audioNudge }) => {
    if (!audioNudge || Date.now() - audioNudge > 5 * 60000 || transcribing || !SubSettings.audioOffered(lang)) return;
    chrome.storage.local.remove('audioNudge').catch(() => {});
    const subsTab = $('tabSubs');
    if (subsTab && subsTab.getAttribute('aria-selected') !== 'true') showTab(subsTab);
    audioNudged = true;
    renderGuide();
    const b = $('noSubsCard').hidden ? $('transcribeBtn') : $('noSubsStart');
    requestAnimationFrame(() => b.scrollIntoView({ block: 'center' }));
    b.classList.add('nudge');
    setTimeout(() => b.classList.remove('nudge'), 3600); // also ends the still outline with reduced motion
  }, () => {});

  // "Show settings" over the video, next to what went wrong with the AI (content.js openAiSettings):
  // this window opens at the AI settings, or does so the next time it's opened within a few minutes.
  chrome.storage.local.get('aiNudge').then(({ aiNudge }) => {
    if (!aiNudge) return;
    chrome.storage.local.remove('aiNudge').catch(() => {});
    if (Date.now() - aiNudge > 5 * 60000) return;
    showTab($('tabSubs'));
    if (!$('aiDetails').hidden) $('aiDetails').open = true;
    const row = $('translatorSetting');
    row.style.scrollMarginTop = '84px'; // under the tabs, which stay in place
    requestAnimationFrame(() => row.scrollIntoView({ block: 'start' }));
    row.classList.add('flash');
    const ai = SubSettings.AI[translator];
    if (ai && ai.key && !$(ai.key).value.trim()) $(ai.key).focus({ preventScroll: true });
  }, () => {});

  $('translateBtn').addEventListener('click', async () => {
    const lf = loadedFrame();
    if (!lf) return;
    const b = $('translateBtn');
    b.disabled = true;
    b.textContent = t('Translating…');
    translateMsg('');
    const res = await translateLoaded(lf.frameId);
    b.disabled = false;
    const lf2 = loadedFrame();
    if (lf2) renderTranslate(lf2.report.loaded);
    if (!res || !res.ok) translateMsg(res ? res.error : t('Translation failed.'));
  });

  // While the AI improves it, the card follows how far it is.
  setInterval(() => {
    const lf = loadedFrame();
    if (!document.hidden && lf && (lf.report.loaded.ai || {}).running && document.activeElement.tagName !== 'SELECT') scan();
  }, 2000);
  // The page starts the AI on the translation it shows (the background does the requests).
  $('improveBtn').addEventListener('click', async () => {
    const lf = loadedFrame();
    if (!lf) return;
    const { ai } = lf.report.loaded;
    if (ai && ai.running && ai.model === improveModel()) {
      await chrome.tabs.sendMessage(tab.id, { type: 'stop-improve' }, { frameId: lf.frameId }).catch(() => {});
      scan();
      return;
    }
    $('improveBtn').disabled = true;
    translateMsg('');
    const res = await chrome.tabs.sendMessage(tab.id, { type: 'improve' }, { frameId: lf.frameId })
      .catch(() => ({ ok: false, error: t('The page didn’t answer. Reload the page and try again.') }));
    await scan();
    $('improveBtn').disabled = false;
    if (!res || !res.ok) translateMsg(res ? res.error : t('Translation failed.'));
  });

  $('showOriginal').addEventListener('click', async () => {
    const lf = loadedFrame();
    if (!lf) return;
    translateMsg('');
    if (!lf.report.loaded.translatedTo) { // back to the translation, kept on the page
      const res = await translateLoaded(lf.frameId);
      if (!res || !res.ok) translateMsg(res ? res.error : t('Translation failed.'));
      return;
    }
    await chrome.tabs.sendMessage(tab.id, { type: 'show-original' }, { frameId: lf.frameId }).catch(() => {});
    scan();
  });

  // The background queue: its own tab, so it keeps going while the popup is closed.
  for (const [id, hash] of [['openBatch', ''], ['openSaved', '#saved']]) {
    $(id).addEventListener('click', () => { chrome.tabs.create({ url: chrome.runtime.getURL('batch.html' + hash) }); window.close(); });
  }

  // Files the queue hasn't finished show on the first screen. It only runs while its tab is
  // open: closed, the card says Resume, and opening the page carries on where it stopped.
  async function renderQueue() {
    const all = await chrome.storage.local.get(null);
    const { jobs = [], paused, startAt } = all.batchQueue || {};
    const left = [...jobs, ...Object.keys(all).filter((k) => k.startsWith('queue:')).map((k) => all[k])]
      .filter((j) => j && Array.isArray(j.lines) && (j.status === 'running' || j.status === 'waiting'));
    $('queueCard').hidden = !left.length;
    if (!left.length) return;
    const open = !!queueView();
    const job = left.find((j) => j.status === 'running') || left[0];
    const running = open && !paused && job.status === 'running';
    const fixing = job.phase === 'clean';
    const n = SubSettings.jobLines(job, fixing ? job.cleanChunks : job.chunks), total = job.lines.length;
    const prog = running ? SubSettings.jobProgress(job) : null;
    const reading = running && job.phase === 'notes';
    const state = running ? t(fixing ? 'Fixing the transcript' : reading ? 'Reading all the lines first' : 'Translating')
      : !open || (paused && !startAt) ? t('Paused')
        : paused ? t('Starts at {time}', { time: new Intl.DateTimeFormat(SubI18n.dates, { timeStyle: 'short' }).format(startAt) }) : t('Waiting');
    $('queueName').textContent = (job.title || job.name) + (left.length > 1 ? ' +' + (left.length - 1) : '');
    $('queueFill').style.width = Math.floor((prog && prog.reading != null ? prog.reading : n / total) * 100) + '%';
    $('queueNote').textContent = [state, (reading ? '' : n + ' / ') + t('{n} lines', { n: total }), SubSettings.etaText(prog, t)].filter(Boolean).join(' · ');
    $('queueGo').textContent = open ? t('Open the queue') : t('Resume');
  }
  $('queueCard').addEventListener('click', openQueueTab);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some((k) => k === 'batchQueue' || k.startsWith('queue:'))) renderQueue();
  });
  renderQueue();

  $('downloadLoaded').after(formatMenu($('downloadLoaded'), async (format) => {
    const lf = loadedFrame();
    const file = lf && await chrome.tabs.sendMessage(tab.id, { type: 'export' }, { frameId: lf.frameId }).catch(() => null);
    if (file) await download(file, format).catch((e) => translateMsg(e.message));
  }));
  for (const id of ['encoding', 'showOriginal', 'downloadLoaded', 'clear']) withTip($(id));

  // ---------- rating card ----------

  // Under the translation from the 10th translated video on (background.js counts
  // them, each page once). Not now asks again 25 videos later and a second Not now
  // ends it; rating or sharing ends it too, and so does the card over the video
  // (content.js, the same rateAsk).
  const STORE_URL = 'https://chromewebstore.google.com/detail/subtitle-overlay/kfiihdconjdcclppmdhopeejkbmkkalo';
  const RATE_FIRST = 10, RATE_AGAIN = 25;
  let { stats, rateAsk = {}, askLast, supportAsk, supportAskAudio } = await chrome.storage.local.get(['stats', 'rateAsk', 'askLast', 'supportAsk', 'supportAskAudio']);
  let rateState = ''; // '' until it shows in this popup, then 'ask', 'thanks' or 'gone'

  function renderRate(l) {
    if (rateState === 'thanks' || rateState === 'gone') return;
    const show = !!(l && l.translatedTo) && !rateAsk.done && !!stats && stats.videos >= (rateAsk.next || RATE_FIRST)
      && (rateState === 'ask' || SubSettings.askAllowed({ askLast, rateAsk, supportAsk, supportAskAudio }, 'rateAsk')); // one asking card a month
    $('rateCard').hidden = !show;
    if (!show || rateState) return;
    rateState = 'ask';
    askLast = SubSettings.askMark(askLast, 'rateAsk');
    chrome.storage.local.set({ askLast });
    $('rateCount').textContent = stats.videos;
    $('rateVideos').textContent = t('{n} videos translated', { n: stats.videos });
    $('rateLines').textContent = t('That’s {count} translated lines. Nice!', { n: stats.lines, count: stats.lines.toLocaleString(SubI18n.lang) });
    $('rateCard').classList.add('enter');
  }
  // The 10th video translated while the popup is open.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    // The card over the video (content.js) keeps its pages here and ends this one too.
    if (changes.rateAsk) rateAsk = changes.rateAsk.newValue || {};
    if (changes.askLast) askLast = changes.askLast.newValue;
    if (!changes.stats && !changes.rateAsk) return;
    if (changes.stats) stats = changes.stats.newValue;
    const lf = loadedFrame();
    renderRate(lf && lf.report.loaded);
  });

  const endRate = () => chrome.storage.local.set({ rateAsk: Object.assign(rateAsk, { done: true }) });

  // The thank-you takes the question's place; the card's height glides to the new one.
  function showRateThanks() {
    const card = $('rateCard');
    const from = card.offsetHeight;
    $('rateQuestion').hidden = true;
    $('rateThanks').hidden = false;
    $('rateThanks').classList.add('enter');
    const to = card.offsetHeight;
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      card.animate([{ height: from + 'px' }, { height: to + 'px' }], { duration: 240, easing: 'cubic-bezier(.25, 1, .5, 1)' });
    }
  }

  function closeRate() {
    if (rateState === 'ask') {
      const closed = (rateAsk.closed || 0) + 1;
      Object.assign(rateAsk, closed > 1 ? { closed, done: true } : { closed, next: stats.videos + RATE_AGAIN });
      chrome.storage.local.set({ rateAsk });
    }
    rateState = 'gone';
    $('rateCard').hidden = true;
    $('pick').focus();
  }
  $('rateClose').addEventListener('click', closeRate);
  $('rateLater').addEventListener('click', closeRate);

  // The Web Store opens in a new tab, which closes the popup: saved first.
  $('rateStore').addEventListener('click', async (e) => {
    e.preventDefault();
    await endRate();
    chrome.tabs.create({ url: $('rateStore').href });
    window.close();
  });

  $('rateShare').addEventListener('click', async () => {
    const label = $('rateShare').lastChild;
    try { await navigator.clipboard.writeText(STORE_URL); }
    catch (e) {
      const text = label.textContent;
      label.textContent = t('Copy failed');
      setTimeout(() => { label.textContent = text; }, 1500);
      return;
    }
    await endRate();
    rateState = 'thanks';
    showRateThanks();
  });

  // ---------- found subtitles ----------

  let capturedItems = [];
  const details = new Map(); // id -> details or { error }

  async function refreshCaptured() {
    capturedItems = await chrome.runtime.sendMessage({ type: 'get-captured', tabId: tab.id }).catch(() => []) || [];
    // Known from before (this window opened again, or the file was just downloaded): shown at once.
    for (const item of capturedItems) if (item.details) details.set(item.id, item.details);
    renderCaptured();
    for (const item of capturedItems) {
      if (details.has(item.id)) continue;
      details.set(item.id, null);
      chrome.runtime.sendMessage({ type: 'item-details', tabId: tab.id, id: item.id }).catch(() => null).then((res) => {
        details.set(item.id, res && res.ok ? res.details : { error: res ? res.error : t('Failed.') });
        if (res && res.lang) item.lang = res.lang;
        renderCaptured();
      });
    }
  }

  // Episode name from the page (top frame first), shown as the card title;
  // the file name moves into the line under it.
  function episodeTitle() {
    const top = (frames || []).find((f) => f.frameId === 0);
    return (top && top.report.title) || ((frames || []).find((f) => f.report.title) || { report: {} }).report.title || '';
  }

  // ---------- "How to start" ----------

  // For someone whose subtitles never showed yet: three steps that tick
  // themselves from what this page has. Gone for good once all three worked
  // (shown done that one time) or after the cross.
  var guide = null; // { done, videos } from storage (var: renderCaptured may run before this line)
  chrome.storage.local.get(['startGuide', 'stats']).then(({ startGuide, stats }) => {
    guide = { done: !!(startGuide && startGuide.done), videos: (stats && (stats.videos || stats.aiVideos)) || 0 };
    renderGuide();
  }).catch(() => {});
  const endGuide = () => { if (guide) guide.done = true; chrome.storage.local.set({ startGuide: { done: true } }).catch(() => {}); };
  $('guideClose').addEventListener('click', () => { endGuide(); $('startGuide').hidden = true; });

  function renderGuide() {
    const card = $('startGuide');
    if (renderNoSubs()) { card.hidden = true; return; }
    if (!guide || guide.done || guide.videos > 0 || frames === null || (!$('siteRow').hidden && !$('siteOn').checked)) { card.hidden = true; return; }
    const vids = allVideos().filter((v) => v.visible);
    const lf = loadedFrame();
    const video = vids.length > 0;
    const subs = !!lf || capturedItems.length > 0 || vids.some((v) => v.tracks && v.tracks.length);
    const shown = !!lf;
    const rows = [
      [video, t('Play a video'), t('Any video with subtitles, on any site.')],
      [subs, t('Turn on subtitles in the player'), t('The CC or Subtitles button in the site’s player. Some sites send subtitles only then. Any language works.')],
      [shown, t('The translation appears by itself'), t('Over the video, in your language. You can change the language below.')],
    ];
    const next = rows.findIndex(([ok]) => !ok);
    $('guideSteps').replaceChildren(...rows.map(([ok, title, note], i) => {
      const li = document.createElement('li');
      li.className = ok ? 'ok' : i === next ? 'now' : 'todo';
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.textContent = ok ? '✓' : String(i + 1);
      const body = document.createElement('div');
      const b = document.createElement('b');
      b.textContent = title;
      body.append(b);
      if (!ok && i === next) {
        const small = document.createElement('small');
        small.textContent = note;
        body.append(small);
      }
      li.append(dot, body);
      return li;
    }));
    const done = next === -1;
    card.classList.toggle('done', done);
    $('guideTitle').textContent = done ? t('All set. It works.') : t('How to start');
    card.hidden = false;
    if (done) endGuide(); // shown done this once
  }

  // ---------- No subtitles found yet ----------

  // A video played for a while and no subtitles came: first the player's CC
  // button (some sites send subtitles only then), else make them from the audio.
  // Not on YouTube (it nearly always has captions, sent only after CC) and not
  // while transcribing. The cross hides it on this site for good.
  const NO_SUBS_AFTER = 10; // seconds played
  var noSubsHidden = null; // sites where the cross was pressed (var: renderGuide may run first)
  chrome.storage.local.get('noSubsHidden').then(({ noSubsHidden: list }) => { noSubsHidden = Array.isArray(list) ? list : []; renderNoSubsSites(); renderGuide(); }, () => {});
  function renderNoSubs() {
    const card = $('noSubsCard');
    const vids = allVideos().filter((v) => v.visible);
    const host = tab.url ? new URL(tab.url).hostname.replace(/^www\./, '') : '';
    let show = false;
    // Called early, the state further down may not exist yet: then not now, the next render decides.
    try { show = !!(noSubsHidden && frames && vids.length && host && ($('siteRow').hidden || $('siteOn').checked) && !transcribing && !loadedFrame()
      && (audioNudged || (!/(^|\.)(youtube\.com|youtu\.be)$/.test(host) && !noSubsHidden.includes(host)
        && vids.some((v) => v.played >= NO_SUBS_AFTER) && !capturedItems.length && !vids.some((v) => v.tracks && v.tracks.length)))); } catch (e) { show = false; }
    card.classList.toggle('cc-only', !SubSettings.audioOffered(lang)); // just the CC tip
    // A live stream has no end to wait for: a line says so where the button would be.
    let stream = false;
    try { stream = !transcribing && !!(targetVideo() || {}).stream; } catch (e) { /* called early, see above */ }
    for (const box of [card, $('transcribeBox')]) box.classList.toggle('stream', stream);
    card.classList.toggle('asked', audioNudged && SubSettings.audioOffered(lang)); // sent here by the card over the video: without the CC tip
    if (show && !$('noSubsCc').childNodes.length) {
      // "Turn on subtitles with [CC] in the player…": the key is drawn where {cc} stands.
      const [before, after = ''] = t('Turn on subtitles with {cc} in the player. Some sites send them only then.').split('{cc}');
      const key = document.createElement('span');
      key.className = 'cc-key';
      key.textContent = 'CC';
      $('noSubsCc').replaceChildren(before, key, after);
    }
    card.hidden = !show;
    return show;
  }
  $('noSubsClose').addEventListener('click', () => {
    const host = new URL(tab.url).hostname.replace(/^www\./, '');
    noSubsHidden = [host, ...(noSubsHidden || []).filter((h) => h !== host)].slice(0, 100);
    chrome.storage.local.set({ noSubsHidden }).catch(() => {});
    audioNudged = false;
    renderNoSubsSites();
    $('noSubsCard').hidden = true;
  });
  // "How it works": the parts that depend on this computer, filled when it opens.
  $('noSubsHow').addEventListener('toggle', async () => {
    if (!$('noSubsHow').open) return;
    $('noSubsLocal').hidden = prefs.translator !== 'local';
    const model = SubSettings.AUDIO_MODELS[prefs.audioModel] || SubSettings.AUDIO_MODELS[SubSettings.TRANSLATION.audioModel];
    const res = await chrome.runtime.sendMessage({ type: 'speech-model' }).catch(() => null);
    const have = !!(res && res.ok && res.bytes);
    $('noSubsDlHead').textContent = have ? t('No download needed.') : t('A download the first time.');
    $('noSubsDl').textContent = have ? t('The speech model is already on this computer.') : t('The speech model takes about {size}, once.', { size: model.size.replace(' ', '\u00a0') }); // "1.6 GB" never split over two lines
  });
  // The same start as the button under "Your own subtitles" (still this click, so Chrome allows it).
  $('noSubsStart').addEventListener('click', () => $('transcribeBtn').click());

  // One card, however many languages the site has: a picker, and the buttons of
  // the one picked. It starts with the most useful one: your language, else
  // English, else the newest. It stays on the one you pick.
  let foundPick = ''; // key of the one you picked
  const foundBodies = new Map(); // key -> { el, update }: kept, so a download goes on while others arrive or are picked
  function renderCaptured() {
    renderGuide();
    const found = foundEntries();
    // Nothing found: the section stays hidden. "Translate automatically" already says
    // to turn on the site's subtitles, so an empty box would only repeat it.
    $('foundSection').hidden = !found.length;
    for (const key of foundBodies.keys()) if (!found.some((e) => e.key === key)) foundBodies.delete(key);
    if (!found.length) return $('captured').replaceChildren();
    const picked = found.find((e) => e.key === foundPick) || found[0];
    let card = $('captured').firstElementChild;
    if (!card) {
      card = document.createElement('div');
      card.className = 'item';
      const select = document.createElement('select');
      select.setAttribute('aria-label', t('Language'));
      select.addEventListener('change', () => { foundPick = select.value; renderCaptured(); });
      const only = document.createElement('div');
      only.className = 'item-title';
      card.append(select, only, document.createElement('div'));
      $('captured').append(card);
    }
    // Touched only when something changed: the list may be open.
    const [select, only, body] = card.children;
    const names = JSON.stringify(found.map((e) => [e.key, e.label]));
    if (select.dataset.names !== names) {
      select.dataset.names = names;
      select.replaceChildren(...found.map((e) => new Option(e.label, e.key)));
    }
    select.value = picked.key;
    select.hidden = found.length < 2;
    only.hidden = found.length > 1;
    only.textContent = picked.label;
    if (!foundBodies.has(picked.key)) foundBodies.set(picked.key, foundBody());
    const shown = foundBodies.get(picked.key);
    shown.update(picked);
    if (body !== shown.el) body.replaceWith(shown.el);
  }

  // Everything found, the most useful first, then by name:
  // [{ key, lang, label, meta, tip, getFile }]
  function foundEntries() {
    const list = [];
    for (const item of capturedItems) {
      const d = details.get(item.id);
      const file = item.name || decodeURIComponent(item.url.split(/[?#]/)[0].split('/').pop() || item.url);
      const stream = item.kind === 'hls' || item.kind === 'dash';
      const start = d && d.preview ? ' · "' + d.preview + '"' : '';
      let meta;
      if (d && d.error) meta = d.error;
      else if (stream) meta = t('Streaming subtitles') + (d && d.count ? ' · ' + t('{n} lines', { n: d.count }) : d && d.pieces ? ' · ' + t('{n} pieces', { n: d.pieces }) : '') + start;
      else meta = file + ' · ' + (d ? t('{n} lines', { n: d.count }) + start : t('Checking…'));
      list.push({ key: item.id, lang: d && d.lang || item.lang, file, loadedAs: item.file, meta, tip: item.url, less: item.forced ? 3 : item.asr || !!item.cc !== !!settings.forDeaf ? 1 : 0,
        getFile: (onProgress) => fetchNetworkItem(item, onProgress) });
    }
    const streamed = [...list];
    for (const v of allVideos()) {
      for (const tr of v.tracks) {
        // The player's own copy of a file listed above, often only the part it has read so far.
        if (tr.language && streamed.some((e) => e.lang && SubLib.langMatch(e.lang, tr.language))) continue;
        const loadedAs = (tr.label || tr.language || 'track') + '.vtt';
        list.push({ key: [v.frameId, v.index, tr.index].join(':'), lang: tr.language, loadedAs, file: tr.label || t('Player track {n}', { n: tr.index + 1 }), less: 0,
          meta: t('{n} lines', { n: tr.count }) + (tr.preview ? ' · "' + tr.preview + '"' : '') + ' · ' + t('from the player'),
          getFile: async () => {
            const res = await chrome.tabs.sendMessage(tab.id, { type: 'track-vtt', videoIndex: v.index, trackIndex: tr.index }, { frameId: v.frameId }).catch(() => null);
            if (!res || !res.text) return { ok: false, error: t('The track has no lines yet.') };
            return { ok: true, name: loadedAs, b64: SubLib.bytesToBase64(new TextEncoder().encode(res.text)) };
          } });
      }
    }
    const count = (label) => list.filter((e) => e.label === label).length;
    for (const e of list) e.label = e.lang ? (SubSettings.flag(e.lang) + ' ' + SubSettings.languageName(e.lang)).trim() : e.file;
    // Two in one language: the file's name tells them apart, else a number.
    for (const e of list.filter((x) => count(x.label) > 1)) e.twin = true;
    for (const e of list) if (e.twin && e.lang) e.label += ' · ' + e.file;
    const seen = {};
    for (const e of list) { const n = seen[e.label] = (seen[e.label] || 0) + 1; if (n > 1) e.label += ' (' + n + ')'; }
    const rank = (e) => (SubLib.langMatch(e.lang, lang) ? 8 : SubLib.langMatch(e.lang, 'en') ? 4 : 0) - e.less;
    const name = (e) => (e.lang ? SubSettings.languageName(e.lang) : '');
    return list.sort((x, y) => rank(y) - rank(x) || name(x).localeCompare(name(y), SubI18n.lang));
  }

  // onProgress(percent): a stream's subtitles can come in hundreds of pieces.
  const itemProgress = new Map(); // item id -> its button's onProgress
  function fetchNetworkItem(item, onProgress) {
    itemProgress.set(item.id, onProgress);
    return chrome.runtime.sendMessage({ type: 'fetch-item', tabId: tab.id, id: item.id })
      .catch((e) => ({ ok: false, error: e.message }));
  }

  // Under the picker: line count + preview, and what to do with that file.
  function foundBody() {
    let entry = null;
    const c = document.createElement('div');
    const m = document.createElement('div');
    m.className = 'item-meta';
    const row = document.createElement('div');
    row.className = 'row';
    const err = document.createElement('div');
    err.className = 'error';

    // Runs `fn` with the file; meanwhile the button shows how much of it is here.
    const run = async (b, fn) => {
      const shows = b.firstElementChild;
      const face = (text) => { if (shows) b.replaceChildren(text); else b.textContent = text; };
      err.textContent = '';
      b.disabled = true;
      face('…');
      try {
        const file = await entry.getFile((pct) => { if (b.disabled) face(new Intl.NumberFormat(SubI18n.lang, { style: 'percent' }).format(pct / 100)); });
        if (!file || !file.ok) throw new Error(file ? file.error : t('Failed.'));
        await fn(file);
      } catch (e) {
        err.textContent = e.message;
      }
      b.disabled = b === main && onVideo;
      face(shows || b.dataset.label); // the language may have changed meanwhile (update)
    };
    const overlay = async (file) => {
      const res = await loadIntoPage(file.name, file.b64, file.asr);
      if (!res.ok) throw new Error(res.error);
    };
    const translated = async (file) => {
      await overlay(file);
      const lf = loadedFrame();
      const tr = lf ? await translateLoaded(lf.frameId) : { ok: false, error: t('The subtitles didn’t reach the video.') };
      if (!tr || !tr.ok) throw new Error(tr ? tr.error : t('Translation failed.'));
    };

    let own = false; // already in your language: nothing to translate, they go on the video as they are
    let onVideo = false; // exactly what the main button would do is on the video now
    const main = document.createElement('button');
    main.className = 'primary';
    main.addEventListener('click', () => run(main, own ? overlay : translated));
    const use = iconButton(t('Use as overlay'), 'M2 3h12v10H2zM4.5 10.2h7');
    use.addEventListener('click', () => run(use, overlay));
    const save = iconButton(t('Download'), 'M8 2v8M4.8 7 8 10.2 11.2 7M3 13.5h10');
    const queue = iconButton(t('Add to queue'), 'M2.5 4h11M2.5 8h7M2.5 12h5M12 9.5v5M9.5 12h5');
    queue.addEventListener('click', () => run(queue, async (file) => { await addToQueue(file); c.append(queueNote()); }));

    const formats = formatMenu(save, (format) => run(save, async (file) => { await download(file, format); c.append(translateNote()); }));

    row.append(main, use, save, queue, formats);
    c.append(m, row, err);
    const update = (e) => {
      entry = e;
      m.textContent = e.meta;
      m.title = e.meta + (e.tip ? '\n' + e.tip : '');
      own = !!SubLib.langMatch(e.lang, lang);
      use.hidden = own;
      // As they are, named by their language: "Show English", like on the card over the video.
      const show = e.lang ? t('Show {lang}', { lang: SubSettings.languageName(e.lang) }) : t('Use as overlay');
      use.setAttribute('aria-label', show);
      const lf = loadedFrame();
      const l = lf && lf.report.loaded;
      const was = onVideo;
      onVideo = !!l && l.name === e.loadedAs && (l.translatedTo === lang || (!l.translatedTo && (own || l.already === lang)));
      main.dataset.label = onVideo ? t('Showing {lang}', { lang: SubSettings.languageName(lang) })
        : own ? show : t('Translate to {lang}', { lang: SubSettings.languageName(lang) });
      // Then it's a quiet line with a check, not a button to press.
      main.className = onVideo ? 'on-video' : 'primary';
      if (!main.disabled || was) { main.disabled = onVideo; main.textContent = main.dataset.label; }
    };
    return { el: c, update };
  }

  // A button with only a picture: its name shows after half a second under the
  // mouse (at once when another one was just up, or for the keyboard).
  const TIP_WAIT_MS = 500;
  let tipEl = null, tipTimer = 0, tipGone = 0;
  // Download .srt or .vtt, opened by `save` (a button with a picture).
  function formatMenu(save, pick) {
    const formats = document.createElement('div');
    formats.className = 'format-menu';
    formats.popover = 'auto';
    for (const format of ['srt', 'vtt']) {
      const b = document.createElement('button');
      b.textContent = t('Download .' + format);
      b.autofocus = format === 'srt';
      b.addEventListener('click', () => { formats.hidePopover(); pick(format); });
      formats.append(b);
    }
    formats.addEventListener('toggle', (e) => save.setAttribute('aria-expanded', String(e.newState === 'open')));
    save.setAttribute('aria-expanded', 'false');
    save.popoverTargetElement = formats;
    save.addEventListener('click', () => requestAnimationFrame(() => { if (formats.matches(':popover-open')) placeBy(formats, save); }));
    return formats;
  }
  function iconButton(name, path) {
    const b = document.createElement('button');
    b.className = 'icon';
    b.setAttribute('aria-label', name);
    b.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="' + path + '" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return withTip(b);
  }
  // Its name (aria-label) next to it when pointed at.
  function withTip(b) {
    const show = () => {
      if (!b.isConnected || b.getAttribute('aria-expanded') === 'true') return;
      if (!tipEl) {
        tipEl = document.createElement('div');
        tipEl.className = 'tip';
        tipEl.popover = 'manual';
        tipEl.setAttribute('aria-hidden', 'true'); // the button says its name itself
        document.body.append(tipEl);
      }
      tipEl.textContent = b.getAttribute('aria-label');
      if (!tipEl.matches(':popover-open')) tipEl.showPopover();
      placeBy(tipEl, b);
    };
    b.addEventListener('pointerenter', () => { clearTimeout(tipTimer); tipTimer = setTimeout(show, Date.now() - tipGone < 300 ? 0 : TIP_WAIT_MS); });
    b.addEventListener('focus', () => { if (b.matches(':focus-visible')) show(); });
    for (const ev of ['pointerleave', 'pointerdown', 'click', 'blur']) b.addEventListener(ev, hideTip);
    return b;
  }
  function hideTip() {
    clearTimeout(tipTimer);
    if (!tipEl || !tipEl.matches(':popover-open')) return;
    tipEl.hidePopover();
    tipGone = Date.now();
  }
  window.addEventListener('scroll', hideTip, { capture: true, passive: true });
  // Centred under the button, above it when there is no room, never past the window's edge.
  function placeBy(box, b) {
    const r = b.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight, wide = document.documentElement.clientWidth;
    box.style.left = Math.max(8, Math.min(wide - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    box.style.top = (r.bottom + 6 + h > window.innerHeight - 4 ? r.top - 6 - h : r.bottom + 6) + 'px';
  }

  // The translation queue translates the file in its own tab while you watch
  // something else, and remembers this page: its Play button brings you back
  // here with the translation on the video. The queue tab opens behind this
  // one if it isn't open yet (it only runs while open).
  async function addToQueue(file) {
    const lines = SubLib.parse(SubLib.decode(SubLib.base64ToBytes(file.b64), 'auto').text)
      .map((c) => ({ start: c.start, end: c.end, text: c.text }));
    if (!lines.length) throw new Error(t('No subtitle lines found.'));
    // The background names the file and opens the queue (as for the card over the video).
    const res = await chrome.runtime.sendMessage({ type: 'add-to-queue', tabId: tab.id, lines, lang, title: episodeTitle(), fileName: file.name });
    if (!res || !res.ok) throw new Error(res ? res.error : t('Failed.'));
  }
  function queueView() { return chrome.extension.getViews({ type: 'tab' }).find((v) => v.location.pathname === '/batch.html'); }
  function openQueueTab() {
    const view = queueView();
    if (!view) return chrome.tabs.create({ url: chrome.runtime.getURL('batch.html') });
    view.chrome.tabs.getCurrent((there) => {
      if (!there) return;
      chrome.tabs.update(there.id, { active: true });
      chrome.windows.update(there.windowId, { focused: true });
    });
  }

  // After "Add to queue": "Added to the translation queue. Open the queue ↗"
  function queueNote() {
    document.querySelectorAll('.translate').forEach((n) => n.remove());
    const p = document.createElement('div');
    p.className = 'translate';
    const done = document.createElement('div');
    done.className = 'saved';
    done.textContent = t('Added to the translation queue');
    const a = document.createElement('a');
    a.href = '#';
    a.textContent = t('Open the queue') + ' ↗';
    a.addEventListener('click', (e) => {
      e.preventDefault();
      openQueueTab();
    });
    p.append(done, a);
    return p;
  }

  // After a download: "Saved to Downloads. Translate it ↗"
  function translateNote() {
    document.querySelectorAll('.translate').forEach((n) => n.remove());
    const p = document.createElement('div');
    p.className = 'translate';
    const done = document.createElement('div');
    done.className = 'saved';
    done.textContent = t('Saved to Downloads');
    const a = document.createElement('a');
    a.href = '#';
    a.textContent = t('Translate it on translate-subtitles.com') + '\u00a0↗';
    a.addEventListener('click', (e) => { e.preventDefault(); chrome.runtime.sendMessage({ type: 'open-translator' }); });
    p.append(done, a);
    return p;
  }

  async function download(file, format) {
    const { text } = SubLib.decode(SubLib.base64ToBytes(file.b64), 'auto');
    const cues = SubLib.parse(text);
    if (!cues.length) throw new Error(t('No subtitle lines found.'));
    const out = format === 'srt' ? SubLib.toSRT(cues) : SubLib.toVTT(cues);
    const base = file.name.replace(SubLib.SUB_FILE, '');
    SubLib.saveText(out, base + '.' + format);
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'item-progress') itemProgress.get(msg.id)?.(msg.pct);
    if (msg.type === 'captured-changed' && msg.tabId === tab.id) refreshCaptured();
  });

  // ---------- settings ----------

  const controls = [...document.querySelectorAll('[data-key]')];

  function showSettings() {
    for (const c of controls) {
      const v = settings[c.dataset.key];
      if (c.type === 'checkbox') c.checked = !!v;
      else c.value = v;
    }
    for (const r of document.querySelectorAll('input[type=range]')) paintRange(r);
    for (const o of document.querySelectorAll('output[data-for]')) {
      o.textContent = settings[o.dataset.for] + (o.dataset.unit || ' px');
    }
    $('offset').value = settings.offset;
    $('offsetReset').disabled = !settings.offset;
    $('distanceSetting').hidden = settings.place === 'middle';
    $('distanceLabel').textContent = t(settings.place === 'top' ? 'Distance from top' : 'Distance from bottom');
    $('secondLangSetting').hidden = $('dualLookSetting').hidden = $('dualGroup').hidden = !settings.dual;
    showDual();
    // Inside "Their look" the row needn't say whose distance it is.
    $('dualLabel').textContent = t(settings.place === 'top' ? 'Distance from bottom' : 'Distance from top');
    showStyleSummary();
    renderPreview();
    renderPresets();
    showColors();
    if (googleFonts.length) renderFonts();
    SubRender.ensureFont(document, settings.font).then(renderPreview, () => {});
  }

  // The folded rows of the Style tab say what is inside: the font's name, and each effect's tile its main values.
  function showStyleSummary() {
    const f = settings.font;
    const builtIn = { sans: 'System sans', serif: 'Serif', mono: 'Monospace' };
    const fontName = (v) => SubRender.isGoogle(v) ? SubRender.googleName(v) : t(builtIn[v] || 'System sans');
    $('fontNow').textContent = fontName(f);
    $('dualFontNow').textContent = settings.dualFont ? fontName(settings.dualFont) : t('Same as main');
    // Their look: the colour row says when it follows the main one; the fold says whether anything in it differs.
    $('dualColorNow').textContent = settings.dualColor ? '' : t('Same as main');
    const own = ['dualWeight', 'dualOutline', 'dualShadow', 'dualBox'].filter((k) => settings[k]).length;
    $('dualMoreNow').textContent = own ? t('Changed: {n}', { n: own }) : t('Same as main');
    const sums = {
      outline: `${settings.outlineOpacity}% · ${settings.outlineWidth} px`,
      shadow: `${settings.shadowOpacity}% · ${settings.shadowBlur} px`,
      box: `${settings.boxOpacity}% · ${settings.boxPaddingX} × ${settings.boxPaddingY} px`,
    };
    for (const [k, text] of Object.entries(sums)) $('fxSum-' + k).textContent = settings[k] ? text : t('Off');
  }

  // The filled part of a slider's track: up to the thumb, or between 0 and
  // the thumb on a slider that goes below 0 (the shadow's X and Y).
  function paintRange(r) {
    const min = Number(r.min) || 0, max = Number(r.max) || 100;
    const at = (v) => ((v - min) / (max - min)) * 100 + '%';
    const zero = Math.max(min, 0), v = Number(r.value);
    r.style.setProperty('--from', at(Math.min(zero, v)));
    r.style.setProperty('--fill', at(Math.max(zero, v)));
  }

  // Save at most once per frame while a slider is being dragged.
  let pending = {}, queued = false;
  function queueSave(patch) {
    Object.assign(pending, patch);
    Object.assign(settings, patch);
    showSettings();
    if (queued) return;
    queued = true;
    requestAnimationFrame(async () => {
      queued = false;
      const p = pending;
      pending = {};
      settings = await SubSettings.save(p);
      showSettings();
    });
  }

  for (const c of controls) {
    c.addEventListener('input', () => {
      const key = c.dataset.key;
      let value = c.type === 'checkbox' ? c.checked : c.value;
      if (c.type === 'range' || c.type === 'number' || key === 'weight') value = Number(value);
      if (c.type === 'number' && c.value === '') return;
      // Sound labels are what captions for the deaf are for: turning this on shows them,
      // and keeps short lines up longer (both can be turned off again on their own).
      if (key === 'forDeaf' && value) queueSave({ forDeaf: true, hideSounds: false, holdLines: true });
      else queueSave({ [key]: c.type === 'number' || c.type === 'range' ? SubSettings.clamp(key, value) : value });
    });
  }

  // ---------- second subtitles ----------

  // One switch for whether they show and how: stacked by the main ones (for
  // learning) or at the other edge (watching together). Each layout keeps its
  // own fine-tuning, so switching back and forth loses nothing.
  function showDual() {
    const DUAL_HINTS = {
      off: 'A second set of subtitles, in any language or the original.',
      stacked: 'Both together, one above the other. Good for learning a language.',
      apart: 'One at the top, one at the bottom of the video. Handy when two people watch together.',
    };
    const mode = settings.dual ? (settings.dualLayout === 'stacked' ? 'stacked' : 'apart') : 'off';
    for (const b of $('dualMode').querySelectorAll('button')) {
      const on = b.dataset.mode === mode;
      // aria-checked for screen readers, aria-selected for the shared segmented style.
      b.setAttribute('aria-checked', String(on));
      b.setAttribute('aria-selected', String(on));
    }
    $('dualHint').textContent = t(DUAL_HINTS[mode]);
    for (const b of $('dualAbove').querySelectorAll('button')) {
      const on = (b.dataset.above === '1') === !!settings.dualAbove;
      b.setAttribute('aria-checked', String(on));
      b.setAttribute('aria-selected', String(on));
    }
    const stacked = mode === 'stacked';
    $('dualSetting').hidden = stacked;
    showDualView(mode);
    for (const row of document.querySelectorAll('[data-stacked]')) row.hidden = !stacked;
  }
  // The picture under the switch shows where each language is; a click swaps them.
  function showDualView(mode) {
    $('dualView').hidden = $('dualSwapHint').hidden = mode === 'off';
    if (mode === 'off') return;
    loadDualPic();
    const name = (code) => (code === 'orig' ? t('Original') : (SubSettings.flag(code) + ' ' + cap(SubSettings.languageName(code))).trim());
    $('dualLineMain').textContent = name(lang);
    $('dualLineSecond').textContent = name($('secondLang').value);
    $('dualLineMain').style.color = settings.color;
    $('dualLineSecond').style.color = settings.dualColor || settings.color;
    const put = (id, at, shift) => { $(id).style.setProperty('--at', at); $(id).style.setProperty('--shift', shift); };
    if (mode === 'stacked') {
      // The two as one block, at the edge the main ones are set to.
      const [upper, lower] = settings.dualAbove ? ['dualLineSecond', 'dualLineMain'] : ['dualLineMain', 'dualLineSecond'];
      const [at, up, low] = { top: ['8%', '0px', '21px'], middle: ['50%', '-21px', '0px'] }[settings.place] || ['88%', '-41px', '-20px'];
      put(upper, at, up);
      put(lower, at, low);
    } else {
      const spot = { top: ['8%', '0px'], middle: ['50%', '-10px'], bottom: ['88%', '-20px'] };
      put('dualLineMain', ...spot[settings.place]);
      put('dualLineSecond', ...spot[settings.place === 'top' ? 'bottom' : 'top']);
    }
  }
  $('dualView').addEventListener('click', () => {
    if (settings.dualLayout === 'stacked') return queueSave({ dualAbove: !settings.dualAbove });
    if (settings.place === 'middle') return queueSave({ place: 'top' });
    // Each takes the other's edge and its distance from it.
    queueSave({ place: settings.place === 'top' ? 'bottom' : 'top', bottom: settings.dualDistance, dualDistance: settings.bottom });
  });
  // What the video shows right now, if the site lets us read it; else the still stays.
  async function loadDualPic() {
    const v = !dualPicAsked && tab && targetVideo();
    if (!v) return;
    dualPicAsked = true;
    const pic = await chrome.tabs.sendMessage(tab.id, { type: 'video-picture', index: v.index }, { frameId: v.frameId }).catch(() => null);
    if (!pic || !/^data:image\/jpeg;base64,/.test(pic.src || '')) return;
    $('dualPic').src = pic.src;
    $('dualCredit').hidden = true;
  }

  for (const b of $('dualMode').querySelectorAll('button')) {
    b.addEventListener('click', () => queueSave(b.dataset.mode === 'off' ? { dual: false } : { dual: true, dualLayout: b.dataset.mode }));
  }
  // "Their look" is in two places: under the switch (Subtitles) and with the rest of the look (Style).
  // There is one set of controls; it moves into whichever fold is opened, and into the one on
  // the tab you switch to if that one is open. Only one tab shows at a time.
  const dualBody = $('dualDetails').querySelector('.dual-body');
  const dualFolds = [$('dualDetails'), $('dualDetailsStyle')];
  const holdDualBody = (fold) => { if (fold.open && dualBody.parentNode !== fold) fold.append(dualBody); };
  for (const fold of dualFolds) fold.addEventListener('toggle', () => holdDualBody(fold));
  for (const b of tabs) b.addEventListener('click', () => dualFolds.forEach((f) => f.closest('.panel').classList.contains('active') && holdDualBody(f)));
  for (const b of $('dualAbove').querySelectorAll('button')) {
    b.addEventListener('click', () => queueSave({ dualAbove: b.dataset.above === '1' }));
  }

  for (const b of document.querySelectorAll('[data-offset]')) {
    b.addEventListener('click', () => queueSave({ offset: SubSettings.clamp('offset', settings.offset + Number(b.dataset.offset)) }));
  }
  $('offset').addEventListener('change', () => queueSave({ offset: SubSettings.clamp('offset', $('offset').value) }));
  $('offsetReset').addEventListener('click', () => queueSave({ offset: 0 }));

  $('resetAll').addEventListener('click', async () => {
    settings = await SubSettings.reset();
    showSettings();
  });

  // ---------- colours ----------

  // The colour buttons share one popover: fixed swatches, the colours
  // picked last, and the system picker or a typed code for anything else.
  const colorButtons = [...document.querySelectorAll('[data-color]')];
  const colorPop = $('colorPop');
  let colorKey = null; // the setting the open popover changes
  let recentColors = await SubSettings.loadRecentColors();

  // "#ffe600", "FFE600" or "#fe0" -> "#ffe600"; anything else -> ''.
  function hexColor(text) {
    let h = String(text).trim().replace(/^#/, '').toLowerCase();
    if (/^[0-9a-f]{3}$/.test(h)) h = h.replace(/./g, '$&$&');
    return /^[0-9a-f]{6}$/.test(h) ? '#' + h : '';
  }

  function swatch(hex, name) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.dataset.value = hex;
    b.style.setProperty('--c', hex);
    b.title = name;
    b.setAttribute('aria-label', name);
    b.addEventListener('click', () => setColor(hex));
    return b;
  }
  $('colorPresets').append(...SubSettings.COLORS.map(([hex, name]) => swatch(hex, t(name))));

  function renderRecent() {
    $('colorRecent').replaceChildren(...recentColors.map((hex) => swatch(hex, hex.toUpperCase())));
    $('colorRecent').hidden = $('colorRecentLabel').hidden = !recentColors.length;
  }

  // The buttons show their colour; the open popover marks the current one.
  // The second subtitles' colour may be '' (the same as the main one): it shows the main one then.
  const shownColor = (key) => settings[key] || settings.color;
  function showColors() {
    for (const b of colorButtons) b.style.setProperty('--c', shownColor(b.dataset.color));
    $('colorSame').style.setProperty('--c', settings.color);
    if (!colorKey) return;
    const same = colorKey === 'dualColor' && !settings.dualColor;
    const now = String(shownColor(colorKey)).toLowerCase();
    $('colorSame').setAttribute('aria-pressed', String(same));
    for (const s of colorPop.querySelectorAll('.swatch')) s.setAttribute('aria-pressed', String(!same && s.dataset.value === now));
    $('colorAny').value = now;
    if (document.activeElement !== $('colorHex')) $('colorHex').value = now.toUpperCase();
  }
  $('colorSame').addEventListener('click', () => queueSave({ dualColor: '' }));

  function aimColors(button) {
    colorKey = button.dataset.color;
    for (const b of colorButtons) b.classList.toggle('anchor', b === button);
    colorPop.setAttribute('aria-label', button.getAttribute('aria-label'));
    $('colorSame').hidden = colorKey !== 'dualColor';
    renderRecent();
    showColors();
  }

  for (const b of colorButtons) {
    // The button opens and closes the popover itself (popovertarget). Another
    // colour's button while it is open switches to that colour instead.
    b.addEventListener('click', (e) => {
      if (!colorPop.matches(':popover-open')) aimColors(b);
      else if (colorKey !== b.dataset.color) { e.preventDefault(); aimColors(b); }
    });
  }
  function setColor(hex) {
    if (colorKey) queueSave({ [colorKey]: hex });
  }

  async function rememberColor(hex) {
    recentColors = await SubSettings.addRecentColor(hex);
    renderRecent();
    showColors();
  }

  // The system picker changes the colour live. Its colour is remembered when
  // it closes, or when the popover does (the picker may still be open then).
  let picked = '';
  $('colorAny').addEventListener('input', () => { picked = $('colorAny').value; setColor(picked); });
  $('colorAny').addEventListener('change', () => { if (picked) rememberColor(picked); picked = ''; });
  colorPop.addEventListener('toggle', (e) => {
    if (e.newState !== 'closed') return;
    if (picked) rememberColor(picked);
    picked = '';
    colorKey = null;
  });

  // A typed code applies once it has all six digits; a short one like #FE0 on Enter.
  $('colorHex').addEventListener('input', () => {
    if (/^#?[0-9a-f]{6}$/i.test($('colorHex').value.trim())) setColor(hexColor($('colorHex').value));
  });
  $('colorHex').addEventListener('change', () => {
    const hex = hexColor($('colorHex').value);
    if (hex) { setColor(hex); rememberColor(hex); }
    if (colorKey) $('colorHex').value = String(shownColor(colorKey)).toUpperCase();
  });

  // ---------- presets ----------

  let userPresets = await SubSettings.loadPresets();
  // The preset picked last ("b:clean" built in, "u:<name>" your own). Several
  // presets can have the same values; only this one is marked, while it still matches.
  let { activePreset } = await chrome.storage.local.get('activePreset');
  function pickPreset(id) {
    activePreset = id;
    chrome.storage.local.set({ activePreset: id });
  }
  const builtIn = [...document.querySelectorAll('[data-preset]')];
  for (const b of builtIn) {
    b.addEventListener('click', () => { pickPreset('b:' + b.dataset.preset); queueSave(SubSettings.PRESETS[b.dataset.preset]); });
  }

  const matches = (values) => Object.keys(values).every((k) => settings[k] === values[k]);

  // One preset at most: the one picked last if it still matches, else the
  // newest of your own that matches (it covers more than a built-in), else a built-in.
  function markedPreset() {
    const all = [...builtIn.map((b) => ['b:' + b.dataset.preset, SubSettings.PRESETS[b.dataset.preset]]),
      ...userPresets.map((p) => ['u:' + p.name, p.values])];
    const hits = all.filter(([, values]) => matches(values)).map(([id]) => id);
    if (hits.includes(activePreset)) return activePreset;
    return hits.filter((id) => id.startsWith('u:')).pop() || hits[0] || '';
  }

  function renderPresets() {
    const box = $('presets');
    box.querySelectorAll('.user').forEach((n) => n.remove());
    const marked = markedPreset();
    for (const b of builtIn) b.classList.toggle('on', marked === 'b:' + b.dataset.preset);
    for (const p of userPresets) {
      const b = document.createElement('button');
      b.className = 'user' + (marked === 'u:' + p.name ? ' on' : '');
      const name = document.createElement('span');
      name.textContent = p.name;
      const del = document.createElement('i');
      del.textContent = '×';
      del.title = t('Delete preset "{name}"', { name: p.name });
      del.addEventListener('click', async (e) => {
        e.stopPropagation();
        userPresets = await SubSettings.deletePreset(p.name);
        renderPresets();
      });
      b.append(name, del);
      b.addEventListener('click', () => { pickPreset('u:' + p.name); queueSave(Object.assign({}, p.values)); });
      box.append(b);
    }
    showUpdate(marked);
  }

  // Picked one of your own presets and then changed something: offer to
  // write the change back into it, so you don't need a new preset.
  function editedPreset(marked) {
    if (!activePreset || !activePreset.startsWith('u:') || marked === activePreset) return null;
    return userPresets.find((p) => 'u:' + p.name === activePreset) || null;
  }
  function showUpdate(marked) {
    const p = editedPreset(marked);
    const btn = $('presetUpdate');
    btn.hidden = !p || !$('saveForm').hidden;
    if (p) btn.textContent = t('Update "{name}"', { name: p.name });
    // With Update on offer, a new preset is the second choice.
    $('presetNew').classList.toggle('ghost', !btn.hidden);
  }
  $('presetUpdate').addEventListener('click', async () => {
    const p = editedPreset(markedPreset());
    if (!p) return;
    userPresets = await SubSettings.savePreset(p.name, settings);
    renderPresets();
  });

  function toggleSaveForm(open) {
    $('saveForm').hidden = !open;
    $('presetNew').hidden = open;
    showUpdate(markedPreset());
    if (open) {
      $('presetName').value = t('My preset {n}', { n: userPresets.length + 1 });
      $('presetName').select();
    }
  }
  async function savePreset() {
    const name = $('presetName').value.trim();
    if (!name) return $('presetName').focus();
    userPresets = await SubSettings.savePreset(name, settings);
    pickPreset('u:' + name);
    toggleSaveForm(false);
    renderPresets();
    $('presets').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  $('presetNew').addEventListener('click', () => toggleSaveForm(true));
  $('presetCancel').addEventListener('click', () => toggleSaveForm(false));
  $('presetSave').addEventListener('click', savePreset);
  $('presetName').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') savePreset();
    if (e.key === 'Escape') { e.preventDefault(); toggleSaveForm(false); }
  });

  // ---------- font picker ----------

  const SYSTEM_FONTS = [['sans', t('System sans')], ['serif', t('Serif')], ['mono', t('Monospace')]];
  const CATEGORY = { s: t('Sans'), r: t('Serif'), d: t('Display'), h: t('Handwriting'), m: t('Mono') };
  let fontKey = 'font';
  let googleFonts = [];
  fetch('lib/google-fonts.json').then((r) => r.json()).then((list) => { googleFonts = list; renderFonts(); });
  const fontFilter = { cat: '', cs: true, lang: true };
  // The second letter chip follows the language you translate into.
  const langNeed = () => SubSettings.language(lang)[2];
  const hasAlphabet = (f, need) => !need || (f[5] || '').includes(need);
  function renderLangChip() {
    const [, , need, sample] = SubSettings.language(lang);
    const name = SubSettings.languageName(lang);
    // Plain latin (Italian, German...) fits every font; Czech has its own chip already.
    $('needLang').hidden = !need || lang === 'cs';
    $('needLang').textContent = sample;
    $('needLang').title = t('Only fonts that have {lang} letters (your translation language)', { lang: name });
    $('needLang').classList.toggle('on', fontFilter.lang);
  }

  // The one font picker serves the main subtitles' font and, moved into its own
  // row, the second subtitles' font: fontKey (above) is the setting it changes.
  function pickerFor(key) {
    fontKey = key;
    const fold = key === 'dualFont' ? $('dualFontFold') : $('fontFold');
    if ($('fontPicker').parentElement !== fold) fold.append($('fontPicker'));
    $('fontStatus').hidden = true;
    renderFonts();
  }
  for (const [id, key, other] of [['fontFold', 'font', 'dualFontFold'], ['dualFontFold', 'dualFont', 'fontFold']]) {
    $(id).addEventListener('toggle', () => {
      if (!$(id).open) return;
      $(other).open = false;
      pickerFor(key);
    });
  }

  function renderFonts() {
    const q = $('fontSearch').value.trim().toLowerCase();
    const rows = [];
    const row = (value, label, tags) => {
      const b = document.createElement('button');
      b.className = 'font-row' + (settings[fontKey] === value ? ' on' : '');
      b.setAttribute('role', 'option');
      const n = document.createElement('span');
      n.className = 'name';
      n.textContent = label;
      b.append(n);
      for (const t of tags) {
        const s = document.createElement('span');
        s.className = 'tag';
        s.textContent = t;
        b.append(s);
      }
      b.addEventListener('click', () => pickFont(value));
      rows.push(b);
    };
    if (!q && !fontFilter.cat && fontKey === 'dualFont') row('', t('Same as main'), []);
    if (!q && !fontFilter.cat) for (const [v, l] of SYSTEM_FONTS) row(v, l, [t('built in')]);
    const hits = googleFonts.filter((f) => (!q || f[0].toLowerCase().includes(q))
      && (!fontFilter.cat || f[1] === fontFilter.cat) && (!fontFilter.cs || f[3])
      && ($('needLang').hidden || !fontFilter.lang || hasAlphabet(f, langNeed())));
    // The current font stays visible at the top even when the filters hide it.
    const current = SubRender.isGoogle(settings[fontKey]) && googleFonts.find((f) => f[0] === SubRender.googleName(settings[fontKey]));
    const shown = hits.slice(0, 60);
    if (current && !shown.includes(current) && !q) shown.unshift(current);
    const code = lang.split('-')[0].toUpperCase();
    for (const f of shown) {
      row('g:' + f[0], f[0], [CATEGORY[f[1]]].concat(f[3] ? ['CZ'] : [], langNeed() && lang !== 'cs' && hasAlphabet(f, langNeed()) ? [code] : []));
    }
    if (hits.length > shown.length) {
      const more = document.createElement('div');
      more.className = 'more';
      more.textContent = t('{n} more, type to search', { n: hits.length - 60 });
      rows.push(more);
    }
    if (!rows.length) {
      const none = document.createElement('div');
      none.className = 'more';
      none.textContent = t('No font matches.');
      rows.push(none);
    }
    $('fontList').replaceChildren(...rows);
  }

  // Downloads the font right away and asks the page to switch to it, so you see
  // whether it really reached the video (an old copy of the page script, left
  // over after the extension was updated, never answers).
  async function pickFont(value) {
    const key = fontKey;
    queueSave({ [key]: value });
    const status = $('fontStatus');
    const say = (text, kind) => {
      if (settings[key] !== value || fontKey !== key) return; // another font was picked meanwhile
      status.hidden = false;
      status.className = 'font-status' + (kind ? ' ' + kind : '');
      status.textContent = text;
    };
    if (!SubRender.isGoogle(value)) { status.hidden = true; return; }
    const name = SubRender.googleName(value);
    say(t('Downloading {name}…', { name }));
    try {
      await SubRender.ensureFont(document, value);
      renderPreview();
      const lf = loadedFrame();
      if (!lf) return say(t('{name} is ready. It is used as soon as subtitles are on.', { name }), 'ok');
      const res = await chrome.tabs.sendMessage(tab.id, { type: 'use-font', font: value }, { frameId: lf.frameId }).catch(() => null);
      if (res && res.ok) say(t('{name} is on the video.', { name }), 'ok');
      else if (res) throw new Error(res.error);
      else say(t('The page didn’t answer. Reload the page (needed after the extension is updated), your subtitles come back on their own.'), 'error');
    } catch (e) {
      say(t('Couldn’t load {name}: {error}', { name, error: e.message }), 'error');
    }
  }

  $('fontSearch').addEventListener('input', renderFonts);
  for (const b of document.querySelectorAll('[data-cat]')) {
    b.addEventListener('click', () => {
      fontFilter.cat = b.dataset.cat;
      document.querySelectorAll('[data-cat]').forEach((x) => x.classList.toggle('on', x === b));
      renderFonts();
    });
  }
  for (const [id, key] of [['needCs', 'cs'], ['needLang', 'lang']]) {
    $(id).addEventListener('click', () => {
      fontFilter[key] = !fontFilter[key];
      $(id).classList.toggle('on', fontFilter[key]);
      renderFonts();
    });
  }
  renderLangChip();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.settings || queued) return;
    settings = SubSettings.withDefaults(changes.settings.newValue);
    showSettings();
  });

  // Slider rows: the label column fits the longest label in this language
  // ("Innenabstand" in German), measured while the Style tab shows.
  function fitLabels() {
    const w = Math.max(54, ...[...document.querySelectorAll('.sub > span')].map((e) => e.scrollWidth));
    $('panelStyle').style.setProperty('--label-w', w + 'px');
  }
  onStyleShown = () => { fitLabels(); renderPreview(); };
  if ($('panelStyle').classList.contains('active')) fitLabels();

  function renderPreview(fresh) {
    if ($('preview').hidden) return;
    const el = $('previewSubs');
    if (fresh) el.replaceChildren();
    // The preview pretends to be a 540 px tall player, so scaled text is readable.
    SubRender.applyStyle(el, settings, 540, $('preview').clientWidth || 352);
    if (!el.childNodes.length) SubRender.renderCues(el, [{ text: SubSettings.previewText(lang) }]);
  }

  // Mac keyboards say Option and Shift with symbols; draw the keys the same way.
  if (/Mac/i.test(navigator.platform)) {
    document.querySelectorAll('kbd[data-mod=alt]').forEach((k) => { k.textContent = '\u2325'; k.title = 'Option'; });
    document.querySelectorAll('kbd[data-mod=shift]').forEach((k) => { k.textContent = '\u21e7'; k.title = 'Shift'; });
    $('keysNote').textContent = t('⌥ is Option, ⇧ is Shift. Shortcuts work on the page, not inside this popup.');
  }

  // ---------- keyboard shortcuts ----------

  // Each row's keys are a button: click it, press the new combo. Esc cancels,
  // Backspace switches the shortcut off, a combo another row uses is refused.
  const isMac = /Mac/i.test(navigator.platform);
  let shortcuts = await SubSettings.loadShortcuts();
  const defaults = SubSettings.defaultShortcuts();
  let recording = ''; // id of the row waiting for keys
  const keyRows = {};

  for (const { id, name } of SubSettings.SHORTCUTS) {
    // Two shortcuts for the same thing share a row, each with its own keys.
    const twin = SubSettings.SHORTCUTS.find((s) => s.name === name && keyRows[s.id]);
    const row = twin ? keyRows[twin.id].row : document.createElement('tr');
    const label = document.createElement('td');
    label.textContent = t(name);
    const cell = twin ? row.lastChild : document.createElement('td');
    const combo = document.createElement('button');
    combo.className = 'combo combo-btn';
    combo.addEventListener('click', () => (recording === id ? stopRecording() : startRecording(id)));
    const reset = document.createElement('button');
    reset.className = 'ghost key-btn';
    reset.textContent = '\u21ba';
    reset.title = reset.ariaLabel = t('Reset');
    reset.addEventListener('click', () => saveShortcut(id, Object.assign({}, defaults[id])));
    cell.append(reset, combo);
    if (!twin) {
      row.append(label, cell);
      $('keysTable').append(row);
    }
    keyRows[id] = { row, combo, reset };
  }

  function drawShortcuts() {
    for (const { id, name } of SubSettings.SHORTCUTS) {
      const { combo, reset } = keyRows[id];
      const k = shortcuts[id];
      combo.classList.toggle('recording', recording === id);
      combo.classList.toggle('unset', !k && recording !== id);
      combo.replaceChildren();
      if (recording === id) combo.textContent = t('Press the keys…');
      else if (!k) combo.textContent = t('Off');
      else SubSettings.keyParts(k, isMac).forEach(([label, title], i) => {
        if (i) { const plus = document.createElement('i'); plus.textContent = '+'; combo.append(plus); }
        const kb = document.createElement('kbd');
        kb.textContent = label;
        if (title) kb.title = title;
        combo.append(kb);
      });
      combo.title = recording === id ? t('Cancel') : t('Change');
      combo.ariaLabel = t(name) + ': ' + (k ? SubSettings.keyText(k, isMac) : t('Off'));
      reset.hidden = SubSettings.sameKey(k, defaults[id]);
    }
    $('keysResetAll').hidden = SubSettings.SHORTCUTS.every(({ id }) => SubSettings.sameKey(shortcuts[id], defaults[id]));
  }

  function startRecording(id) {
    recording = id;
    $('keyError').hidden = true;
    drawShortcuts();
  }
  function stopRecording() {
    recording = '';
    $('keyError').hidden = true;
    drawShortcuts();
  }

  // Only what differs from the defaults is stored; 1.0.13's "toggleKey" is folded in.
  async function saveShortcut(id, k) {
    shortcuts[id] = k;
    const changed = {};
    for (const { id: i } of SubSettings.SHORTCUTS) {
      if (!SubSettings.sameKey(shortcuts[i], defaults[i])) changed[i] = shortcuts[i];
    }
    await chrome.storage.local.set({ shortcuts: changed });
    await chrome.storage.local.remove('toggleKey');
    stopRecording();
  }

  document.addEventListener('keydown', (e) => {
    if (!recording) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.code === 'Escape') return stopRecording();
    if ((e.code === 'Backspace' || e.code === 'Delete') && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      return saveShortcut(recording, null);
    }
    if (/^(Shift|Alt|Control|Meta|OS|CapsLock|Fn)/.test(e.code) || !e.code || e.code === 'Tab') return; // wait for the actual key
    const k = SubSettings.keyOf(e);
    const taken = SubSettings.shortcutFor(shortcuts, k);
    if (taken && taken !== recording) {
      $('keyError').textContent = t('Already used: {name}. Try another key.', { name: t(SubSettings.shortcutName(taken)) });
      $('keyError').hidden = false;
      return;
    }
    saveShortcut(recording, k);
  }, true);

  $('keysResetAll').addEventListener('click', async () => {
    shortcuts = SubSettings.defaultShortcuts();
    await chrome.storage.local.remove(['shortcuts', 'toggleKey']);
    stopRecording();
  });

  drawShortcuts();

  // ---------- on / off per site ----------

  const site = SubSettings.siteOf(tab.url || '');
  let offSites = await SubSettings.loadOffSites();

  // Sites where the "no subtitles" card was turned off, here or over the video (content.js).
  function renderNoSubsSites() {
    $('noSubsSection').hidden = !(noSubsHidden && noSubsHidden.length);
    $('noSubsSites').replaceChildren(...(noSubsHidden || []).map((s) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = s;
      const on = document.createElement('button');
      on.textContent = t('Turn on');
      on.addEventListener('click', () => {
        noSubsHidden = noSubsHidden.filter((h) => h !== s);
        chrome.storage.local.set({ noSubsHidden }).catch(() => {});
        renderNoSubsSites();
        renderGuide();
      });
      li.append(name, on);
      return li;
    }));
  }

  function renderSite() {
    const off = SubSettings.isOff(offSites, site);
    $('siteRow').hidden = !site;
    $('siteName').textContent = site;
    $('siteOn').checked = !off;
    $('siteOn').setAttribute('aria-label', t('Subtitle Overlay on {site}', { site }));
    document.body.classList.toggle('site-off', off);
    if (off) $('status').textContent = t('Turned off on this site.');
    $('offSection').hidden = !offSites.length;
    $('offList').replaceChildren(...offSites.map((s) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = s;
      const on = document.createElement('button');
      on.textContent = t('Turn on');
      on.addEventListener('click', () => setSite(s, false));
      li.append(name, on);
      return li;
    }));
  }

  async function setSite(s, off) {
    offSites = await SubSettings.setSiteOff(s, off);
    if (off) chrome.runtime.sendMessage({ type: 'site-off', tabId: tab.id }).catch(() => {});
    renderSite();
    if (!SubSettings.isOff(offSites, site)) { await scan(); refreshCaptured(); }
  }

  // Turning off a subdomain's parent (example.com) also covers player.example.com,
  // so "on" removes whichever listed site covers this one.
  $('siteOn').addEventListener('change', () => {
    if ($('siteOn').checked) {
      const covering = offSites.filter((x) => SubSettings.isOff([x], site));
      covering.reduce((p, s) => p.then(() => setSite(s, false)), Promise.resolve());
    } else {
      setSite(site, true);
    }
  });

  // ---------- extension look (lib/theme.js applies and keeps it) ----------

  $('uiTheme').value = SubTheme.get();
  $('uiTheme').addEventListener('change', () => SubTheme.set($('uiTheme').value));
  $('uiAccent').value = SubTheme.getAccent();
  $('uiAccent').addEventListener('change', () => SubTheme.setAccent($('uiAccent').value));
  // Redraws the footer summary, and copies the color to chrome.storage for the cards on the video.
  $('uiAccent').dispatchEvent(new Event('change'));

  // ---------- interface language ----------

  const { uiLang } = await chrome.storage.local.get('uiLang');
  $('uiLang').replaceChildren(...SubI18n.LOCALES.map(([code, name]) => {
    const o = document.createElement('option');
    o.value = code;
    o.textContent = code === 'auto' ? t('Same as browser') : name;
    return o;
  }));
  $('uiLang').value = uiLang || 'auto';
  $('uiLang').addEventListener('change', async () => {
    await chrome.storage.local.set({ uiLang: $('uiLang').value });
    location.reload();
  });

  showSettings();
  renderSite();
  if (!SubSettings.isOff(offSites, site)) {
    await scan();
    refreshCaptured();
  }
  nudgeAudio();
})();

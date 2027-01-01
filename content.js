// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// Runs in every page and frame. Finds the video, draws the subtitle layer on
// top of it and keeps it in sync with the video's own clock.
(function () {
  'use strict';
  if (window.__subOverlay) return;
  // Switched off or reloaded while this page was still loading: nothing here can reach it any more.
  // After a reload a new copy of this file starts by itself (background.js).
  function orphaned() { try { return !chrome.runtime || !chrome.runtime.id || !chrome.storage; } catch (e) { return true; } }
  if (orphaned()) return;
  const unlessOrphaned = (e) => { if (!orphaned()) throw e; };
  // youtube-menu.js reads a video's subtitles in this hidden frame: nothing to show there.
  try { if (window.frameElement && window.frameElement.hasAttribute('data-subtitle-overlay')) return; } catch (e) { /* another site's frame */ }

  const { SubLib, SubSettings, SubRender, SubI18n } = globalThis;
  const t = SubI18n.t;
  const uiReady = SubI18n.load().catch(unlessOrphaned);

  let settings = Object.assign({}, SubSettings.DEFAULTS);
  let cues = [];          // loaded subtitle lines, sorted by start (ms)
  let file = null;        // { name, b64, encoding, usedEncoding } of the loaded file
  let loadedOn = '';      // the page address the file was loaded on (Prima+ changes it without reloading)
  // Subtitles written down from the video's sound (Make subtitles from the audio):
  // never shared, and what was said can show as a second line.
  const fromAudio = (base) => !!(base && base.file && ((base.file.made && base.file.made.audio) || base.file.audio || base.file.live || /^whisper(\.|$)/.test(base.file.name || '')));
  let stashed = null;     // previous subtitles after a video swap, for "Restore"
  let original = null;    // { file, cues } of the untranslated subtitles while a translation shows
  const translations = new Map(); // language -> translated cues, so switching back is instant
  let fixing = null; // a line being fixed by hand: { list, i, box, field, was, key } (startFix)
  const fixDrafts = new Map(); // fixes the video closed before they were saved: line -> typed text
  const fixesChecked = new WeakSet(); // lists the saved fixes were already laid over (applyFixes)
  // YouTube's automatic captions fixed by the AI in their own language (no translation):
  // shown and saved like a translation into that language, with another prompt.
  const cleaned = new WeakSet();
  let prefs = Object.assign({}, SubSettings.TRANSLATION); // language, automatic mode, hide the site's subtitles
  let autoLoaded = false; // the subtitles on screen came from automatic mode (a newer file may replace them)
  let siteFile = false; // they came from the site by themselves, or back from last time (shortForSubs)
  let prefsLoaded = false;
  let video = null;       // the video the overlay follows
  let pinned = null;      // video chosen by hand in the popup
  let visible = true;     // the main subtitles; the shortcut (Alt + S by default) hides or shows both
  let dualVisible = true; // the second subtitles, switched apart in the language panel over the video
  let shownBefore = null; // which of the two were on before everything was hidden at once
  let shortcuts = SubSettings.defaultShortcuts(); // every shortcut, changeable in the popup
  let recentLangs = [];   // the languages you picked lately (the card's language menu)
  let origLang = '';      // the original's language: from the site, the file, Chrome on this computer, or Google
  let langPending = null; // while Chrome is still recognising it (findOrigLang)
  let tabHasSubs = false; // some frame in this tab has subtitles (for shortcut forwarding)
  let lastSrc = '';
  let srcPending = false; // the subtitles were put on a video with no source yet: its first one is theirs
  let lastAdAt = 0;
  let afterAd = false;    // YouTube's ad played last: the video itself hasn't started (again) yet
  let lastKey = '';
  let lastGeom = '';
  let raf = 0;
  let watchTimer = 0;
  let bareFullscreen = false;
  let popoverOver = null; // the fullscreen video the overlay is a popover on top of (placeHost)
  let leavingFullscreen = false; // stepping out of every fullscreen level (fullscreenchange)
  let ownFullscreen = null; // { container, videoStyle } while our own fullscreen is on
  let off = false;        // turned off on this site from the popup: offer, show and restore nothing
  let askEl = null;       // the one-time support card under the language switches
  let modelEl = null;     // the card about a better local AI model near the end of a video
  let rateEl = null;      // the one-time "write a review" card near the end of a video
  let dotEl = null;       // the small round button, in place of the language card (overVideo)
  let shareEl = null;     // the one-time "share it with others?" card, in the same place

  // The site is the tab's address, also inside a player frame from another domain.
  const topUrl = window === window.top ? location.href
    : (location.ancestorOrigins && location.ancestorOrigins.length ? location.ancestorOrigins[location.ancestorOrigins.length - 1] : location.href);
  const site = SubSettings.siteOf(topUrl);

  // "Over the video" in the popup, or changed by dragging (dragOver): card | button | off, and the
  // corner or side both keep to. The fullscreen button and messages that go away by themselves stay.
  const CARD_SPOTS = ['tl', 'tr', 'ml', 'mr', 'bl', 'br'], CARD_GAP = 12, DOT = 36;
  let overVideo = 'card', cardSpot = 'tr';
  let cardOpen = false;   // the card opened from the small button
  let dotNews = '';       // on the button until it's opened: 'done' or 'error' of an AI pass
  let overDrag = false;   // being dragged now
  let controls = { key: '', list: [] }; // the player's buttons (measureControls)
  let controlsTimer = 0;

  // ---------- storage ----------

  chrome.storage.local.get(['overVideo', 'cardSpot']).then((v) => {
    if (['card', 'button', 'off'].includes(v.overVideo)) overVideo = v.overVideo;
    if (CARD_SPOTS.includes(v.cardSpot)) cardSpot = v.cardSpot;
  }).catch(unlessOrphaned);

  SubSettings.load().then((s) => { settings = s; refreshStyle(); }).catch(unlessOrphaned);
  SubSettings.loadRecentLangs().then((l) => { recentLangs = l; }).catch(unlessOrphaned);
  const prefsReady = SubSettings.loadTranslation().then((p) => { prefs = p; prefsLoaded = true; }).catch(unlessOrphaned);
  SubSettings.loadShortcuts().then((k) => { shortcuts = k; refreshFsKey(); }).catch(unlessOrphaned);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes.shortcuts || changes.toggleKey || changes.keyLayout)) SubSettings.loadShortcuts(!!changes.keyLayout).then((k) => { shortcuts = k; refreshFsKey(); });
    if (area === 'local' && (changes.overVideo || changes.cardSpot)) {
      const mode = changes.overVideo ? changes.overVideo.newValue || 'card' : overVideo, spot = changes.cardSpot ? changes.cardSpot.newValue || 'tr' : cardSpot;
      if (mode !== overVideo || spot !== cardSpot) setOver(mode, spot, true); // not the change made here
    }
    if (area === 'local' && changes.recentLangs) recentLangs = changes.recentLangs.newValue || [];
    if (area === 'local' && changes.offSites) setOff(SubSettings.isOff(changes.offSites.newValue, site));
    if (area === 'local') {
      for (const k of Object.keys(SubSettings.TRANSLATION)) {
        if (changes[k]) prefs[k] = changes[k].newValue != null ? changes[k].newValue : SubSettings.TRANSLATION[k];
      }
      if ((changes.secondLang || changes.audioSecond) && cues.length) { wantSecond(); ensureSecond(); lastKey = ''; position(true); render(true); refreshLangs(); }
      if (changes.fixLines) { closeFix(); lastKey = ''; render(true); }
      if (changes.translateTo) { drawFound(); relanguageSoon(); }
      if (['translator', 'geminiKey', 'geminiModel', 'claudeKey', 'claudeModel', 'openaiKey', 'openaiModel', 'localUrl', 'localKey', 'localModel'].some((k) => changes[k])) aiChanged();
    }
    if (area !== 'local' || !changes.settings) return;
    const offsetBefore = settings.offset, dualBefore = settings.dual;
    settings = SubSettings.withDefaults(changes.settings.newValue);
    // Another tab's video started from 0, or was shifted: the one here keeps its own.
    if (file && document.hidden && !settings.offsetKeep) settings.offset = offsetBefore;
    if (file && settings.offset !== offsetBefore) rememberSoon();
    if (settings.dual && !dualBefore && cues.length) wantSecond();
    if (!settings.dual && dualBefore && cues.length) wantMain();
    refreshStyle();
  });

  // Dual subtitles turned on, or another second language picked, in the popup:
  // they show, also on a page where they were switched off over the video.
  function wantSecond() {
    if (shownBefore) shownBefore.dualVisible = true; else dualVisible = true;
    saveLangsOff();
    if (file) rememberSoon();
  }
  // Dual subtitles turned off with the main ones switched off over the video:
  // they come back, as nothing else would show and the card has no switch then.
  function wantMain() {
    const was = shownBefore || { visible, dualVisible };
    if (was.visible || !was.dualVisible) return; // all hidden (Alt + S, the CC button) stays so
    if (shownBefore) shownBefore.visible = true; else visible = true;
    saveLangsOff();
    if (file) rememberSoon();
  }

  // Turning off removes our subtitles and the card at once; turning back on
  // needs nothing: the next subtitles the site loads are offered again.
  function setOff(value) {
    if (value === off) return;
    off = value;
    if (!off) return;
    restorePending = null;
    waiting.length = 0;
    offered = null;
    hideFound();
    hideRestore();
    clearSubs();
    forgetPage();
  }

  // The subtitles of each page are kept on this computer (storage.local), with
  // their sync, so a later visit can bring them back. A mark in session storage
  // says they were already showing in this browser session: then a reload
  // restores them at once, a later visit only offers them (in automatic mode
  // a YouTube video, and any page whose file is found again, gets them back
  // at once: checkRestore, autoShow).
  // A YouTube video is one page whatever else its address holds (SubSettings.pageOf).
  const pageKey = (page = SubSettings.pageOf(location.href)) => 'page:' + page;
  const memKey = (page = SubSettings.pageOf(location.href)) => 'mem:' + page;
  const MEM_PAGES = 30;
  const SECOND_KEEP = 24 * 3600 * 1000; // as in background.js, which deletes it after that

  // This page's record. One saved before YouTube addresses were tidied up sits under the full address.
  async function memRecord() {
    const keys = [memKey(), 'mem:' + location.href];
    const got = await chrome.storage.local.get(keys);
    return got[keys[0]] || got[keys[1]] || null;
  }

  // The page the subtitles on screen belong to. YouTube's own captions name
  // their video ("youtube-<id>.en"): its address changes as soon as you click
  // another video, a moment before they go.
  const ytPage = (id) => 'https://www.youtube.com/watch?v=' + id;
  function pageOfSubs() {
    const m = /^youtube-([\w-]{11})(?:\.|$)/.exec(baseOf().file ? baseOf().file.name : '');
    // Elsewhere the page they were loaded on: a site that opens the next episode
    // without loading a new page (Prima+) must not get the previous episode's subtitles.
    return m ? ytPage(m[1]) : SubSettings.pageOf(loadedOn || location.href);
  }

  let shownFor = ''; // the page whose translation was asked for in YouTube's menu: it keeps coming back by itself
  async function rememberFile() {
    if (!file || file.sample) return;
    const page = pageOfSubs();
    const record = Object.assign({ t: Date.now(), offset: settings.offset }, file);
    // The video's length: on a later visit they come back by themselves only on one as long (checkRestore).
    if (video && Number.isFinite(lengthOf(video)) && lengthOf(video) > 0) record.dur = Math.round(lengthOf(video));
    // The second language of dual subtitles comes along once you asked the AI
    // to improve it, for a day after it was last saved (a reload carries on and
    // shouldn't redo that work).
    const lang = prefs.secondLang;
    const second = lang && lang !== 'orig' && lang !== (original && file.translatedTo) && translations.get(lang);
    const ai = second && aiState.get(second);
    if (ai) {
      record.second = { t: record.t, lang, b64: SubLib.bytesToBase64(new TextEncoder().encode(SubLib.toSRT(second))),
        ai: { model: ai.model, done: ai.done, chunks: [...ai.chunks], stopped: ai.stopped, ms: ai.ms || 0, kept: ai.kept || 0, shared: ai.shared || null } };
    }
    // A language switched off over the video stays off after a reload (hiding
    // everything at once with the shortcut or YouTube's CC button doesn't count).
    const sw = shownBefore || { visible, dualVisible };
    if (!sw.visible || !sw.dualVisible) record.off = { main: !sw.visible, second: !sw.dualVisible };
    if (reviewOn()) record.lib = review.key;
    if (shownFor && shownFor === page) record.show = true;
    try { await chrome.storage.session.set({ [pageKey(page)]: { t: record.t } }); } catch (e) { /* reload just won't restore */ }
    // Newest first; everything past `keep` is removed.
    const prune = async (keep) => {
      const all = await chrome.storage.local.get(null);
      const pages = Object.keys(all).filter((k) => k.startsWith('mem:')).sort((a, b) => all[b].t - all[a].t);
      if (pages.length > keep) await chrome.storage.local.remove(pages.slice(keep));
    };
    try {
      await chrome.storage.local.set({ [memKey(page)]: record });
      await prune(MEM_PAGES);
    } catch (e) {
      // Storage full: keep only the newest few pages and try once more.
      try { await prune(5); await chrome.storage.local.set({ [memKey(page)]: record }); } catch (e2) { /* not remembered */ }
    }
  }

  function forgetPage() {
    try { chrome.storage.session.remove(pageKey()); } catch (e) { /* ignore */ }
    try { chrome.storage.local.remove([memKey(), 'mem:' + location.href]); } catch (e) { /* ignore */ }
  }

  // A sync change while subtitles show is saved with them (once it settles).
  let memTimer = 0;
  function rememberSoon() {
    clearTimeout(memTimer);
    memTimer = setTimeout(rememberFile, 800);
  }

  function send(msg) {
    try { return chrome.runtime.sendMessage(msg).catch(() => {}); } catch (e) { return Promise.resolve(); }
  }

  // The extension's background part can stop (Chrome failed to restart it, or
  // the extension was reloaded while this page stayed open). Found subtitles
  // then go nowhere and nothing showed why, so say it on the video, once.
  const isDeadError = (m) => /Receiving end does not exist|Could not establish connection|Extension context invalidated/i.test(String(m || ''));
  let deadWarned = false;
  function warnDead() {
    if (deadWarned) return;
    deadWarned = true;
    if (!video) { const v = liveVideo(); if (v) attach(v); }
    if (video) toast(t('Subtitle Overlay stopped working. Click its icon, press Restart, then reload this page.'), 12000);
  }
  // Updating or reloading the extension leaves this copy running on pages already
  // open, next to nothing it can reach any more, and starts a new one beside it
  // (background.js). Its subtitles, cards and messages would sit over the new copy's,
  // so it takes them off the page for good: placeHost once put them back on going
  // fullscreen, over YouTube's own captions, and the CC button didn't hide them.
  let retired = false;
  const orphanTimer = setInterval(() => {
    if (!orphaned()) return;
    clearInterval(orphanTimer);
    retired = off = true;
    if (host) host.remove();
    restorePending = null;
    waiting.length = 0;
    clearSubs();
    detachVideo();
  }, 2000);
  function sendOrWarn(msg) {
    try {
      // A stopped worker either fails at once or never answers (a live one settles at once, reply or not).
      const timer = setTimeout(warnDead, 5000);
      return chrome.runtime.sendMessage(msg).then(() => clearTimeout(timer), (e) => {
        clearTimeout(timer);
        if (isDeadError(e && e.message)) warnDead();
      });
    } catch (e) {
      if (isDeadError(e && e.message)) warnDead();
      return Promise.resolve();
    }
  }

  // ---------- finding videos ----------

  // All <video> elements in this frame, including inside open shadow roots.
  function findVideos() {
    const found = [...document.querySelectorAll('video')];
    const walk = (rootNode) => {
      const all = rootNode.querySelectorAll('*');
      for (const el of all) {
        if (!el.shadowRoot) continue;
        found.push(...el.shadowRoot.querySelectorAll('video'));
        walk(el.shadowRoot);
      }
    };
    walk(document);
    return [...new Set(found)];
  }

  function area(v) {
    const r = v.getBoundingClientRect();
    if (r.width < 50 || r.height < 50) return 0;
    const st = getComputedStyle(v);
    if (st.visibility === 'hidden' || st.display === 'none' || +st.opacity === 0) return 0;
    return r.width * r.height;
  }

  // Disney+: how far the film's clock is from the video's own, the film's length
  // (seconds) and whether something else plays inside it (disney-hook.js). Null elsewhere.
  var onDisney = /(^|\.)disneyplus\.com$/.test(location.hostname);
  let disneyClock = null;
  // Where the film is, and how long, in seconds. Everything about lines asks here, not the video.
  // Ads inside the stream itself (SubLib.streamAds): the film's clock stops for them.
  // Only while the video is as long as that playlist says, ads included.
  let adsInside = null; // { list: [{ at, len }], total, v, src }
  const adsOn = (v) => (adsInside && adsInside.v === v && adsInside.src === (v.currentSrc || v.src || '')
    && Math.abs(v.duration - adsInside.total) <= 3 ? adsInside.list : []);
  const adNow = (v) => adsOn(v).some((a) => v.currentTime >= a.at && v.currentTime < a.at + a.len);
  const timeOf = (v) => {
    if (disneyClock) return v.currentTime + disneyClock.shift;
    return adsOn(v).reduce((t, a) => t - Math.min(a.len, Math.max(0, v.currentTime - a.at)), v.currentTime);
  };
  const lengthOf = (v) => (disneyClock && disneyClock.length) || adsOn(v).reduce((d, a) => d - a.len, v.duration);
  function jumpTo(v, seconds) {
    if (disneyClock) document.dispatchEvent(new CustomEvent('subtitle-overlay-disney-seek', { detail: seconds }));
    else v.currentTime = adsOn(v).reduce((t, a) => (t >= a.at ? t + a.len : t), seconds);
  }
  // The film or episode an address of Disney+ plays ("/en-gb/play/<id>"), or ''.
  const disneyId = (url) => (/^https:\/\/[^/]+\/(?:[^/?#]+\/)?(?:play|video)\/([^/?#]+)/.exec(url) || [])[1] || '';

  // Reddit: a feed holds many videos at one address. The id of this one, as its player or the
  // post around it names it in an address, or '' when none (or more than one) is named.
  var onReddit = /(^|\.)reddit\.com$/.test(location.hostname);
  function redditOf(v) {
    if (!onReddit || !v) return '';
    const direct = SubLib.redditId(v.currentSrc || v.src || '');
    if (direct) return direct;
    for (let n = v, i = 0; n && n !== document.body && i < 40; i++) {
      const ids = new Set([...n.attributes].map((a) => SubLib.redditId(a.value)).filter(Boolean));
      if (ids.size) return ids.size === 1 ? [...ids][0] : '';
      n = n.parentElement || (n.getRootNode() instanceof ShadowRoot ? n.getRootNode().host : null);
    }
    return '';
  }
  // The video a caption file is for, from the name background.js gives it.
  const redditFile = (name) => (onReddit && (/^reddit-([a-z0-9]+)\./.exec(name || '') || [])[1]) || '';
  const nameOfSubs = () => (baseOf().file || {}).name;
  // These captions are for another video than this one (false when it can't be told).
  const notRedditOf = (name, v) => { const id = redditFile(name), on = id && redditOf(v); return !!on && on !== id; };

  // You switched ours off on this video and its player then loads another caption file (it can
  // on a press of CC): they stay off.
  const redditKeptOff = (name) => !!cues.length && !anyOn() && !!redditFile(name) && redditFile(name) === redditFile(nameOfSubs());

  // The video the subtitles are on, unless it went away or hides (an ad that ended).
  const liveVideo = () => (video && video.isConnected && area(video) ? video : pickVideo());
  const isPlaying = (v) => !v.paused && !v.ended && v.readyState > 2;

  // Pinned video first, then the largest playing one, then the largest visible one.
  function pickVideo() {
    if (pinned && pinned.isConnected) return pinned;
    const vids = findVideos().map((v) => ({ v, a: area(v) })).filter((x) => x.a > 0);
    if (!vids.length) return null;
    const playing = vids.filter((x) => isPlaying(x.v));
    const pool = playing.length ? playing : vids;
    pool.sort((a, b) => b.a - a.a);
    return pool[0].v;
  }

  // ---------- overlay DOM ----------

  let host, shadow, picEl, subsEl, dualEl, toastEl, hintEl, restoreEl, fsBtn, fsKeyEl, dropEl, foundEl, siteNoteEl, langsEl;

  // The accent colour picked in the popup ("Theme & color", lib/theme.js). The cards are always
  // dark, so these are the dark-theme values of popup.css; yellow takes dark text.
  const CARD_ACCENTS = {
    violet: { acc: '#7a41e4', hover: '#8b5cf6', strong: '#6d28d9', ink: '#fff', soft: '#c4b5fd', focus: '#a78bfa' },
    blue: { acc: '#0162d4', hover: '#196ee0', strong: '#0162d4', ink: '#fff', soft: '#afc8ee', focus: '#7aa3df' },
    teal: { acc: '#007374', hover: '#067f7f', strong: '#007374', ink: '#fff', soft: '#abd0cf', focus: '#6dacab' },
    pink: { acc: '#bf1c80', hover: '#c9368a', strong: '#bf1c80', ink: '#fff', soft: '#e6b5cb', focus: '#d789ae' },
    orange: { acc: '#9d5403', hover: '#ad5d04', strong: '#9d5403', ink: '#fff', soft: '#e2bea4', focus: '#cd9569' },
    yellow: { acc: '#ffc927', hover: '#ffe29b', strong: '#ffc927', ink: '#201a09', soft: '#d4c5a1', focus: '#ffc927' },
  };
  let accent = 'violet';
  const paintAccent = () => {
    if (!host) return;
    for (const [k, v] of Object.entries(CARD_ACCENTS[accent] || CARD_ACCENTS.violet)) host.style.setProperty('--so-' + k, v);
  };
  chrome.storage.local.get('uiAccent').then(({ uiAccent }) => { accent = uiAccent || 'violet'; paintAccent(); }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.uiAccent) { accent = changes.uiAccent.newValue || 'violet'; paintAccent(); }
  });

  function ensureHost() {
    if (host) { host.toggleAttribute('data-rtl', SubI18n.rtl); return; }
    host = document.createElement('subtitle-overlay-root');
    const hs = host.style;
    for (const [k, v] of Object.entries({
      all: 'initial', position: 'fixed', left: '0px', top: '0px', width: '0px', height: '0px',
      'z-index': '2147483647', 'pointer-events': 'none', display: 'block', overflow: 'visible',
      contain: 'layout style',
    })) hs.setProperty(k, v, 'important');
    paintAccent();
    shadow = host.attachShadow({ mode: 'closed' });
    SubFlags.addFlagFont(); // Windows: flags instead of the letters "CZ"
    const style = document.createElement('style');
    style.textContent = hoverCss(SubRender.CSS + `
      :host { all: initial; }
      .found button.main, .langs .ai-act.main, .langs .ai.error .ai-acts .ai-act:first-child, .ask .main, .ask.share .pair button.main { color: var(--so-ink); }
      :host([data-rtl]) :is(.toast, .hint, .fs, .drop, .found, .langs, .ask, .bins) { direction: rtl; }
      :host([data-rtl]) .langs button[aria-checked=true] .sw::after { transform: translateX(-12px); }
      .toast, .hint, .fs, .drop { font: 600 14px/1.3 "SO Flags", system-ui, -apple-system, "Segoe UI", sans-serif; color: #fff; }
      .toast {
        position: absolute; top: max(10%, 52px); left: 50%; transform: translateX(-50%);
        background: rgba(20,20,20,.85); padding: 6px 12px; border-radius: 999px;
        opacity: 0; transition: opacity .2s; white-space: nowrap; pointer-events: none;
      }
      .toast.on { opacity: 1; }
      /* A longer message: two or three short lines instead of one across the video. */
      .toast.long { white-space: pre-line; width: max-content; max-width: min(36em, 86%); text-align: center; border-radius: 14px; padding: 8px 14px; }
      .toast.low { top: auto; bottom: max(10%, 52px); }
      .toast.mid { top: 30%; }
      .hint {
        position: absolute; top: 12px; left: 50%; transform: translateX(-50%);
        display: none; align-items: center; gap: 8px; pointer-events: auto;
        background: rgba(20,20,20,.9); padding: 6px 6px 6px 12px; border-radius: 10px; white-space: nowrap;
      }
      .hint.on { display: flex; }
      .hint.on ~ .hint.on { display: none; } /* "New video" first, never both */
      .restore .name { max-width: 260px; overflow: hidden; text-overflow: ellipsis; font-weight: 500; opacity: .85; }
      .site-note {
        position: absolute; top: 12px; left: 12px; max-width: min(360px, calc(100% - 24px));
        display: none; align-items: center; gap: 10px; pointer-events: auto;
        background: rgba(20,20,20,.92); padding: 8px 6px 8px 12px; border-radius: 10px;
        font: 500 13px/1.35 "SO Flags", system-ui, -apple-system, "Segoe UI", sans-serif; color: #fff;
      }
      .site-note.on { display: flex; }
      /* A clean circle in the accent purple with a white outline copy icon (no ring around it). */
      .subs.copy .front .line { pointer-events: auto; cursor: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='28' viewBox='0 0 28 28'%3E%3Ccircle cx='14' cy='14' r='13' fill='%237a41e4'/%3E%3Cg transform='translate(8 8) scale(.5)' fill='none' stroke='white' stroke-width='3.6' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='8' y='8' width='14' height='14' rx='2'/%3E%3Cpath d='M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2'/%3E%3C/g%3E%3C/svg%3E") 14 14, copy; }
      .site-note b { font-weight: 700; }
      /* Fixing a line by hand (startFix): paused, a small "Fix" button after each translated line. */
      .subs .block { position: relative; }
      .fix-btn, .fix-dot { position: absolute; top: 50%; inset-inline-start: 100%; margin-inline-start: 8px; transform: translateY(-50%); }
      .fix-btn {
        pointer-events: auto; display: inline-flex; align-items: center; gap: 5px; padding: 4px 9px 4px 7px; border: 0; border-radius: 7px; cursor: pointer;
        background: var(--so-acc); color: var(--so-ink); font: 600 12px/1.2 system-ui, -apple-system, "Segoe UI", sans-serif; white-space: nowrap;
        opacity: .8; box-shadow: 0 4px 14px -4px rgba(0,0,0,.6);
      }
      .fix-btn:hover, .fix-btn:focus-visible { opacity: 1; background: var(--so-hover); }
      .fix-btn:focus-visible { outline: 2px solid var(--so-focus); outline-offset: 2px; }
      .fix-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--so-soft); pointer-events: none; box-shadow: 0 0 0 1.5px rgba(0,0,0,.55); }
      .fix-edit { position: absolute; pointer-events: auto; transform: translateX(-50%); }
      .fix-field {
        display: block; box-sizing: border-box; width: 100%; margin: 0; padding: 2px 10px; resize: none; overflow: hidden;
        background: rgba(0,0,0,.82); color: #fff; border: 0; border-radius: 4px; text-align: center; line-height: 1.3;
        outline: 2px solid var(--so-acc); outline-offset: 2px; caret-color: var(--so-soft);
      }
      .fix-above, .fix-below { position: absolute; left: 50%; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 6px; width: max-content; max-width: 92vw; }
      .fix-above { bottom: calc(100% + 8px); }
      .fix-below { top: calc(100% + 8px); }
      .fix-ref { max-width: 100%; padding: 2px 8px; border-radius: 5px; background: rgba(0,0,0,.6); color: rgba(255,255,255,.8); font: 500 12px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif; white-space: pre-line; text-align: center; }
      .fix-ref b { font-weight: 700; color: var(--so-soft); margin-inline-end: 6px; }
      .fix-bar {
        display: flex; align-items: center; gap: 8px; padding: 5px 5px 5px 12px; border-radius: 12px; white-space: nowrap;
        background: rgba(20,20,20,.92); color: #fff; font: 500 12px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif; box-shadow: 0 12px 32px -8px rgba(0,0,0,.6);
      }
      .fix-bar .keys { color: rgba(255,255,255,.6); }
      .fix-bar button { font: inherit; color: #fff; border: 0; border-radius: 7px; padding: 5px 11px; cursor: pointer; background: rgba(255,255,255,.16); }
      .fix-bar button:hover { background: rgba(255,255,255,.28); }
      .fix-bar button.main { background: var(--so-acc); color: var(--so-ink); }
      .fix-bar button.main:hover { background: var(--so-hover); }
      .site-note button { font: inherit; color: #fff; background: transparent; border: 0; border-radius: 7px; padding: 2px 8px; cursor: pointer; }
      .site-note button:hover { background: rgba(255,255,255,.18); }
      .hint button {
        font: inherit; color: #fff; background: rgba(255,255,255,.16); border: 0;
        border-radius: 7px; padding: 4px 10px; cursor: pointer;
      }
      .hint button:hover { background: rgba(255,255,255,.28); }
      /* Top centre: players rarely put their own controls there. The same dark
         card and row hover as the language switches, the shortcut as a key cap. */
      .fs {
        position: absolute; top: 12px; left: 50%; transform: translateX(-50%); display: none; pointer-events: auto;
        background: rgba(20,20,20,.92); padding: 4px; border-radius: 12px; white-space: nowrap;
      }
      .fs.on { display: block; }
      .fs button {
        display: flex; align-items: center; gap: 8px; font: 600 13px/1.3 "SO Flags", system-ui, -apple-system, "Segoe UI", sans-serif;
        color: #fff; background: transparent; border: 0; border-radius: 8px; padding: 6px 8px 6px 10px; cursor: pointer;
      }
      .fs button:hover { background: rgba(255,255,255,.12); }
      .fs svg { flex: none; width: 14px; height: 14px; }
      .fs kbd {
        font: 600 11px/1 "SO Flags", system-ui, -apple-system, "Segoe UI", sans-serif; color: rgba(255,255,255,.7);
        background: rgba(255,255,255,.12); border-radius: 5px; padding: 3px 6px;
      }
      .hint.on ~ .fs { display: none; } /* the "New video" hint uses the same spot */
      .drop {
        position: absolute; inset: 8px; border: 3px dashed rgba(255,255,255,.9); border-radius: 12px;
        background: rgba(0,0,0,.45); display: none; flex-direction: column; gap: 6px; align-items: center; justify-content: center; font-size: 20px;
      }
      .drop small { font-size: 13px; font-weight: 500; opacity: .8; }
      .drop.on { display: flex; }
      /* "Subtitles found" (drawFound): the full card the first time, after a failure and from the dots, else a pill. */
      .found {
        position: absolute; top: var(--so-corner, 12px); right: 12px; display: none; flex-direction: column; gap: 10px; box-sizing: border-box;
        pointer-events: auto; width: 260px; max-width: calc(100% - 24px); padding: 14px; border-radius: 12px;
        background: rgba(20,20,20,.94); box-shadow: 0 12px 32px -8px rgba(0,0,0,.6); text-align: start;
        font: 500 13px/1.45 "SO Flags", system-ui, -apple-system, "Segoe UI", sans-serif; color: #fff;
      }
      .found.on { display: flex; }
      .found strong { font-size: 14.5px; font-weight: 700; padding-inline-end: 26px; }
      .found p { margin: 0; font-size: 12.5px; color: rgba(255,255,255,.72); overflow-wrap: anywhere; }
      .found p.bad { color: #fca5a5; }
      .found button { margin: 0; border: 0; border-radius: 7px; background: none; color: #fff; font: inherit; cursor: pointer; }
      .found button:disabled { cursor: default; }
      .found button:focus-visible { outline: 2px solid var(--so-focus); outline-offset: 2px; }
      .found button.main { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 9px 12px; border-radius: 8px; font-weight: 600; text-wrap: balance; background: var(--so-acc); }
      .found button.main:hover:enabled { background: var(--so-hover); }
      .found .x { flex: none; display: grid; place-items: center; width: 26px; height: 26px; padding: 0; color: rgba(255,255,255,.65); }
      .found .x:hover { background: rgba(255,255,255,.14); color: #fff; }
      .found:not(.pill) > .x { position: absolute; top: 9px; inset-inline-end: 9px; }
      .found-links { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px; margin-bottom: -4px; }
      .found-links button { display: flex; align-items: center; gap: 5px; padding: 4px 9px; font-size: 12.5px; color: rgba(255,255,255,.72); }
      .found-links button:hover { background: rgba(255,255,255,.12); color: #fff; }
      .found-links [aria-expanded=true] svg { transform: rotate(180deg); }
      .found-list { display: flex; flex-direction: column; max-height: 119px; overflow-y: auto; overscroll-behavior: contain; margin: 0 -8px -6px; padding: 6px 4px 0; border-top: 1px solid rgba(255,255,255,.12); scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.3) transparent; }
      .found-list button { flex: none; padding: 6px 8px; text-align: start; }
      .found-list button:hover { background: rgba(255,255,255,.12); }
      .found.pill { flex-direction: row; align-items: center; gap: 2px; width: auto; padding: 4px; }
      .found.pill .main { padding: 6px 12px; }
      .found-spin { flex: none; width: 13px; height: 13px; box-sizing: border-box; border: 2px solid; border-inline-end-color: transparent; border-radius: 50%; animation: found-spin .8s linear infinite; }
      @keyframes found-spin { to { transform: rotate(1turn); } }
      @media (prefers-reduced-motion: reduce) { .found-spin { animation-duration: 3s; } }
      /* Dual subtitles: one switch per language, top right while the mouse moves over the video. */
      .langs {
        position: absolute; top: var(--so-corner, 12px); right: 12px; display: none; flex-direction: column; gap: 2px;
        pointer-events: auto; background: rgba(20,20,20,.92); padding: 4px; border-radius: 12px;
        font: 600 13px/1.3 "SO Flags", system-ui, -apple-system, "Segoe UI", sans-serif; color: #fff;
      }
      .langs.on { display: flex; }
      /* It can be dragged (dragOver): the short line at the top says so. */
      .langs, .dot { user-select: none; touch-action: none; cursor: grab; }
      .langs::before { content: ""; flex: none; align-self: center; width: 28px; height: 3px; margin: 3px 0 2px; border-radius: 3px; background: rgba(255,255,255,.38); }
      .langs.from-dot { cursor: auto; }
      .langs.from-dot::before { display: none; }
      .langs .lang-list { touch-action: pan-y; cursor: auto; }
      .langs.dragging, .dot.dragging, .langs.dragging button { cursor: grabbing; }
      .langs.dragging { box-shadow: 0 14px 34px rgba(0,0,0,.5); }
      .dot {
        position: absolute; display: none; place-items: center; box-sizing: border-box; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 50%;
        pointer-events: auto; background: rgba(20,20,20,.88); color: #fff; font: 600 17px/1 "SO Flags", system-ui, -apple-system, "Segoe UI", sans-serif;
      }
      .dot.on { display: grid; }
      .dot:hover { background: #000; }
      .dot:focus-visible { outline: 2px solid var(--so-focus); outline-offset: 2px; }
      .dot.none > span { opacity: .4; }
      .dot.letters { font-size: 12px; }
      .dot:is(.working, .done, .error)::after { content: ""; position: absolute; right: -2px; bottom: -2px; box-sizing: border-box; width: 15px; height: 15px; border-radius: 50%; font: 700 10px/15px system-ui, sans-serif; text-align: center; }
      .dot.done::after { content: "\\2713"; background: #86efac; color: #10301c; }
      .dot.error::after { content: "!"; background: #fca5a5; color: #450a0a; }
      .dot.working::after { background: rgba(20,20,20,.9); border: 2px solid var(--so-soft); border-inline-end-color: transparent; animation: found-spin .9s linear infinite; }
      @media (prefers-reduced-motion: reduce) { .dot.working::after { animation-duration: 3s; } }
      .found.on ~ .dot { display: none; }
      /* While dragging: where it can go, and the two places that change or hide it. */
      .spots { position: absolute; inset: 0; pointer-events: none; }
      .spot { position: absolute; box-sizing: border-box; border: 2px dashed rgba(255,255,255,.6); border-radius: 12px; }
      .spot.round { border-radius: 50%; }
      .spot.near { border: 2px solid #fff; background: color-mix(in srgb, var(--so-acc) 45%, transparent); }
      .bins { position: absolute; left: 50%; transform: translateX(-50%); display: flex; gap: 10px; }
      .bins div { padding: 11px 18px; border-radius: 999px; background: rgba(20,20,20,.94); color: #fff; font: 600 14px/1.3 "SO Flags", system-ui, -apple-system, "Segoe UI", sans-serif; white-space: nowrap; }
      .bins .near { background: var(--so-acc); color: var(--so-ink); }
      .bins .off.near { background: #c93a40; color: #fff; }
      .hidden-note { top: max(10%, 56px); }
      .found.on ~ .langs { display: none; } /* the found card uses the same corner */
      .langs button {
        display: flex; align-items: center; gap: 8px; font: inherit; color: inherit; background: transparent;
        border: 0; border-radius: 8px; padding-block: 6px; padding-inline: 10px 8px; cursor: pointer; text-align: start;
      }
      .langs button:hover { background: rgba(255,255,255,.12); }
      .langs .name { flex: 1; white-space: nowrap; max-width: 200px; overflow: hidden; text-overflow: ellipsis; }
      .langs button[aria-checked=false] .name { opacity: .55; }
      .langs .sw { position: relative; flex: none; width: 28px; height: 16px; border-radius: 999px; background: rgba(255,255,255,.28); transition: background .15s; }
      .langs .sw::after { content: ""; position: absolute; top: 2px; inset-inline-start: 2px; width: 12px; height: 12px; border-radius: 50%; background: #fff; transition: transform .15s; }
      .langs button[aria-checked=true] .sw { background: var(--so-acc); }
      .langs button[aria-checked=true] .sw::after { transform: translateX(12px); }
      /* The whole row is the on/off switch; the arrow lies on it, before the switch, and opens the languages. */
      .lang-row { position: relative; display: flex; }
      .lang-row > button[role=switch] { flex: 1; min-width: 0; }
      .lang-row:has(.lang-arrow) .sw { margin-inline-start: 24px; }
      .langs .lang-arrow { position: absolute; inset-block: 0; inset-inline-end: 38px; width: 28px; padding: 0; justify-content: center; color: rgba(255,255,255,.7); }
      .langs .lang-arrow:hover, .langs .lang-arrow[aria-expanded=true] { color: #fff; background: rgba(255,255,255,.14); }
      .lang-arrow svg { transition: transform .15s ease-out; }
      .lang-arrow[aria-expanded=true] svg { transform: rotate(180deg); }
      .langs svg { flex: none; display: block; }
      .langs :is(button, input):focus-visible { outline: 2px solid var(--so-focus); outline-offset: -2px; }
      .langs:has(.lang-menu, .lang-all) { min-width: 216px; box-sizing: border-box; }
      .lang-menu { display: flex; flex-direction: column; margin-bottom: 4px; padding: 3px; border-radius: 9px; background: rgba(255,255,255,.07); }
      .lang-menu, .lang-all { animation: lang-in .14s ease-out; }
      @keyframes lang-in { from { opacity: 0; } }
      .langs .lang-item { flex: none; font-weight: 500; }
      .lang-item .tick { flex: none; width: 12px; }
      .lang-item .why { flex: none; font-size: 11px; color: rgba(255,255,255,.65); }
      .langs .lang-more { font-weight: 500; color: rgba(255,255,255,.75); padding-inline-start: 30px; }
      .langs .lang-more:hover { color: #fff; }
      /* All languages, in place of the switches. On a low video the list gives way, so the card stays on it. */
      .langs:has(.lang-all) { width: 230px; max-height: max(calc(100% - var(--so-corner, 12px) - 12px), 170px); }
      .lang-all { display: flex; flex-direction: column; gap: 4px; min-height: 0; }
      .langs .lang-back { flex: none; padding-inline-start: 6px; }
      :host([data-rtl]) .lang-back svg { transform: scaleX(-1); }
      .lang-all input { flex: none; box-sizing: border-box; width: 100%; margin: 0; padding: 7px 10px; border: 1px solid rgba(255,255,255,.2); border-radius: 8px; background: rgba(255,255,255,.08); color: #fff; font: inherit; font-weight: 500; }
      .lang-all input::placeholder { color: rgba(255,255,255,.65); }
      .lang-list { display: flex; flex-direction: column; flex: 0 1 232px; min-height: 0; overflow: auto; overscroll-behavior: contain; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.3) transparent; }
      .lang-list .sec { flex: none; padding: 7px 10px 3px; font-size: 11px; color: rgba(255,255,255,.65); }
      .lang-list .none { padding: 10px; font-weight: 500; color: rgba(255,255,255,.75); }
      @media (prefers-reduced-motion: reduce) { .lang-menu, .lang-all { animation: none; } .lang-arrow svg { transition: none; } }
      /* How far the AI pass got: model and share, a bar, then the line count or what stopped it. */
      .langs .ai { display: flex; flex-direction: column; gap: 5px; padding: 6px 10px 7px; max-width: 240px; }
      .langs :is(button, .lang-row, .lang-menu) + .ai { border-top: 1px solid rgba(255,255,255,.12); margin-top: 2px; padding-top: 8px; }
      /* The report link at the bottom, set apart by a line: it isn't part of any language.
         (Here, not in the wizard's styles, which load only once the wizard opens.) */
      .langs .report { justify-content: center; font-size: 11.5px; font-weight: 500; opacity: .7; padding-block: 7px 5px; border-top: 1px solid rgba(255,255,255,.12); border-radius: 0 0 8px 8px; margin-top: 2px; }
      .langs .report:hover { opacity: 1; }
      .ai-head { display: flex; align-items: baseline; gap: 12px; }
      .ai-head .pct { font-variant-numeric: tabular-nums; }
      /* The name stops at 200 px, so the share or check is pushed to the end of the bar itself. */
      .ai-head .pct, .ai-check { margin-inline-start: auto; }
      .ai-check { color: #86efac; font-weight: 700; }
      .ai.done .ai-bar span { background: #86efac; }
      .ai-bar { height: 4px; border-radius: 999px; background: rgba(255,255,255,.18); overflow: hidden; }
      .ai-bar span { display: block; height: 100%; border-radius: inherit; background: var(--so-acc); }
      .ai.running .ai-bar span { animation: ai-pulse 1.4s ease-in-out infinite; }
      @keyframes ai-pulse { 50% { opacity: .5; } }
      .ai.waiting .ai-bar span { width: 38%; animation: ai-sweep 1.6s ease-in-out infinite; }
      @keyframes ai-sweep { from { transform: translateX(-100%); } to { transform: translateX(270%); } }
      /* A queue job with a model: the bar split into its steps. */
      .ai-steps { display: flex; gap: 3px; }
      .ai-steps > span { height: 4px; border-radius: 999px; background: rgba(255,255,255,.18); overflow: hidden; }
      .ai-steps > span i { display: block; height: 100%; background: var(--so-acc); }
      .ai-steps .w2 { flex: 2; } .ai-steps .w3 { flex: 3; }
      .ai.running .ai-steps .now i { animation: ai-pulse 1.4s ease-in-out infinite; }
      .ai-note.ai-step { align-self: stretch; display: flex; justify-content: space-between; gap: 10px; opacity: 1; color: rgba(255,255,255,.7); }
      .ai-step b { font-weight: 600; color: #fff; }
      .ai-step span[title] { cursor: help; }
      .ai-step .of { flex: none; font-variant-numeric: tabular-nums; }
      /* The model's name keeps its room (up to 125 px); a long time wraps under itself, at the right. */
      .ai-head:has(.when) .name { flex: none; max-width: 125px; }
      .ai-head .when { flex: 1; min-width: 0; text-align: end; text-wrap: balance; font-weight: 500; font-size: 11.5px; line-height: 1.3; opacity: .7; }
      @media (prefers-reduced-motion: reduce) { .ai.running .ai-bar span, .ai.running .ai-steps .now i { animation: none; } }
      .ai-foot { display: flex; align-items: center; gap: 10px; }
      .ai-note { flex: 1; font-weight: 500; font-size: 11.5px; opacity: .7; }
      .langs .ai-act { flex: none; padding: 3px 9px; border-radius: 999px; background: rgba(255,255,255,.14); font-size: 11.5px; }
      .langs .ai-act:hover { background: rgba(255,255,255,.24); }
      .langs .ai-act.main { background: var(--so-acc); }
      .langs .ai-act.main:hover { background: #8b55f0; }
      .langs .ai-act.ghost { background: transparent; color: rgba(255,255,255,.6); }
      .langs .ai-act.ghost:hover { background: rgba(255,255,255,.12); color: #fff; }
      .ai-foot.wrap { flex-wrap: wrap; gap: 6px; }
      .shared-chip { margin-inline-start: auto; flex: none; padding: 1px 6px; border-radius: 5px; background: rgba(134,239,172,.16); color: #86efac; font-size: 10.5px; font-weight: 650; letter-spacing: .02em; text-transform: uppercase; }
      .ai.error .ai-note { color: #fca5a5; opacity: 1; }
      .ai-eta { font-weight: 500; font-size: 11px; opacity: .7; font-variant-numeric: tabular-nums; }
      /* A problem gets the whole width, its button goes under it. */
      .ai.error .ai-foot, .ai-foot.stack { flex-direction: column; align-items: flex-start; gap: 7px; }
      .ai-acts { display: flex; gap: 6px; }
      .langs .ai.error .ai-acts .ai-act:first-child { background: var(--so-acc); }
      .langs .ai.error .ai-acts .ai-act:first-child:hover { background: #8b55f0; }
      /* The one-time "support the creator" card, under the language switches (same dark card). */
      .ask {
        position: absolute; top: var(--so-corner, 12px); right: 12px; display: none; flex-direction: column; gap: 10px; width: 300px;
        pointer-events: auto; background: rgba(20,20,20,.92); padding: 14px 12px 10px; border-radius: 12px;
        font: 500 13px/1.3 "SO Flags", system-ui, -apple-system, "Segoe UI", sans-serif; color: #fff; box-shadow: 0 12px 32px -8px rgba(0,0,0,.6);
      }
      .langs.on ~ .ask.on { display: flex; animation: ask-in .4s cubic-bezier(.25, 1, .5, 1) both; }
      .found.on ~ .ask { display: none !important; }
      @keyframes ask-in { from { opacity: 0; transform: translateY(-6px) scale(.98); } }
      @media (prefers-reduced-motion: reduce) { .langs.on ~ .ask.on { animation: none; } }
      .ask a, .ask button { font: inherit; color: #fff; text-decoration: none; cursor: pointer; }
      .ask svg { flex: none; }
      .ask .x { position: absolute; top: 8px; inset-inline-end: 8px; display: grid; place-items: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 7px; background: transparent; color: rgba(255,255,255,.6); }
      .ask .x:hover { background: rgba(255,255,255,.14); color: #fff; }
      .ask .hello { display: flex; flex-direction: column; gap: 3px; padding-inline-end: 24px; }
      .ask .hello strong { font-size: 14.5px; font-weight: 700; }
      .ask .hello span { font-size: 12px; color: rgba(255,255,255,.72); line-height: 1.45; }
      .ask .intro { margin: 0; padding-top: 10px; border-top: 1px solid rgba(255,255,255,.12); font-size: 12px; color: rgba(255,255,255,.72); line-height: 1.45; }
      .ask .tile { display: flex; flex-direction: column; gap: 10px; padding: 11px; border-radius: 10px; background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.12); }
      .ask .who { display: flex; align-items: flex-start; gap: 10px; }
      .ask .who img { flex: none; width: 38px; height: 38px; border-radius: 50%; object-fit: cover; }
      /* A thank-you instead (the other card ended in a tip): goes away when its bar runs out, waits under the mouse. */
      .ask.thanks { flex-direction: row; align-items: flex-start; gap: 10px; width: 278px; padding-block: 10px; padding-inline: 10px 36px; overflow: hidden; }
      .ask.thanks > img { flex: none; margin-top: 1px; width: 34px; height: 34px; border-radius: 50%; object-fit: cover; }
      .ask.thanks > div { display: flex; flex-direction: column; gap: 1px; }
      .ask.thanks strong { font-size: 13px; font-weight: 700; }
      .ask.thanks span { font-size: 12px; color: rgba(255,255,255,.72); line-height: 1.4; }
      .ask.thanks .again { align-self: flex-start; margin-top: 3px; color: rgba(255,255,255,.75); font-size: 11.5px; text-decoration: underline; text-decoration-color: rgba(255,255,255,.3); text-underline-offset: 3px; }
      .ask.thanks .again:hover { color: #fff; text-decoration-color: currentColor; }
      /* Never seen: its animation only times the closing, so it can wait under the mouse. */
      .ask.thanks .timer { position: absolute; width: 0; height: 0; animation: ask-timer 6s linear both; }
      .ask.thanks:hover .timer { animation-play-state: paused; }
      @keyframes ask-timer { to { opacity: 0; } }
      .ask .who div { display: flex; flex-direction: column; gap: 1px; line-height: 1.3; }
      .ask .who strong { font-weight: 650; font-size: 13.5px; }
      .ask .who span { font-size: 11.5px; color: rgba(255,255,255,.65); }
      .ask .logos { display: block; width: 200px; height: auto; max-width: 100%; }
      .ask .main { display: flex; align-items: center; justify-content: center; gap: 7px; padding: 9px 12px; border-radius: 8px; background: var(--so-acc); font-weight: 650; font-size: 13.5px; }
      .ask .main:hover { background: var(--so-hover); }
      .ask .main:active { transform: scale(.985); }
      .ask .more { font-size: 11px; color: rgba(255,255,255,.6); }
      .ask .minor { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
      .ask .minor > * { display: flex; align-items: center; gap: 8px; padding: 8px 9px; border: 0; border-radius: 9px; background: rgba(255,255,255,.1); text-align: start; }
      .ask .minor > *:hover { background: rgba(255,255,255,.18); }
      .ask .minor svg { color: rgba(255,255,255,.7); }
      .ask .minor div { display: flex; flex-direction: column; line-height: 1.25; min-width: 0; }
      .ask .minor b { font-weight: 600; font-size: 12.5px; }
      .ask .minor small { font-size: 10.5px; color: rgba(255,255,255,.55); }
      /* Copied: the same white button, only the check is green; the new words fade in, the check pops in. */
      .ask .copied svg { color: #4ade80 !important; vertical-align: -2px; margin-inline-end: 4px; animation: copied-pop .4s cubic-bezier(.25, 1, .5, 1) both; }
      .ask .minor > .copied svg { margin: 0; }
      .ask .minor > .copied > div, .ask .links > .copied { animation: copied-in .3s cubic-bezier(.25, 1, .5, 1) both; }
      @keyframes copied-pop { from { opacity: 0; transform: scale(.4); } }
      @keyframes copied-in { from { opacity: 0; transform: translateY(3px); } }
      @media (prefers-reduced-motion: reduce) { .ask .copied svg, .ask .minor > .copied > div, .ask .links > .copied { animation: none; } }
      .ask .gh { display: inline-flex; align-items: center; justify-content: center; gap: 6px; align-self: center; padding: 2px 8px; color: rgba(255,255,255,.65); font-size: 11.5px; text-decoration: underline; text-decoration-color: rgba(255,255,255,.3); text-underline-offset: 3px; }
      .ask .gh:hover { color: #fff; text-decoration-color: currentColor; }
      .ask .once { margin: -2px 0 0; text-align: center; font-size: 10.5px; color: rgba(255,255,255,.5); }
      /* The one-time "write a review" card near the end of a video: on its own, no hover needed. */
      .ask.rate { padding: 12px; transition: top .2s cubic-bezier(.25, 1, .5, 1); }
      .ask.rate.on { display: flex; animation: ask-in .4s cubic-bezier(.25, 1, .5, 1) both; }
      @media (prefers-reduced-motion: reduce) { .ask.rate.on { animation: none; } .ask.rate { transition: none; } }
      .ask.rate .who { padding-inline-end: 24px; }
      .ask.rate .who div { gap: 2px; }
      .ask.rate .who strong { font-weight: 700; }
      .ask.rate .who span { font-size: 12px; color: rgba(255,255,255,.72); line-height: 1.45; }
      .ask.rate .count { display: flex; align-items: center; gap: 8px; padding: 7px 9px; border-radius: 9px; background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.12); font-size: 12px; color: rgba(255,255,255,.8); }
      .ask.rate .count svg { color: #f5c542; }
      .ask.rate .count b { color: #fff; font-weight: 700; }
      .ask.rate .quiet { align-self: center; padding: 2px 4px; border: 0; border-radius: 5px; background: none; color: rgba(255,255,255,.7); font-size: 12px; text-decoration: underline; text-decoration-color: rgba(255,255,255,.3); text-underline-offset: 3px; }
      .ask.rate .quiet:hover { color: #fff; text-decoration-color: currentColor; }
      .ask.model .facts { margin: 0; font-size: 12px; color: rgba(255,255,255,.72); line-height: 1.45; }
      .ask.model .who strong { text-wrap: balance; }
      .ask.model .main { border: 0; }
      .ask.model .track { height: 5px; border-radius: 3px; background: rgba(255,255,255,.16); overflow: hidden; }
      .ask.model .track i { display: block; height: 100%; width: 0; border-radius: 3px; background: var(--so-acc); transition: width .4s linear; }
      :host([data-rtl]) .ask.model { direction: rtl; }
      .ask.rate.thanks { padding-block: 10px; padding-inline: 10px 36px; }
      .ask .compact { display: none; }
      /* A smaller video (under 500 px tall): the photo, one sentence, the button and small links. */
      .ask.compact { width: 280px; padding: 10px; gap: 8px; }
      /* "Share it with others?" (same card as the support one). */
      .ask.share .title { font-size: 14.5px; font-weight: 700; padding-inline-end: 24px; line-height: 1.3; }
      .ask.share p { margin: 0; font-size: 12px; color: rgba(255,255,255,.75); line-height: 1.45; }
      .ask.share .info { display: flex; gap: 8px; align-items: flex-start; padding: 8px 9px; border-radius: 9px; background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.1); font-size: 11.5px; line-height: 1.45; color: rgba(255,255,255,.78); }
      .ask.share .info svg { flex: none; margin-top: 1px; color: rgba(255,255,255,.6); }
      .ask.share .info a { color: #fff; text-decoration: underline; }
      .ask.share .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
      .ask.share .pair button { justify-content: center; padding: 9px 12px; border: 0; border-radius: 8px; background: rgba(255,255,255,.12); font-weight: 650; font-size: 13.5px; }
      .ask.share .pair button:hover { background: rgba(255,255,255,.2); }
      .ask.share .pair button.main { background: var(--so-acc); }
      .ask.share .pair button.main:hover { background: var(--so-hover); }
      .ask.share .never { align-self: center; border: 0; background: none; padding: 2px 6px; font-size: 11.5px; color: rgba(255,255,255,.55); text-decoration: underline; text-decoration-color: rgba(255,255,255,.25); text-underline-offset: 3px; }
      .ask.share .never:hover { color: #fff; }
      .ask.compact > :not(.compact, .x) { display: none; }
      .ask.compact .compact { display: flex; flex-direction: column; gap: 8px; }
      .ask.compact .who { padding-inline-end: 22px; gap: 9px; }
      .ask.compact .who img { width: 34px; height: 34px; }
      .ask.compact .who strong { font-weight: 700; font-size: 13px; }
      .ask.compact .main { padding: 7px 10px; font-size: 13px; }
      .ask .links { display: flex; justify-content: center; flex-wrap: wrap; gap: 2px 4px; font-size: 11.5px; color: rgba(255,255,255,.4); }
      .ask .links > * { border: 0; background: none; padding: 1px 4px; border-radius: 5px; color: rgba(255,255,255,.75); font-size: 11.5px; }
      .ask .links > :first-child { color: #fff; font-weight: 600; }
      .ask .links > *:hover { background: rgba(255,255,255,.12); color: #fff; }
      .covered { visibility: hidden !important; } /* something of the page lies over the video here */
      /* The overlay covers the whole player; the subtitles sit on the picture inside it. */
      .pic { position: absolute; pointer-events: none; }
      /* A narrow player (Shorts, a small window): the cards in the top right go
         below the fullscreen button instead of over it. */
      /* On a small video the card would cover half the picture: only the switches,
         a bit smaller; the AI rows and the report link unfold when you point at it. */
      :host([data-small]) .langs { zoom: .9; }
      :host([data-small]) .langs:not(:hover, :focus-within) > :is(.ai, .report) { display: none; }
      :host([data-narrow]) .langs { overflow: auto; }
      :host([data-narrow]) .found { top: max(56px, var(--so-corner, 12px)); max-height: max(calc(100% - max(56px, var(--so-corner, 12px)) - 12px), 180px); overflow: auto; }
    `);
    picEl = el('div', 'pic');
    subsEl = el('div', 'subs');
    dualEl = el('div', 'subs');
    picEl.append(subsEl, dualEl);
    // Clicks on a line copy it and never reach the player (no pause, no fullscreen on double click).
    for (const [layer, lines] of [[subsEl, () => shownCues], [dualEl, () => shownDual]]) {
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick']) layer.addEventListener(type, (e) => e.stopPropagation());
      layer.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (e.target.closest && e.target.closest('.fix-btn')) return;
        const block = e.target.closest && e.target.closest('.block');
        const c = block && lines()[[...layer.children].indexOf(block)];
        if (!c) return;
        toast(t((await copyText(lineText(c))) ? 'Copied' : 'Couldn’t copy'), 1000);
      });
    }
    toastEl = el('div', 'toast');
    hintEl = el('div', 'hint');
    hintEl.append(el('span', '', t('New video. Load subtitles for it?')));
    const restore = el('button', '', t('Restore previous'));
    restore.addEventListener('click', restoreStashed);
    const close = el('button', '', '×');
    close.title = t('Dismiss');
    close.addEventListener('click', () => { stashed = null; hintEl.classList.remove('on'); });
    hintEl.append(restore, close);
    restoreEl = el('div', 'hint restore');
    fsBtn = el('div', 'fs');
    const fsGo = el('button');
    fsGo.innerHTML = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path/></svg>';
    fsKeyEl = el('kbd');
    fsGo.append(el('span'), fsKeyEl);
    fsGo.addEventListener('click', (e) => { e.stopPropagation(); toggleFullscreen(); });
    fsBtn.append(fsGo);
    setFsMode(false);
    dropEl = el('div', 'drop');
    dropEl.append(el('span', '', t('Drop subtitles here')), el('small', '', SubLib.SUB_FORMATS));
    foundEl = el('div', 'found');
    siteNoteEl = el('div', 'site-note');
    const noteText = el('span', '');
    noteText.append(el('b', '', t('Two sets of subtitles.') + ' '), t('Turn the site’s own subtitles off in its player (CC button).'));
    const noteClose = el('button', '', '\u00d7');
    noteClose.title = t('Dismiss');
    noteClose.addEventListener('click', () => { siteDismissed = true; setSiteNote(siteSeen); });
    siteNoteEl.append(noteText, noteClose);
    langsEl = el('div', 'langs');
    langsEl.addEventListener('keydown', langKeys);
    // Typing in the language search is not for the player's own shortcuts.
    for (const type of ['keydown', 'keyup', 'keypress']) langsEl.addEventListener(type, (e) => { if (langMenu) e.stopPropagation(); });
    askEl = el('div', 'ask'); // filled the first time it shows (fillAsk)
    askEl.setAttribute('role', 'dialog');
    shareEl = el('div', 'ask share'); // filled each time it shows (fillShareAsk)
    shareEl.setAttribute('role', 'dialog');
    rateEl = el('div', 'ask rate'); // filled when it shows (fillRate)
    rateEl.setAttribute('role', 'dialog');
    modelEl = el('div', 'ask rate model'); // filled when it shows (fillModel)
    modelEl.setAttribute('role', 'dialog');
    dotEl = button('dot', '', () => {
      cardOpen = !cardOpen;
      dotNews = '';
      showLangs(cardOpen ? 6000 : 0);
    });
    dotEl.append(el('span'));
    dotEl.setAttribute('aria-label', t('Subtitles'));
    dotEl.setAttribute('aria-expanded', 'false');
    for (const node of [langsEl, dotEl]) node.addEventListener('pointerdown', dragOver);
    for (const node of [langsEl, dotEl, askEl, shareEl, rateEl, modelEl]) {
      for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick']) node.addEventListener(type, (e) => e.stopPropagation());
    }
    shadow.append(style, picEl, toastEl, hintEl, restoreEl, fsBtn, dropEl, foundEl, siteNoteEl, langsEl, dotEl, askEl, shareEl, rateEl, modelEl);
    placeHost();
    useFont();
  }

  // The same button enters our fullscreen and, inside it, leaves it again
  // (a cross and "Exit fullscreen", with Esc as its key).
  const FS_ENTER = 'M2 6V3.5C2 2.7 2.7 2 3.5 2H6M10 2h2.5c.8 0 1.5.7 1.5 1.5V6M14 10v2.5c0 .8-.7 1.5-1.5 1.5H10M6 14H3.5C2.7 14 2 13.3 2 12.5V10';
  const FS_EXIT = 'M4 4l8 8M12 4l-8 8';
  function setFsMode(exit) {
    if (!fsBtn) return;
    fsBtn.classList.toggle('exit', exit);
    fsBtn.querySelector('path').setAttribute('d', exit ? FS_EXIT : FS_ENTER);
    fsBtn.querySelector('span').textContent = t(exit ? 'Exit fullscreen' : 'Fullscreen with subtitles');
    refreshFsKey();
  }

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }

  // Before 1.4.2 a stopped copy (retired) put its overlay back on going fullscreen, or with
  // the next video: it goes again, at once (hostWatch: the places an overlay can be put).
  function dropOldHosts() {
    if (retired || orphaned()) return; // this is the stopped copy: the other overlay is the new one's
    for (const other of document.querySelectorAll('subtitle-overlay-root')) if (other !== host) other.remove();
  }
  const hostWatch = new MutationObserver(dropOldHosts);
  hostWatch.observe(document.documentElement, { childList: true });

  // Puts the overlay where it can be seen: inside the fullscreen element when
  // the site's player container is fullscreen, otherwise at the page root.
  function placeHost() {
    if (!host || retired) return;
    dropOldHosts();
    const fe = document.fullscreenElement;
    let parent = document.documentElement;
    if (fe && video && fe !== video && containsDeep(fe, video)) {
      const root = video.getRootNode();
      parent = root instanceof ShadowRoot && containsDeep(fe, root.host) && fe.shadowRoot ? root : fe;
    }
    if (host.parentNode !== parent) parent.appendChild(host);
    hostWatch.observe(parent, { childList: true });
    // The site's fullscreen of the bare video (a plain <video controls> and its
    // own button): nothing inside a video can show, so the overlay goes on top
    // of it as a popover, the one other thing a page can put above fullscreen.
    // Shown again for each new fullscreen, so it is the newest layer, above the video.
    const want = fe && fe === video ? fe : null;
    if (want && want === popoverOver && host.matches(':popover-open')) return;
    if (host.hasAttribute('popover')) {
      try { host.hidePopover(); } catch (e) { /* already hidden */ }
      host.removeAttribute('popover');
    }
    popoverOver = null;
    if (!want) return;
    host.setAttribute('popover', 'manual');
    try { host.showPopover(); popoverOver = want; } catch (e) { host.removeAttribute('popover'); }
  }

  // Like Node.contains, but also looks through shadow roots.
  function containsDeep(ancestor, node) {
    let n = node;
    while (n) {
      if (n === ancestor) return true;
      n = n.parentNode || (n instanceof ShadowRoot ? n.host : null);
    }
    return false;
  }

  // What it is doing by itself (loading, translating, done). The Behaviour tab can turn
  // these off. Errors and what answers your own keys and clicks still use toast().
  function notice(text, ms) {
    if (settings.statusNotices !== false) toast(text, ms);
  }

  let toastTimer = 0;
  function toast(text, ms) {
    ensureHost();
    toastEl.textContent = text;
    toastEl.classList.toggle('long', text.length > 70 || text.includes('\n'));
    // Out of the subtitles' way: low when they sit at the top, mid-height when both edges are taken.
    // Stacked dual subtitles take one edge, like single ones.
    const bothEdges = dualOn() && !stacked();
    toastEl.classList.toggle('low', settings.place === 'top' && !bothEdges);
    toastEl.classList.toggle('mid', bothEdges);
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('on'), ms || 1500);
    position(true);
  }

  // ---------- geometry ----------

  // Box of the actual picture inside the video element (without letterbox bars).
  function pictureRect(v) {
    const r = v.getBoundingClientRect();
    const vw = v.videoWidth, vh = v.videoHeight;
    const fit = getComputedStyle(v).objectFit;
    if (!vw || !vh || fit === 'fill' || fit === 'cover') return { left: r.left, top: r.top, width: r.width, height: r.height };
    const k = Math.min(r.width / vw, r.height / vh);
    const w = vw * k, h = vh * k;
    return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h };
  }

  // The box the overlay covers, with the cards and buttons in its corners:
  // YouTube's whole player, so with a tall video they keep to its corners
  // instead of crowding the narrow picture; elsewhere the video element.
  function stageOf(v) {
    const player = v.closest && v.closest('.html5-video-player');
    const fe = document.fullscreenElement;
    // Our own fullscreen shows just the video's parent: then the video it is.
    return player && (!fe || containsDeep(fe, player)) ? player : v;
  }

  // The stage cut to the window's width. Some players (Netflix in its own
  // fullscreen or a full window) make the video element wider than the screen,
  // which pushed the language switches in the right corner off the edge.
  // Also top and bottom: Netflix's video element can be taller than the
  // window (68 px above it in a 1084 px tall Arc window), and the cards in its
  // top corner then sat off screen. The subtitles keep to the picture (picEl).
  function visibleBox(b) {
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    const left = Math.max(b.left, 0), right = Math.min(b.right, vw);
    if (right - left < 200) return b; // mostly off screen: leave it as it is
    let top = Math.max(b.top, 0), bottom = Math.min(b.bottom, vh);
    if (bottom - top < 200) { top = b.top; bottom = b.bottom; } // scrolled mostly out of view: as it is
    return { left, top, width: right - left, height: bottom - top, right, bottom };
  }

  // YouTube's small players: the miniplayer in the corner (and the hover
  // preview on lists of videos). Nothing of ours belongs on those: no
  // subtitles, no buttons, no language switches, no fullscreen.
  const smallPlayer = (v) => !!(v && v.closest && v.closest('.ytp-player-minimized, ytd-miniplayer, ytd-video-preview'));

  function position(force) {
    if (!host || !video) return;
    let box = stageOf(video).getBoundingClientRect();
    // While a site swaps in the next episode the old video can have no size
    // for a moment (0 px at the page's left edge): the centred fullscreen
    // button then hung half off screen. In our fullscreen the screen is the
    // box; anywhere else nothing shows until the video has a size again.
    if (box.width < 40 || box.height < 40) {
      const fe = document.fullscreenElement;
      if (ownFullscreen && fe === ownFullscreen.container) box = fe.getBoundingClientRect();
    }
    const small = smallPlayer(video) || box.width < 40 || box.height < 40;
    host.style.setProperty('display', small ? 'none' : 'block', 'important');
    syncSiteSubs(); // also while paused
    if (small) { lastGeom = ''; fsBtn.classList.remove('on'); hideLangs(); return; }
    const s = visibleBox(box);
    const r = pictureRect(video);
    const geom = [s.left, s.top, s.width, s.height, r.left, r.top, r.width, r.height].map(Math.round).join(',');
    if (!force && geom === lastGeom) return;
    lastGeom = geom;
    const hs = host.style;
    hs.setProperty('left', Math.round(s.left) + 'px', 'important');
    hs.setProperty('top', Math.round(s.top) + 'px', 'important');
    hs.setProperty('width', Math.round(s.width) + 'px', 'important');
    hs.setProperty('height', Math.round(s.height) + 'px', 'important');
    // The cards reach 420 px from the right; below this they'd cover the centred fullscreen button.
    host.toggleAttribute('data-narrow', s.width < 1130);
    host.style.setProperty('--so-corner', cornerTop() + 'px');
    // A small video (a page's 640 × 360 player): the language card keeps to its switches.
    host.toggleAttribute('data-small', s.width < 800 || s.height < 450);
    placeLangs();
    const ps = picEl.style;
    ps.left = Math.round(r.left - s.left) + 'px';
    ps.top = Math.round(r.top - s.top) + 'px';
    ps.width = Math.round(r.width) + 'px';
    ps.height = Math.round(r.height) + 'px';
    // A layer moving to the other edge (the second language taking the main
    // one's place, or giving it back) jumps there: sliding from a lifted
    // bottom to the top would sweep across the picture.
    const placeBefore = [subsEl.dataset.place, dualEl.dataset.place];
    SubRender.applyStyle(subsEl, settings, r.height, r.width);
    SubRender.applyStyle(dualEl, dualSettings(), r.height, r.width);
    stackLayers();
    const jumped = [subsEl, dualEl].filter((layer, i) => placeBefore[i] && layer.dataset.place !== placeBefore[i]);
    for (const layer of jumped) layer.style.transition = 'none';
    liftForControls();
    for (const layer of jumped) { getComputedStyle(layer).transform; layer.style.transition = ''; }
  }

  // YouTube's control bar (progress bar and buttons) covers the bottom of the
  // video while you hover or pause. Lift the subtitles above it, as YouTube does
  // with its own captions, and drop them back when the bar hides. Subtitles at
  // the top step down the same way below our fullscreen button while it shows.
  function liftForControls() {
    if (!subsEl) return;
    const bar = controlBar();
    // Never in fullscreen: there the subtitles stay put and the bar may cover them,
    // instead of jumping up and down every time the mouse moves.
    const shows = bar && host && !document.fullscreenElement;
    const fsShows = fsBtn.classList.contains('on') && !fsBtn.classList.contains('covered');
    const b = shows && bar.getBoundingClientRect(), f = fsShows && fsBtn.getBoundingClientRect();
    const h = (shows || fsShows) && picEl.getBoundingClientRect();
    // Each layer by its own distance (with dual subtitles the bottom one may be the original).
    const moves = [subsEl, dualEl].map((layer) => {
      const dist = parseFloat(layer.style.getPropertyValue('--bottom')) || 0;
      let lift = 0, drop = 0;
      if (layer.dataset.place === 'top') {
        if (fsShows && f.height) drop = Math.max(0, Math.round(f.bottom + 6 - (h.top + dist)));
      } else if (shows && b.height && b.top < h.bottom && b.bottom > h.top) {
        lift = Math.max(0, Math.round(h.bottom - b.top + 8 - dist));
      }
      return { lift, drop };
    });
    // Stacked, the two move as one block: both by what the one nearest the edge needs.
    if (stacked()) {
      const lift = Math.max(moves[0].lift, moves[1].lift), drop = Math.max(moves[0].drop, moves[1].drop);
      for (const m of moves) Object.assign(m, { lift, drop });
    }
    [subsEl, dualEl].forEach((layer, i) => {
      layer.style.setProperty('--lift', moves[i].lift + 'px');
      layer.style.setProperty('--drop', moves[i].drop + 'px');
    });
  }

  // The player's own control bar while it shows, or null. Netflix fades its
  // controls out (or takes them away) when the mouse rests.
  var onNetflix = location.hostname === 'www.netflix.com'; // var: position() may run before this line
  var onBilibili = /(^|\.)bilibili\.tv$/.test(location.hostname);
  var onOneplay = /(^|\.)oneplay\.cz$/.test(location.hostname);
  function controlBar() {
    const player = video && video.closest && video.closest('.html5-video-player');
    if (player) return !player.classList.contains('ytp-autohide') && player.querySelector('.ytp-chrome-bottom');
    if (onBilibili) return bilibiliBar();
    if (onOneplay) return oneplayBar();
    const bar = onNetflix ? document.querySelector('.watch-video--bottom-controls-container') : onDisney ? disneyBar() : null;
    if (!bar) return null;
    for (let n = bar; n && n !== document.body; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.1) return null;
    }
    return bar;
  }

  // Bilibili.tv slides its bar (progress line and buttons) down out of the picture when the
  // mouse rests, marking the display with .player-mobile-control-bar-hide. The bar's top is
  // the progress line. It's measured where the bar ends up, not where the slide has it now,
  // so the subtitles rise together with the bar instead of after it.
  function bilibiliBar() {
    const display = video && video.closest && video.closest('.player-mobile-box')?.querySelector('.player-mobile-display');
    if (!display || display.classList.contains('player-mobile-control-bar-hide')) return null;
    const bar = display.querySelector('.player-mobile-control-bar');
    const line = display.querySelector('.player-mobile-control-bar-middle');
    if (!bar || !line) return null;
    const tf = getComputedStyle(bar).transform;
    const slide = tf && tf !== 'none' ? new DOMMatrixReadOnly(tf).m42 : 0;
    const r = line.getBoundingClientRect(), b = bar.getBoundingClientRect();
    return { getBoundingClientRect: () => ({ top: r.top - slide, bottom: b.bottom - slide, height: b.bottom - r.top }) };
  }

  // Oneplay marks its player with .player-controls-visible. Its footer holds the
  // show's title above the progress line, and long subtitles would run into it:
  // they go above both. The footer itself doesn't slide (only what is in it does),
  // so the subtitles rise together with the bar.
  function oneplayBar() {
    const player = video && video.closest && video.closest('.ef-player');
    return player && player.classList.contains('player-controls-visible') ? player.querySelector('.e-player-footer') : null;
  }

  // Disney+ draws its controls and its own subtitles in web components, on a layer of
  // their own next to the video's. The controls (the footer holds the progress line and
  // the buttons) are in the page only while they show.
  function disneyBar() {
    const o = disneyPart('main-app-controls-overlay, controls-overlay');
    return o && o.shadowRoot.querySelector('.controls-container:not(.hide-controls) .controls-footer');
  }
  // One of those components, looked for inside the others and remembered while it's in the page.
  const disneyParts = new Map();
  function disneyPart(selector) {
    const known = disneyParts.get(selector);
    if (known && known.isConnected) return known;
    const find = (root) => {
      const hit = root.querySelector(selector);
      if (hit && hit.shadowRoot) return hit;
      for (const e of root.querySelectorAll('*')) {
        const inside = e.shadowRoot && e !== host && find(e.shadowRoot);
        if (inside) return inside;
      }
      return null;
    };
    const ui = document.querySelector('disney-web-player-ui') || document.querySelector('disney-web-player');
    const part = ui && (find(ui) || (ui.shadowRoot && find(ui.shadowRoot)));
    if (part) disneyParts.set(selector, part);
    return part || null;
  }
  // Its own subtitles, hidden while ours show. A style rule of the page doesn't
  // reach into the component, so it goes inside, again for each new player.
  const disneyHide = document.createElement('style');
  disneyHide.textContent = '.timed-text-override-region { visibility: hidden !important; }';
  function hideDisneySubs() {
    const region = siteStyle && disneyPart('timed-text-override-region');
    if (!region) disneyHide.remove();
    else if (disneyHide.parentNode !== region.shadowRoot) region.shadowRoot.append(disneyHide);
  }

  function refreshStyle() {
    if (!subsEl) return;
    useFont();
    position(true);
    render(true);
    ensureSecond();
    refreshLangs(); // dual subtitles or their place changed in the popup
  }

  // A Google font is only downloaded once the overlay is actually used on a page.
  function useFont() {
    // The second subtitles may have a font of their own.
    for (const font of new Set([settings.font, settings.dualFont])) {
      if (!SubRender.isGoogle(font)) continue;
      SubRender.ensureFont(document, font)
        .then(() => position(true))
        .catch(() => toast(t('Font "{name}" could not load', { name: SubRender.googleName(font) })));
    }
  }

  // ---------- timing ----------

  // Index of the last cue starting at or before t (ms), -1 if none. Binary search.
  function lastStart(t, list) {
    let lo = 0, hi = list.length - 1, last = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].start <= t) { last = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return last;
  }

  // Cues active at time t (ms): the last one starting, then look back for overlaps.
  function activeAt(t, list) {
    if (!list) list = cues;
    const last = lastStart(t, list);
    const out = [];
    for (let i = last; i >= 0 && last - i < 30; i--) if (heldEnd(list, i) > t) out.push(i);
    return out.reverse();
  }
  // "Keep lines up longer" (for slower readers): a short line stays on screen
  // 2 s, or 1 s per 13 characters (at most 7 s), but never into the next line.
  // Only what shows changes: the lines keep their own times for saving and translating.
  function heldEnd(list, i) {
    const c = list[i];
    if (!settings.holdLines) return c.end;
    const next = list[i + 1];
    const chars = SubLib.noTags(String(c.text || '')).length;
    const want = c.start + Math.min(7000, Math.max(2000, (chars / 13) * 1000));
    return Math.max(c.end, Math.min(want, next ? next.start - 80 : want));
  }

  // YouTube marks its player with .ad-showing while an ad plays in the same video.
  // Most sites don't mark their ads. But subtitles the site itself loaded that
  // go on long after a short video ends can't belong to it: it's the ad or trailer
  // before the real video, which may play in the same element. Not for a file
  // you loaded yourself: that always shows.
  function shortForSubs() {
    if (!siteFile || !video || !cues.length) return false;
    const d = lengthOf(video);
    // Under 2 minutes: Prima+'s preview of a film runs 3, with the film's own subtitles.
    return Number.isFinite(d) && d > 0 && d < 120 && cues[cues.length - 1].end / 1000 > d + 30;
  }
  function inAd() {
    const yt = !!(video && video.closest && video.closest('.ad-showing'));
    const ad = yt || shortForSubs() || !!(disneyClock && disneyClock.held) || !!(video && adNow(video));
    if (ad) lastAdAt = Date.now();
    if (yt) afterAd = true;
    else if (video && !video.paused && video.currentTime > 0) afterAd = false; // the video itself plays
    return ad;
  }

  let shownCues = []; // the lines on screen, in the order renderCues draws them
  // Dual subtitles: while a translation shows, the original goes to the
  // opposite edge (top when the translation is at the bottom or middle), or,
  // stacked (for learning), right above or below the translation.
  const dualOn = () => !!secondCues();
  const stacked = () => settings.dualLayout === 'stacked';
  // The second ones keep their own font, colour, opacity and effects (and, stacked, their own size). With the
  // main ones switched off in the language panel, they take their place (usually
  // the bottom): no reason to keep them at the other edge.
  const dualSettings = () => {
    const own = { font: settings.dualFont || settings.font, color: settings.dualColor || settings.color, layerOpacity: settings.dualOpacity };
    if (settings.dualWeight) own.weight = Number(settings.dualWeight);
    // Outline, shadow and box: the same as the main ones, or on or off just for these.
    for (const fx of ['outline', 'shadow', 'box']) {
      const v = settings['dual' + fx[0].toUpperCase() + fx.slice(1)];
      if (v) own[fx] = v === 'on';
    }
    if (stacked()) own.size = settings.size * settings.dualScale / 100;
    else if (visible || !dualVisible) Object.assign(own, { place: settings.place === 'top' ? 'bottom' : 'top', bottom: settings.dualDistance });
    return Object.assign({}, settings, own);
  };

  // Stacked dual subtitles sit together as one block where the main ones go,
  // the second ones above or below. Each layer keeps its own style; only its
  // distance from the edge is worked out here, from how tall the other one is
  // right now, so this runs again whenever the lines change.
  function stackLayers() {
    if (!subsEl || !stacked()) return;
    const h = parseFloat(picEl.style.height) || 0;
    const k = settings.scale && h > 0 ? h / 1080 : 1;
    const [upper, lower] = settings.dualAbove ? [dualEl, subsEl] : [subsEl, dualEl];
    const upH = upper.offsetHeight, lowH = lower.offsetHeight;
    const gap = upH && lowH ? settings.dualGap * k : 0;
    const put = (layer, place, px) => {
      layer.dataset.place = place;
      layer.style.setProperty('--bottom', px.toFixed(1) + 'px');
    };
    if (settings.place === 'middle') {
      // The block centred: both measured from the top.
      const top = (h - (upH + gap + lowH)) / 2;
      put(upper, 'top', top);
      put(lower, 'top', top + upH + gap);
    } else if (settings.place === 'top') {
      put(upper, 'top', settings.bottom * k);
      put(lower, 'top', settings.bottom * k + upH + gap);
    } else {
      put(lower, 'bottom', settings.bottom * k);
      put(upper, 'bottom', settings.bottom * k + lowH + gap);
    }
  }
  let shownDual = [];

  function render(force) {
    if (!subsEl || !video) return;
    closeFixIfStale();
    if (mainOffHabit && !visible && dualVisible && cues.length && !autoBusy && !secondLanguage()) { visible = true; refreshLangs(); }
    syncSiteSubs();
    let idx = [], idxDual = [];
    const hide = !cues.length || inAd() || (video.paused && settings.onPause === 'hide');
    const now = timeOf(video) * 1000 - settings.offset;
    if (!hide && visible) idx = activeAt(now);
    const second = secondCues();
    if (!hide && dualVisible && second) idxDual = activeAt(now, second);
    // Paused or not: the Fix buttons show only while paused.
    const key = idx.join(',') + '|' + idxDual.join(',') + (video.paused ? '|p' : '') + (fixing ? '|f' + fixing.i : '');
    for (const list of [cues, second]) {
      if (list && list.length && !fixesChecked.has(list) && langOfList(list)) { fixesChecked.add(list); applyFixes(list); }
    }
    if (!force && key === lastKey) return;
    lastKey = key;
    // Also lines translated earlier with a second version in brackets (see SubLib.dropAlternative).
    const clean = (list) => list.map((c) => {
      const text = SubLib.dropAlternative(settings.hideSounds ? SubLib.cleanCaption(c.text) : c.text);
      return text === c.text ? c : Object.assign({}, c, { text, ref: c });
    }).filter((c) => c.text);
    shownCues = clean(idx.map((i) => cues[i]));
    shownDual = clean(idxDual.map((i) => second[i]));
    for (const layer of [subsEl, dualEl]) layer.classList.toggle('copy', !!settings.clickCopy);
    SubRender.renderCues(subsEl, shownCues);
    SubRender.renderCues(dualEl, shownDual);
    decorateFixes(subsEl, shownCues, cues);
    decorateFixes(dualEl, shownDual, second);
    // Stacked, each one's place depends on how tall the other one is now.
    if (stacked()) { stackLayers(); liftForControls(); }
    if (!siteStyle) return; // none of ours on: the site's own subtitles show
    // The site draws its line a moment after ours, so look a little later.
    startSiteWatch();
    checkSiteText();
    clearTimeout(siteTimer);
    siteTimer = setTimeout(checkSiteText, 400);
  }

  // The overlay sits above the whole page, so a site's own menus or dialogs
  // (YouTube's notifications, say) would land under it. Each piece that has
  // something of the page lying over it hides until it is uncovered, as if the
  // overlay were just one layer above the video.
  let coverAt = 0, coverRoot = null, coverGeom = '';
  function playerRoot() {
    const r = stageOf(video).getBoundingClientRect();
    const geom = [r.left, r.top, r.width, r.height].map(Math.round).join(',');
    if (coverRoot && coverGeom === geom && containsDeep(coverRoot, video)) return coverRoot;
    // The biggest ancestor that is still no bigger than the overlay: the player
    // with its own controls and overlays, but not the page around it.
    let root = video, n = video;
    for (;;) {
      n = n.parentNode || (n instanceof ShadowRoot ? n.host : null);
      if (!n || n === document.body || n === document.documentElement || n.nodeType !== 1) break;
      const p = n.getBoundingClientRect();
      const fits = p.left >= r.left - 8 && p.top >= r.top - 8 && p.right <= r.right + 8 && p.bottom <= r.bottom + 8;
      // A letterboxed video sits in the middle of its player, with black bars
      // around it: that box is the player too, with the controls in it.
      const centred = Math.abs(r.left - p.left - (p.right - r.right)) <= 8 && Math.abs(r.top - p.top - (p.bottom - r.bottom)) <= 8;
      if (!fits && !centred) break;
      root = n;
    }
    coverGeom = geom;
    return (coverRoot = root);
  }
  // Players often lay an invisible box over the video to catch clicks. It paints
  // nothing, so it covers nothing; what lies under it is what counts.
  function paints(e) {
    if (/^(IMG|VIDEO|CANVAS|IFRAME|EMBED|OBJECT|svg)$/.test(e.tagName)) return true;
    const st = getComputedStyle(e);
    if (+st.opacity === 0) return false;
    if (st.backgroundImage !== 'none' || st.backdropFilter && st.backdropFilter !== 'none') return true;
    if (!/^(transparent|rgba\(.*,\s*0\))$/.test(st.backgroundColor)) return true;
    if (parseFloat(st.borderTopWidth) > 0 && st.borderTopStyle !== 'none' && !/,\s*0\)$|^transparent$/.test(st.borderTopColor)) return true;
    return [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
  }
  function covered(el) {
    if (el !== subsEl && el !== dualEl) return coveredBox(el.getBoundingClientRect());
    // A subtitle layer is as wide as the longest allowed line: test the box
    // around its lines (one box, as each test costs the page a moment).
    const boxes = [...el.querySelectorAll('.front .line')].map((line) => line.getBoundingClientRect()).filter((b) => b.width && b.height);
    if (!boxes.length) return false;
    const left = Math.min(...boxes.map((b) => b.left)), right = Math.max(...boxes.map((b) => b.right));
    const top = Math.min(...boxes.map((b) => b.top)), bottom = Math.max(...boxes.map((b) => b.bottom));
    return coveredBox({ left, right, top, bottom, width: right - left, height: bottom - top });
  }
  function coveredBox(b) {
    if (!b.width || !b.height) return false;
    const root = playerRoot();
    // Disney+'s controls are a layer of their own over the video: part of the player too.
    const ofPlayer = (e) => containsDeep(root, e) || (onDisney && !!(e.closest('disney-web-player-ui') || e.querySelector('disney-web-player-ui')));
    const pts = [[b.left + 3, b.top + 3], [b.right - 3, b.top + 3], [b.left + 3, b.bottom - 3], [b.right - 3, b.bottom - 3], [(b.left + b.right) / 2, (b.top + b.bottom) / 2]];
    for (const [x, y] of pts) {
      const top = document.elementsFromPoint(x, y).find((e) => e !== host && (ofPlayer(e) || containsDeep(e, video) || paints(e)));
      if (top && top !== document.documentElement && top !== document.body && !ofPlayer(top) && !containsDeep(top, video)) return true;
    }
    return false;
  }
  function checkCovered() {
    if (!host || !video || !host.isConnected) return;
    coverAt = performance.now();
    for (const el of [subsEl, dualEl, langsEl, dotEl, askEl, shareEl, rateEl, modelEl, fsBtn, foundEl, hintEl, restoreEl, siteNoteEl, toastEl, helpEl, noSubsEl]) {
      // The notice only fades out and keeps its size: testing it while gone costs as much as shown.
      if (!el || (el === toastEl && !el.classList.contains('on'))) continue;
      el.classList.toggle('covered', (!document.fullscreenElement && covered(el)) || ((el === langsEl || el === dotEl) && !overDrag && menuUnder(el)));
    }
  }
  // Each point tested costs a big page like YouTube about a millisecond, and a
  // check tests some twenty: twice a second is plenty while nothing was clicked.
  function checkCoveredSoon() {
    if (performance.now() - coverAt > 500) checkCovered();
  }
  // Menus and dialogs open on a click, also while the video is paused.
  document.addEventListener('click', () => setTimeout(checkCovered, 350), true);

  function tick() {
    raf = 0;
    position(false);
    render(false);
    checkCoveredSoon();
    rateSoon();
    modelSoon();
    if (video && cues.length && !video.paused && !video.ended) raf = requestAnimationFrame(tick);
  }

  function kick() {
    if (!raf) raf = requestAnimationFrame(tick);
  }

  // ---------- attaching to a video ----------

  const VIDEO_EVENTS = ['play', 'playing', 'pause', 'seeking', 'seeked', 'ratechange', 'timeupdate', 'loadedmetadata'];
  let resizeObs = null;

  function attach(v) {
    if (video === v) return;
    detachVideo();
    video = v;
    lastSrc = v.currentSrc || v.src || '';
    srcPending = false;
    for (const ev of VIDEO_EVENTS) v.addEventListener(ev, kick);
    v.addEventListener('loadstart', onSourceChange);
    v.addEventListener('emptied', onSourceChange);
    lastDuration = v.duration;
    v.addEventListener('durationchange', onDuration);
    // The site may switch a caption track back on (for example when you pick another language).
    v.textTracks.addEventListener('change', () => { if (siteStyle) hideSiteSubs(true); });
    resizeObs = new ResizeObserver(() => position(false));
    resizeObs.observe(v);
    ensureHost();
    placeHost();
    lastKey = '';
    position(true);
    kick();
  }

  // The player was swapped for another one. With another source at another address it's the next
  // episode (bilibili.tv), however long. At the same address it may be an ad's own player: the
  // subtitles stay, as do those you put on this page yourself.
  function follow(v) {
    const other = !!video && (v.currentSrc || v.src || '') !== lastSrc;
    attach(v);
    if (cues.length && notRedditOf(nameOfSubs(), v)) return clearSubs();
    if (other && cues.length && putOn !== SubSettings.pageOf(location.href) && !samePlace(pageOfSubs(), location.href)) newVideo();
  }

  function detachVideo() {
    if (!video) return;
    for (const ev of VIDEO_EVENTS) video.removeEventListener(ev, kick);
    video.removeEventListener('loadstart', onSourceChange);
    video.removeEventListener('emptied', onSourceChange);
    video.removeEventListener('durationchange', onDuration);
    clearTimeout(swapTimer);
    swapWaits = false;
    if (resizeObs) resizeObs.disconnect();
    resizeObs = null;
    if (siteObs) siteObs.disconnect(); // the next video gets its own watcher
    siteObs = sitePlayer = null;
    video = null;
  }

  // While subtitles are loaded: once a second, check the video still exists
  // and still plays the same thing (single-page sites swap videos without reloading).
  function startWatch() {
    if (watchTimer) return;
    watchTimer = setInterval(() => {
      if (!cues.length && !stashed && !restorePending && !offered) return stopWatch();
      if (restorePending) return tryRestore();
      // Gone, or hidden while another plays: Prima+'s ad has its own element, which stays on the page.
      if (!video || !video.isConnected || !area(video)) {
        const next = pickVideo();
        if (next && next !== video) follow(next);
        return;
      }
      if ((video.currentSrc || video.src || '') !== lastSrc) onSourceChange();
      // Disney+'s next episode: its source may have come before its address.
      if (onDisney && cues.length && disneyId(location.href) && disneyId(pageOfSubs()) !== disneyId(location.href)) newVideo();
      // YouTube's next video may play in another player (Shorts): its source is new there anyway.
      if (cues.length && addressVideo() && otherYouTube()) newVideo();
      inAd();
      checkCoveredSoon(); // also while paused, when the playing loop doesn't check
    }, 1000);
  }

  function stopWatch() {
    clearInterval(watchTimer);
    watchTimer = 0;
  }

  // The video YouTube's address names for sure. In its player on other sites the address stays
  // the same through a whole playlist ("/embed/videoseries", or the first video's).
  const addressVideo = () => (location.pathname.startsWith('/embed/') ? '' : SubSettings.youTubeId(location.href));
  // YouTube already shows another video than the one the subtitles belong to.
  // Not those you put on this one yourself, whichever video their file names.
  let putOn = ''; // the page you did that on
  const otherYouTube = () => {
    const page = SubSettings.pageOf(location.href);
    return !!SubSettings.youTubeId(location.href) && putOn !== page && pageOfSubs() !== page;
  };
  function onSourceChange() {
    if (!video) return;
    const src = video.currentSrc || video.src || '';
    if (!src || src === lastSrc) return;
    lastSrc = src;
    if (srcPending) { srcPending = false; return; }
    // Disney+ gives the same film a new source at every jump: only another title is another video.
    if (onDisney && disneyId(pageOfSubs()) === disneyId(location.href)) return;
    // Ads in the same element change the source too; don't drop subtitles for
    // them. Unless YouTube already shows another video: then the ad comes before that one.
    const otherVideo = otherYouTube();
    // YouTube's address names the video: these are its subtitles, whatever the player loads.
    // (They may even come before its picture, while the previous video is still in the player.)
    if (!otherVideo && addressVideo()) return;
    // On a slow connection the video can come long after its ad (afterAd, read before inAd changes it).
    if ((afterAd || inAd() || Date.now() - lastAdAt < 5000) && !otherVideo) return;
    if (!cues.length) return;
    // Same page, new stream: Prima+ loads one when you pick another audio language.
    // As long as the new one is equally long, it's the same film.
    if (Number.isFinite(lastDuration) && lastDuration > 0 && pageOfSubs() === SubSettings.pageOf(location.href)) {
      swapWaits = true;
      clearTimeout(swapTimer);
      swapTimer = setTimeout(newVideo, 8000);
      return;
    }
    newVideo();
  }
  let lastDuration = NaN, swapWaits = false, swapTimer = 0;
  function onDuration() {
    const d = video.duration;
    if (!Number.isFinite(d) || d <= 0) return;
    if (swapWaits && Math.abs(d - lastDuration) > 2) return newVideo();
    clearTimeout(swapTimer);
    swapWaits = false;
    lastDuration = d;
  }
  function newVideo() {
    clearTimeout(swapTimer);
    swapWaits = false;
    if (!cues.length) return;
    lastDuration = video ? video.duration : NaN;
    stashed = { cues, file };
    clearSubs(true);
    ensureHost();
    hintEl.classList.add('on');
    // Gone after 8 s; a newer video swap restarts the clock.
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hintEl && hintEl.classList.remove('on'), 8000);
  }
  let hintTimer = 0;

  let restoreTimer = 0;
  function offerRestore(record) {
    const show = el('button', '', t('Show'));
    show.addEventListener('click', () => { hideRestore(); restoreRecord(record, liveVideo()); });
    const close = el('button', '', '×');
    close.title = t('Dismiss');
    close.addEventListener('click', hideRestore);
    const name = el('span', 'name', record.name);
    name.title = record.name;
    restoreEl.replaceChildren(el('span', '', t('Subtitles from last time:')), name, show, close);
    restoreEl.classList.add('on');
    clearTimeout(restoreTimer);
    restoreTimer = setTimeout(hideRestore, 8000);
    position(true);
  }
  function hideRestore() {
    clearTimeout(restoreTimer);
    if (restoreEl) restoreEl.classList.remove('on');
  }

  function restoreStashed() {
    if (!stashed) return;
    cues = stashed.cues;
    file = stashed.file;
    stashed = null;
    putOn = SubSettings.pageOf(location.href);
    hintEl.classList.remove('on');
    afterLoad();
  }

  // ---------- loading ----------

  // The language the loaded subtitles are in, known before anything goes to
  // Google: the site says it (it ends up in the file name, "….cs.vtt",
  // "youtube-….cs"), the file says it ("Language: cs" in a WebVTT header,
  // xml:lang in TTML), or Chrome recognises it on this computer from a sample
  // of the lines. Google's answer to the first translation still corrects it.
  function findOrigLang(name, text, list) {
    langPending = null;
    // Only after a dot and only a language we translate to ("cze" counts as cs): "film.the.srt" is no language.
    const tail = /\.([a-z]{2,3}(?:[-_][a-z0-9]{2,4})?)$/i.exec(name.replace(SubLib.SUB_FILE, ''));
    const known = tail && SubSettings.LANGUAGES.find((l) => SubLib.langMatch(tail[1], l[0]) > 0);
    const fromName = known ? (tail[1].includes('-') || tail[1].includes('_') ? tail[1].replace('_', '-') : known[0]) : '';
    // Just "zh" doesn't say which Chinese: the letters do.
    const zh = /^(?:zh|zho|chi)$/i;
    const said = SubLib.headerLanguage(text) || (tail && zh.test(tail[1]) ? tail[1] : fromName);
    if (said) { origLang = SubLib.zhCode(said, zh.test(said) ? sampleOf(list) : '').toLowerCase(); return; }
    const job = langPending = langOfText(list, 60).then((found) => {
      // Only while these are still the subtitles on screen and Google hasn't answered meanwhile.
      if (found && baseOf().cues === list && !origLang) {
        origLang = found;
        refreshLangs();
      }
      if (langPending === job) langPending = null;
    });
  }
  // Up to 80 lines from all over the file: the first minutes are often only names and music.
  function sampleOf(list) {
    const step = Math.max(1, Math.floor(list.length / 80));
    return SubLib.noTags(list.filter((c, i) => i % step === 0).slice(0, 80)
      .map((c) => SubLib.cleanCaption ? SubLib.cleanCaption(c.text) : c.text).join('\n'));
  }
  // The language Chrome recognises in the lines, on this computer: '' unless at least `least` % of them are in it.
  async function langOfText(list, least) {
    if (!chrome.i18n || !chrome.i18n.detectLanguage) return '';
    const sample = sampleOf(list);
    const r = await chrome.i18n.detectLanguage(sample).catch(() => null);
    const best = r && r.isReliable && r.languages && r.languages[0];
    return best && best.language !== 'und' && best.percentage >= least ? SubLib.zhCode(best.language, sample) : '';
  }
  // The lines themselves are in `to` already, whatever the file's address said or didn't: no Google
  // needed. When the site names another language, that one is believed (Croatian and Bosnian look alike).
  let alreadyIn = null; // { list, lang }: checked last
  async function inLanguage(list, to) {
    if (langPending) await langPending;
    if (origLang && !sameLanguage(origLang, to)) return false;
    if (SubLib.langMatch(await langOfText(list, 80), to) < 2) return false;
    alreadyIn = { list, lang: to };
    return true;
  }

  // asr: YouTube's automatic captions, which the AI can clean up in their own language.
  // made: { lang, model, from: 'queue' | 'saved' } for a file that is already a
  // finished translation (the queue's Show on… or Play of Saved subtitles), so the
  // card over the video says so.
  // The sync offset belongs to the video it was set on: another one starts from 0, unless
  // you want it kept. Other subtitles for the same video keep it.
  let offsetFor = null; // { page, src, dur } of that video
  function offsetHere(v, own) {
    const now = { page: SubSettings.pageOf(location.href), src: v.currentSrc || v.src || '', dur: v.duration };
    const was = offsetFor;
    offsetFor = now;
    if (own || settings.offsetKeep || !settings.offset) return;
    if (was && was.page === now.page && (was.src === now.src || Math.abs(was.dur - now.dur) <= 2)) return;
    setOffset(0);
  }
  function setOffset(ms) {
    settings.offset = SubSettings.clamp('offset', ms);
    SubSettings.save({ offset: settings.offset });
  }
  // The popup shows and changes the offset of the video you're looking at.
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden || !file || settings.offsetKeep) return;
    if ((await SubSettings.load()).offset !== settings.offset && !document.hidden) setOffset(settings.offset);
  });

  function loadBytes(name, b64, encoding, targetVideo, asr, made) {
    const bytes = SubLib.base64ToBytes(b64);
    const { text, encoding: used } = SubLib.decode(bytes, encoding || 'auto');
    const parsed = SubLib.parse(text);
    if (!parsed.length) return { ok: false, error: t('No subtitle lines found in this file.') };
    const v = targetVideo || pickVideo();
    if (!v) return { ok: false, error: t('No video found on this page.') };
    offsetHere(v, offsetGiven);
    const keepOff = autoBusy && redditKeptOff(name); // switched off while this file was on its way
    cues = parsed;
    file = { name, b64, encoding: encoding || 'auto', usedEncoding: used };
    if (typeof asr === 'boolean') file.asr = asr; // missing: not known (a file from the queue)
    if (made && made.model && made.lang) file.made = { lang: made.lang, model: made.model, from: made.from === 'saved' ? 'saved' : 'queue', audio: !!made.audio };
    loadedOn = location.href;
    putOn = SubSettings.pageOf(loadedOn);
    autoLoaded = false;
    siteFile = false;
    siteDismissed = false;
    original = null;
    review = null;
    translations.clear();
    origLang = '';
    findOrigLang(name, text, parsed);
    stashed = null;
    if (hintEl) hintEl.classList.remove('on');
    hideRestore();
    attach(v);
    // They belong to what the video plays now. A reload can restore them before
    // the player has started (YouTube): then what it starts with is no new video.
    lastSrc = v.currentSrc || v.src || '';
    srcPending = !lastSrc;
    afterLoad(keepOff);
    rememberFile();
    notice(t('Loaded {n} lines', { n: parsed.length }) + (settings.offset ? ' · ' + t('Sync: {offset}', { offset: fmtOffset(settings.offset) }) : ''));
    if (file.made) showLangs(6000);
    return { ok: true, count: parsed.length, encoding: used };
  }

  // ---------- Live subtitles (beta) ----------
  // Lines heard from the tab's sound (background.js) go in as ordinary
  // subtitles at the moment they arrive, so pausing or going back shows them
  // again, and they can be downloaded afterwards. A line stays until the next
  // one comes, or a few seconds.
  let liveOn = false;
  // 'live': translated lines while you watch. 'transcribe': in the background,
  // you don't hear the tab; the lines in the spoken language are kept (liveCues,
  // also if the page drops its subtitles) and go to the queue when the video ends.
  let liveMode = 'live';
  let liveCues = [];
  // The episode's address and name when listening started: when the video ends,
  // many sites already went back to the series page, and Play must open this one.
  // name, named: what the video is and the page it started on, when that's
  // known better than the tab's own name and address (see videoName, srcSeen).
  let liveFrom = { page: '', title: '', name: '', named: '' };
  // What plays, as the page describes it to search engines (schema.org, which
  // Prima+ and many video sites carry): "Zrádci – Co jste v díle neviděli – S3E10"
  // instead of "… - epizoda S310 - Co jste v díle neviděli online | prima+".
  // Only in the top page, and only data about this address (a site changing
  // pages without loading may leave the old page's behind).
  function videoName() {
    if (window !== window.top) return '';
    const here = SubSettings.pageOf(location.href).split(/[?#]/)[0].replace(/\/$/, '');
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      let data;
      try { data = JSON.parse(s.textContent); } catch (e) { continue; }
      for (const d of [].concat(data, (data && data['@graph']) || [])) {
        if (!d || !/^(TVEpisode|Episode|Movie|VideoObject|Clip)$/.test([].concat(d['@type'])[0])) continue;
        if (d.url && String(d.url).split(/[?#]/)[0].replace(/\/$/, '') !== here) continue;
        const series = String((d.partOfSeries && d.partOfSeries.name) || '').replace(/\s+/g, ' ').trim();
        let ep = String(d.name || '').replace(/\s+/g, ' ').trim();
        if (!ep) continue;
        // "S310 - Co jste v díle neviděli" in the series "Zrádci – Co jste v díle neviděli": the repeat goes.
        const tail = series.split(/\s[–-]\s/).pop();
        if (series && tail && ep.toLowerCase().includes(tail.toLowerCase()) && !ep.toLowerCase().includes(series.toLowerCase())) {
          ep = ep.replace(new RegExp('\\s*[–-]?\\s*' + tail.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*[–-]?\\s*', 'i'), ' ').trim() || ep;
        }
        // Prima's "S310" is season 3, episode 10: only when the episode number agrees.
        const n = Number(d.episodeNumber);
        const code = /^S(\d+)$/i.exec(ep);
        if (code && n > 0 && code[1].length > String(n).length && code[1].endsWith(String(n).padStart(2, '0'))) {
          ep = 'S' + code[1].slice(0, -String(n).padStart(2, '0').length) + 'E' + n;
        }
        return series && !ep.toLowerCase().includes(series.toLowerCase()) ? series + ' – ' + ep : ep;
      }
    }
    return '';
  }
  // Each video's source, where it started playing, and its name there. Prima+
  // can keep playing an episode after its address went back to the series page
  // (and a transcript started then would be named after the series).
  const srcSeen = new Map();
  document.addEventListener('playing', (e) => {
    const v = e.target;
    const src = v instanceof HTMLVideoElement && (v.currentSrc || v.src);
    if (!src || srcSeen.has(src)) return;
    srcSeen.set(src, { page: location.href, name: videoName() });
    if (srcSeen.size > 30) srcSeen.delete(srcSeen.keys().next().value);
  }, true);
  // Transcribing: the video element listened to, and when the site moved on to
  // another episode (0 = not yet). Anything heard after that isn't this episode.
  let heardVideo = null, liveSwitchAt = 0;
  // Where the video was when the site moved on ({ t, d } in seconds): the
  // element may play the next episode by the time the lines are collected.
  let liveReached = null;
  // Stopped well before the end (a pause left for long, then the page changed,
  // or Stop pressed): "0:56 / 17:21", so the queue shows it isn't the whole video.
  // The video's length, kept with the finished subtitles: on a later visit they
  // come back by themselves on a video exactly as long (checkRestore).
  function liveDurOf() {
    const d = liveReached ? liveReached.d : heardVideo && lengthOf(heardVideo);
    return Number.isFinite(d) && d > 0 ? Math.round(d) : 0;
  }
  function liveShortOf() {
    const r = liveReached || (heardVideo && { t: timeOf(heardVideo), d: lengthOf(heardVideo) });
    if (!r || !Number.isFinite(r.d) || r.d <= 0 || (heardVideo && heardVideo.ended && !liveReached)) return '';
    const left = r.d - r.t;
    return left > 60 && left > r.d * 0.1 ? clock(r.t * 1000) + ' / ' + clock(r.d * 1000) : '';
  }
  // Where the video was at each moment (every 250 ms while listening): a line
  // arrives seconds after it was said, and goes where it was said, also after
  // a pause or a jump in between.
  // livePlayed: it has played since the run began (a pause then is yours, not
  // the browser refusing to start it); livePauseShown: the pause was told.
  let liveTimes = [], liveTimer = 0, livePausedAt = 0, livePauseSent = false, liveShownAt = 0, livePlayed = false, livePauseShown = false, liveAliveAt = 0;
  const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600); const m = Math.floor(s / 60) % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); };
  let liveSound = null; // the player's own sound, when started from the card over the video
  function liveBegin(mode, inPage) {
    // The video in front now (a site may have swapped the element since).
    const v = pickVideo() || (video && video.isConnected && video);
    if (!v) return false;
    restorePending = null;
    clearSubs();
    liveOn = true;
    liveMode = mode === 'transcribe' ? 'transcribe' : 'live';
    liveCues = [];
    // page stays the address now: the site going elsewhere from it ends the run.
    const seen = srcSeen.get(v.currentSrc || v.src);
    const named = seen && seen.page !== location.href && seen.name ? seen : { page: '', name: videoName() };
    liveFrom = { page: location.href, title: document.title, name: named.name, named: named.page };
    heardVideo = v;
    liveSwitchAt = 0;
    liveReached = null;
    file = { name: 'Live.vtt', b64: '', encoding: 'utf-8', usedEncoding: 'utf-8', live: true };
    loadedOn = location.href;
    attach(v);
    visible = true;
    startWatch();
    if (liveMode === 'transcribe') {
      // Only the extension hears the tab now: a muted video would give it silence.
      if (v.muted) v.muted = false;
      if (v.volume < 0.5) v.volume = 1;
      if (v.ended) try { jumpTo(v, 0); } catch (e) { /* the player doesn't allow it */ } // over already: it plays again
      // The whole video, from its first moment, wherever it was (not a live
      // stream, which has no start to go back to). Only once it plays: some
      // players (Prima+'s THEOplayer) load nothing for a jump made while paused
      // and stay stuck; a second jump gets such a stuck one going.
      if (Number.isFinite(lengthOf(v)) && timeOf(v) > 0.5) {
        const toStart = () => {
          if (!liveOn || video !== v) return;
          try { jumpTo(v, 0); } catch (e) { return; } // the player doesn't allow it: from here, then
          setTimeout(() => { if (v.seeking && !v.paused) try { v.currentTime = 0.05; } catch (e) { /* ignore */ } }, 2000);
        };
        if (!v.paused) toStart();
        else v.addEventListener('playing', toStart, { once: true });
      }
      if (inPage) {
        try {
          liveSound = pageSound(v, (block) => send({ target: 'offscreen', type: 'live-pcm', at: Date.now(), b64: pcm64([block]) }));
        } catch (e) { console.warn('Subtitle Overlay: no sound from the player:', e && e.message); send({ type: 'live-stop' }); }
      }
      v.addEventListener('ended', liveEnded);
      v.addEventListener('playing', livePlaying);
      // The browser may refuse to start it without a click on the page (or the
      // site's player stops it): then it says so, and listening goes on as soon
      // as you press Play yourself.
      const nudge = () => {
        if (liveOn && liveMode === 'transcribe' && video === v && v.paused && !v.ended) {
          notice(t('Press Play on the video: the subtitles are made while it plays to the end.'), 15000);
        }
      };
      if (v.paused && !v.ended) v.play().then(() => setTimeout(nudge, 1500), (e) => { console.warn('Subtitle Overlay: the video didn’t start:', e && e.name); nudge(); });
    }
    liveTimes = [];
    livePausedAt = 0;
    livePauseSent = false;
    livePlayed = !v.paused && !v.ended; // already playing when it began: no 'playing' event comes
    livePauseShown = false;
    liveShownAt = liveAliveAt = Date.now();
    clearInterval(liveTimer);
    const note = () => {
      if (!video) return;
      liveTimes.push({ at: Date.now(), t: timeOf(video) * 1000, rate: video.paused || video.seeking ? 0 : video.playbackRate });
      if (liveTimes.length > 720) liveTimes.splice(0, 120); // three minutes
      if (liveMode !== 'transcribe') return;
      // Streaming sites go on to the next episode by themselves, often during
      // the end credits, so the video never "ends": the page's address changing
      // (or the player being replaced) ends this one, and it goes to the queue.
      if (!liveSwitchAt && (SubSettings.pageOf(location.href) !== SubSettings.pageOf(liveFrom.page) || !heardVideo.isConnected)) {
        liveSwitchAt = Date.now();
        liveReached = { t: timeOf(heardVideo), d: lengthOf(heardVideo) };
        notice(t('The site went on to another video, so it was stopped. The subtitles made so far go to the translation queue.'), 8000);
        send({ type: 'live-finish' });
        holdStill();
        return;
      }
      if (liveSwitchAt) return;
      // A sign of life for the extension's background, paused or not: Chrome
      // puts it to sleep after half a minute without one (no sound, no lines).
      if (Date.now() - liveAliveAt > 20000) { liveAliveAt = Date.now(); send({ type: 'live-alive' }); }
      const paused = video.paused && !video.ended;
      // Paused by you (or the site) after it played: nothing is lost, Play goes
      // on from there. Said a moment after the pause (not for a quick one), then
      // every 20 s with the rest below. Stopped for a minute: a notification too, once per stop.
      const pauseText = t('Paused. Press Play when you like: transcribing goes on from here, and the subtitles made so far are kept. Just keep this tab open.');
      const pauseNote = () => notice(pauseText, 15000);
      if (paused) {
        if (!livePausedAt) livePausedAt = Date.now();
        if (livePlayed && !livePauseShown && Date.now() - livePausedAt > 1500) { livePauseShown = true; liveShownAt = Date.now(); pauseNote(); }
        if (!livePauseSent && Date.now() - livePausedAt > 60000) {
          livePauseSent = true;
          send({ type: 'live-paused', time: clock(timeOf(video) * 1000) });
        }
      } else {
        // Playing again: the pause message goes at once (it would stay up 15 s).
        if (livePauseShown && toastEl && toastEl.textContent === pauseText) { clearTimeout(toastTimer); toastEl.classList.remove('on'); }
        livePausedAt = 0; livePauseSent = livePauseShown = false;
      }
      if (Date.now() - liveShownAt > 20000) {
        liveShownAt = Date.now();
        const total = Number.isFinite(lengthOf(video)) ? ' / ' + clock(lengthOf(video) * 1000) : '';
        if (paused && livePlayed) pauseNote();
        else if (paused) notice(t('Press Play on the video: the subtitles are made while it plays to the end.'), 15000);
        else if (!(noSubsUp && noSubsUp.step === 'whole')) notice(t('Transcribing in the background: {time} · {n} lines', { time: clock(timeOf(video) * 1000) + total, n: liveCues.length }), 6000);
      }
    };
    note();
    liveTimer = setInterval(note, 250);
    return true;
  }
  // The next episode isn't wanted: it stays paused (it would play on for
  // nothing, and be heard again once the extension stops listening). The site
  // may start it a moment later, so it's paused again for a few seconds.
  function holdStill() {
    const until = Date.now() + 6000;
    const stop = () => {
      for (const v of findVideos()) if (!v.paused) v.pause();
      if (Date.now() < until) setTimeout(stop, 400);
    };
    stop();
  }
  // From the video itself, not the 250 ms check: in a background tab Chrome
  // runs that check only once a second, and a short play could slip by it.
  function livePlaying() { livePlayed = true; }
  function liveEnded() {
    if (liveOn && liveMode === 'transcribe') { send({ type: 'live-finish' }); holdStill(); }
  }
  function liveEnd() {
    liveOn = false;
    if (liveSound) liveSound.stop();
    liveSound = null;
    clearInterval(liveTimer);
    liveTimer = 0;
    if (video) { video.removeEventListener('ended', liveEnded); video.removeEventListener('playing', livePlaying); }
  }
  // The page is reloaded or left while the tab is listened to: Chrome would keep
  // the tab silent on the next page too, with nothing there to say why. Only the
  // top page says so: a frame that goes (an ad's) doesn't end it.
  let tabHeard = false;
  window.addEventListener('pagehide', () => {
    const mine = !!liveSound; // the player in this frame is the one listened to
    if (liveOn) liveEnd();
    endTrial();
    if (tabHeard && (mine || window === window.top)) { tabHeard = false; send({ type: 'live-gone' }); }
  });
  // The video's time (ms) at a moment of this computer's clock.
  function videoTimeAt(at) {
    let s = liveTimes[0];
    for (const x of liveTimes) { if (x.at > at) break; s = x; }
    if (!s) return timeOf(video) * 1000;
    return s.t + Math.max(0, at - s.at) * s.rate;
  }
  // A sentence too long for a subtitle (two lines of about 42 characters) is
  // cut at a sentence end, else a comma, else a space near the middle; each
  // piece gets a share of the time by its length.
  const LINE_MAX = 84;
  function splitLong(text, start, end) {
    const pieces = [];
    const cutOne = (s) => {
      if (s.length <= LINE_MAX) return pieces.push(s);
      const mid = s.length / 2;
      let best = -1;
      for (const re of [/[.!?…]["»”]?\s/g, /[,;:–]\s/g, /\s/g]) {
        for (const m of s.matchAll(re)) {
          const at = m.index + m[0].length;
          if (at > 10 && at < s.length - 10 && (best < 0 || Math.abs(at - mid) < Math.abs(best - mid))) best = at;
        }
        if (best > 0) break;
      }
      if (best < 0) return pieces.push(s);
      cutOne(s.slice(0, best).trim());
      cutOne(s.slice(best).trim());
    };
    cutOne(text.trim());
    const chars = pieces.reduce((n, p) => n + p.length, 0) || 1;
    let at = start;
    return pieces.map((p) => {
      const from = at;
      at += ((end - start) * p.length) / chars;
      return { start: Math.round(from), end: Math.round(at), text: p };
    });
  }
  // Whisper often gives a short line almost no time (one episode: 186 lines under
  // 1.2 s, many exactly the 1 s minimum), so it flashes by unread. Before the
  // lines go to the queue, each stays up long enough to read (1.5 s, or 1 s per
  // 17 characters, at most 6 s), but never into the next line. Never shortened.
  function readable(list) {
    return list.map((c, i) => {
      const next = list[i + 1];
      const want = c.start + Math.min(6000, Math.max(1500, (String(c.text || '').length / 17) * 1000));
      const end = Math.max(c.end, Math.min(want, next ? next.start - 80 : want));
      return end === c.end ? c : Object.assign({}, c, { end });
    });
  }
  // One piece of sound, as background.js sends it: parts [{ text, from, to }]
  // in ms after saidAt (this computer's clock) by Whisper's own timestamps.
  let livePid = 0; // each part from background.js; its cues share it, for a new language
  function liveLine(msg) {
    // After the site moved on, nothing starts over: lines said before the switch
    // still arrive (Whisper is a little behind) and are kept for the queue,
    // without showing them over the next episode, which may have its own subtitles.
    if (!liveSwitchAt && (!liveOn || !file || !file.live) && (msg.inPage || !liveBegin(msg.mode))) return;
    if (!liveOn || !video) return;
    const now = timeOf(video) * 1000 - settings.offset;
    const parts = msg.parts || [];
    // Whisper heard almost nothing over a long loud stretch (people talk two or
    // three words a second): music or a jingle, where it tends to make up a
    // title or "The End". Marked, so the AI fix can drop it.
    const words = parts.reduce((n, p) => n + p.text.split(/\s+/).filter(Boolean).length, 0);
    const fewWords = msg.ms >= 4000 && words / (msg.ms / 1000) < 0.5;
    // With the speech detector's share (offscreen.js): doubtful when under a third
    // of the line's time was talking, whatever the word count; otherwise the guess above.
    const doubtOf = (p) => (typeof p.speech === 'number' ? p.speech < 0.3 : fewWords);
    let list = liveCues.slice();
    parts.forEach((p, i) => {
      if (liveSwitchAt && msg.saidAt + p.from >= liveSwitchAt) return; // said in the next episode
      const a = Math.max(0, videoTimeAt(msg.saidAt + p.from) - settings.offset);
      let b = Math.max(a + 1000, videoTimeAt(msg.saidAt + p.to) - settings.offset); // at least a second on screen
      // Live: the last line arrived after it was said, so it also shows for a moment now.
      if (liveMode === 'live' && i === parts.length - 1 && now >= a && now < a + 60000) b = Math.max(b, now + 2500);
      const pid = ++livePid;
      for (const c of splitLong(p.text, a, b).map((x) => Object.assign(x, { pid, orig: p.orig || p.text }, doubtOf(p) ? { doubt: true } : {}, typeof p.speech === 'number' ? { speech: p.speech } : {}))) {
        // Heard again after going back: the new line replaces what was there.
        list = list.filter((x) => x.start < c.start || x.start >= c.end)
          .map((x) => (x.start < c.start && x.end > c.start ? Object.assign({}, x, { end: c.start }) : x));
        list.push(c);
        list.sort((x, y) => x.start - y.start);
      }
    });
    if (liveSwitchAt) liveCues = list;
    else liveShow(list);
  }
  function liveShow(list) {
    liveCues = list;
    cues = list.slice();
    file.b64 = SubLib.bytesToBase64(new TextEncoder().encode(SubLib.toVTT(cues)));
    lastKey = '';
    position(true);
    render(true);
    kick();
    send({ type: 'subs-state', has: true });
  }
  // Another language chosen while live: the lines already shown come again in
  // it (new ones already arrive in it). Each part keeps its time on the video.
  async function liveRelanguage(to) {
    const groups = new Map(); // pid -> { orig, start, end }
    for (const c of liveCues) {
      const g = groups.get(c.pid);
      if (g) { g.start = Math.min(g.start, c.start); g.end = Math.max(g.end, c.end); }
      else groups.set(c.pid, { orig: c.orig || c.text, start: c.start, end: c.end });
    }
    if (!groups.size) return;
    notice(t('Translating the lines so far: {lang}', { lang: SubSettings.languageName(to) }), 4000);
    const ids = [...groups.keys()];
    const res = await chrome.runtime.sendMessage({ type: 'live-retranslate', texts: ids.map((id) => groups.get(id).orig) }).catch(() => null);
    if (!res || !res.ok || res.to !== to || !liveOn) return;
    let list = liveCues;
    ids.forEach((id, i) => {
      const g = groups.get(id);
      if (!res.texts[i] || !list.some((c) => c.pid === id)) return;
      list = list.filter((c) => c.pid !== id).concat(splitLong(res.texts[i], g.start, g.end).map((x) => Object.assign(x, { pid: id, orig: g.orig })));
    });
    liveShow(list.sort((x, y) => x.start - y.start));
  }

  // Hiding everything at once (Alt + S, YouTube's CC button) remembers which
  // languages were on, so showing again brings back exactly those. A language
  // switched off in the panel over the video stays off.
  // Is any of ours switched on? The second ones only count while dual subtitles are on.
  const anyOn = () => visible || (dualVisible && !!secondLanguage());
  function hideAll() {
    if (visible || dualVisible) shownBefore = { visible, dualVisible };
    visible = dualVisible = false;
  }
  function showAll() {
    const was = shownBefore;
    shownBefore = null;
    if (was && (was.visible || was.dualVisible)) ({ visible, dualVisible } = was);
    else visible = dualVisible = true;
    if (!anyOn()) visible = true; // only the second ones were on, and there are none now
    ensureSecond(); // not translated while it was off
  }

  // Languages switched off over the video in the record restoreRecord is
  // loading, for afterLoad: { main, second }.
  let offAfterLoad = null;
  // The same for every video: the languages you last switched on or off over
  // a video ({ main, second }), so with only Czech wanted, the next video comes
  // with only Czech too. A page's own record (a reload) still wins.
  let langsOff = null;
  chrome.storage.local.get('langsOff').then((v) => { langsOff = v.langsOff || null; }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.langsOff) langsOff = changes.langsOff.newValue || null;
  });

  // Kept for the next videos too. With everything hidden, the languages that
  // come back with it count: a new video always shows something.
  function saveLangsOff() {
    const sw = shownBefore || { visible, dualVisible };
    if (!sw.visible && !sw.dualVisible) return;
    langsOff = { main: !sw.visible, second: !sw.dualVisible };
    chrome.storage.local.set({ langsOff }).catch(() => {});
  }

  // The main ones are off because of that, on a video you haven't touched: they show
  // after all when it turns out to have no second ones (render).
  let mainOffHabit = false;
  function afterLoad(keepOff) {
    mainOffHabit = !offAfterLoad && !keepOff;
    const off = offAfterLoad || (cues.length && !shownBefore && langsOff && (langsOff.main || langsOff.second) && settings.dual ? langsOff : null);
    offAfterLoad = null;
    if (keepOff) {
      // Nothing shows until you switch them back on.
    } else if (off) {
      // Switched off before a reload: they stay off (the main one only while there are second ones to switch it back on).
      shownBefore = null;
      visible = !(off.main && settings.dual);
      dualVisible = !off.second;
    } else {
      // The subtitles just loaded always show; the second ones keep their switch
      // (YouTube may download the same captions again when CC goes back on).
      if (!visible && !dualVisible) showAll();
      visible = true;
    }
    lastKey = '';
    startWatch();
    enableMouse(true);
    position(true);
    render(true);
    kick();
    ensureSecond();
    refreshLangs(); // a card up shows these subtitles now
    send({ type: 'subs-state', has: true });
  }

  function clearSubs(keepStash) {
    hideSiteSubs(false);
    stopSiteWatch();
    autoLoaded = false;
    siteFile = false;
    cues = [];
    file = null;
    original = null;
    translations.clear();
    origLang = '';
    if (!keepStash) stashed = null;
    lastKey = '';
    if (subsEl) subsEl.replaceChildren();
    if (dualEl) dualEl.replaceChildren();
    enableMouse(!!offered);
    if (fsBtn) fsBtn.classList.remove('on');
    hideLangs();
    send({ type: 'subs-state', has: false });
  }

  // The last subtitles of this exact page: after a reload they come back at
  // once; on a later visit a card offers them once you watch the video (in
  // automatic mode they come back by themselves: YouTube at once, other sites
  // on a video of the same length).
  let restorePending = null; // { record, ask: false | true | 'length', since, page }
  async function checkRestore() {
    try {
      const record = await memRecord();
      if (!record) return;
      let ask = true;
      try { ask = !(await chrome.storage.session.get(pageKey()))[pageKey()]; } catch (e) { /* treat as a new visit */ }
      // In automatic mode a YouTube video's subtitles come back by themselves:
      // its address names the video (a feed's address doesn't, so there they're offered).
      // Other sites' addresses may show another episode or a trailer first, so
      // there they come back by themselves only on a video exactly as long as
      // the one they were on ('length': tryRestore); records saved before the
      // length was kept are still offered.
      if (ask) {
        await prefsReady;
        // Subtitles made from the audio always come back by themselves: you waited
        // for them, and the video has no others (Remove in the popup drops them).
        const audio = fromAudio({ file: record.original || record });
        // So do those asked for from YouTube's menu (youtube-menu.js).
        if (prefs.autoTranslate || audio || record.show) ask = SubSettings.youTubeId(location.href) ? false : (record.dur > 0 ? 'length' : true);
      }
      restorePending = { record, ask, since: Date.now(), page: location.href };
      startWatch();
      tryRestore();
    } catch (e) { /* no storage access */ }
  }
  function samePlace(a, b) {
    try {
      const x = new URL(a), y = new URL(b);
      return x.origin + x.pathname === y.origin + y.pathname && SubSettings.youTubeId(a) === SubSettings.youTubeId(b);
    } catch (e) { return a === b; }
  }
  function tryRestore() {
    if (!restorePending) return;
    if (cues.length || liveOn) { restorePending = null; return; } // something else loaded first
    if (onReddit) {
      // Saved in a feed: only for the video they name, never for whichever one plays now.
      const { record } = restorePending, name = (record.original || record).name;
      if (redditFile(name) ? notRedditOf(name, watched() || pickVideo()) : !location.pathname.includes('/comments/')) { restorePending = null; return; }
    }
    // The site went to another page before its video came (Prima+ opens an
    // episode from the series page without loading a new page): those were the
    // other page's subtitles. This page's own are looked up instead. Only the
    // path counts (and YouTube's video): a site that just adds "?t=…" or a
    // tracking tag to the address is still on the same video.
    if (!samePlace(restorePending.page, location.href)) {
      restorePending = null;
      checkRestore();
      return;
    }
    if (restorePending.ask === 'length') {
      const v = watched();
      if (!v) return;
      const { record } = restorePending;
      // Not this video (or an ad still plays): wait, and offer them after a minute.
      if (!(Math.abs(lengthOf(v) - record.dur) <= 3)) {
        if (Date.now() - restorePending.since > 60000) restorePending.ask = true;
        return;
      }
      restorePending = null;
      const back = restoreRecord(record, v);
      if (!back || !back.ok) return;
      autoLoaded = true; // the site's own file, if it comes, may still replace them (autoShow)
      const ai = record.ai && record.ai.model;
      notice(t('Subtitles from last time:') + ' ' + (record.translatedTo ? SubSettings.languageName(record.translatedTo) : record.name) + (ai ? ' · ' + shownModel(ai) : ''), 4000);
      if (aiReady() || ai || record.made) showLangs();
      return;
    }
    if (restorePending.ask) {
      const v = watched();
      if (!v) return;
      const { record } = restorePending;
      restorePending = null;
      attach(v);
      ensureHost();
      offerRestore(record);
      return;
    }
    const v = pickVideo();
    if (!v) return;
    const f = restorePending.record;
    restorePending = null;
    restoreRecord(f, v);
  }

  function restoreRecord(f, v) {
    // Its own offset comes back with it, unless one is kept for all videos.
    offsetGiven = typeof f.offset === 'number' && !settings.offsetKeep;
    if (offsetGiven && f.offset !== settings.offset) setOffset(f.offset);
    try { return bringBack(f, v); } finally { offsetGiven = false; }
  }
  let offsetGiven = false; // while a saved record with its own offset is being loaded
  function bringBack(f, v) {
    if (f.show) shownFor = SubSettings.pageOf(location.href);
    offAfterLoad = f.off || null;
    if (!f.original) {
      const r = loadBytes(f.name, f.b64, f.encoding, v, f.asr, f.made);
      offAfterLoad = null;
      siteFile = r.ok;
      if (r.ok && restoreSecond(f)) resumeShown();
      return r;
    }
    // A translation was showing: bring back the original, then the saved translation (no new request).
    const r = loadBytes(f.original.name, f.original.b64, f.original.encoding, v, f.original.asr);
    offAfterLoad = null;
    siteFile = r.ok;
    if (r.ok && f.origLang) origLang = f.origLang;
    if (!r.ok) return r;
    const list = savedList(f.b64, f.ai);
    if (f.native) nativeSite.set(list, f.native);
    if (f.clean) cleaned.add(list);
    startReview(typeof f.lib === 'string' ? f.lib : '');
    showTranslation(f.translatedTo, list, true);
    restoreSecond(f);
    resumeShown();
    return r;
  }
  // ---------- lines the AI removed from a transcript ----------
  // A transcript played from the queue or Saved subtitles knows its saved copy
  // (lib:…), where the lines the AI removed as never said are kept. The card over
  // the video says how many, with a button to the queue page's list of them, and
  // a line put back there shows here at once.
  let review = null; // { key, base, count }: base = the original file it belongs to
  // Started just before showTranslation sets the original: the first look ties it to that one.
  function reviewOn() {
    if (!review || !original) return false;
    if (!review.base) review.base = original.file;
    return review.base === original.file;
  }
  function startReview(key) {
    review = key ? { key, base: null, count: 0 } : null;
    if (!review) return;
    const r = review;
    chrome.storage.local.get(key).then((got) => { if (review === r) { r.count = cutCount(got[key]); refreshLangs(); } }, () => {});
  }
  const cutCount = (item) => (item && Array.isArray(item.heard) ? item.heard.filter((h) => h.cut).length : 0);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !review || !changes[review.key] || !reviewOn()) return;
    const item = changes[review.key].newValue;
    if (!item) { review = null; refreshLangs(); return; }
    review.count = cutCount(item);
    // Put back or taken out again in the queue page: the lines on screen follow.
    if (item.orig && item.srt && file.translatedTo === item.lang) {
      const list = SubLib.parse(item.srt), orig = SubLib.parse(item.orig);
      if (list.length && list.length === orig.length) {
        const old = aiState.get(translations.get(item.lang));
        if (old) aiState.set(list, Object.assign({}, old, { done: list.length, total: list.length, chunks: new Set(list.map((c, i) => i - (i % AI_CHUNK))) }));
        original.cues = orig;
        const showing = cues === translations.get(item.lang);
        translations.set(item.lang, list);
        if (showing) showTranslation(item.lang, list, true);
        else { lastKey = ''; render(true); rememberFile(); }
      }
    }
    refreshLangs();
  });
  function reviewRow() {
    const row = el('div', 'ai');
    const foot = el('div', 'ai-foot stack');
    foot.append(el('div', 'ai-note', t('AI removed {n} lines as not said', { n: review.count })));
    const acts = el('div', 'ai-acts');
    const b = el('button', 'ai-act', t('Review') + ' ↗');
    b.title = t('Opens the list of removed lines, where you can put any of them back.');
    b.addEventListener('click', (e) => { e.stopPropagation(); send({ type: 'open-queue', review: review.key }); });
    acts.append(b);
    foot.append(acts);
    row.append(foot);
    return row;
  }

  // Saved lines and how far the AI pass got with them.
  function savedList(b64, ai) {
    const list = SubLib.parse(SubLib.decode(SubLib.base64ToBytes(b64), 'utf-8').text);
    if (ai && ai.model) {
      aiState.set(list, { model: ai.model, done: Math.min(ai.done, list.length), total: list.length,
        chunks: new Set(ai.chunks), running: false, error: '', stopped: !!ai.stopped, ms: ai.ms || 0, kept: ai.kept || 0, shared: ai.shared || null });
    }
    return list;
  }
  // The second language, if saved within the last day. True when it came back.
  function restoreSecond(f) {
    const s = f.second;
    if (!s || !(Date.now() - s.t < SECOND_KEEP)) return false;
    const list = savedList(s.b64, s.ai);
    if (list.length !== baseOf().cues.length) return false;
    translations.set(s.lang, list);
    lastKey = '';
    position(true);
    render(true);
    return true;
  }

  // ---------- the site's own subtitles ----------

  // While our subtitles show, the site's own ones are hidden so they don't
  // double up: the browser's built-in caption layer always, plus the caption
  // layers of common web players. A player that draws captions some other way
  // keeps them; then you switch them off in the player.
  const SITE_SUBS_CSS = `
    video::-webkit-media-text-track-container { display: none !important; }
    .vjs-text-track-display, .shaka-text-container, .jw-captions, .jw-text-track-container,
    .bmpui-ui-subtitle-overlay, .theoplayer-texttracks, .fp-captions, .plyr__captions,
    .mejs__captions-layer, .dash-captions-container, .ytp-caption-window-container,
    .ytp-caption-window-container .caption-window, .ytp-caption-segment,
    .player-timedtext, .atvwebplayersdk-captions-overlay { visibility: hidden !important; }`;
  let siteStyle = null;
  let hiddenTracks = [];

  // The site's own subtitles stay hidden whenever we have subtitles loaded,
  // even with both of our languages switched off (Alt + S): you see the
  // site's own ones only with the extension turned off on that site.
  function syncSiteSubs() {
    // Ours don't show on YouTube's small players (position), so its own ones may.
    const want = !off && cues.length > 0 && !smallPlayer(video);
    if (siteStyle && !siteStyle.isConnected) siteStyle = null; // the page took it out
    if (want === !!siteStyle) return;
    hideSiteSubs(want);
    if (onDisney) hideDisneySubs();
    if (!want) stopSiteWatch();
  }

  function hideSiteSubs(on) {
    if (on && cues.length) {
      if (!siteStyle) {
        siteStyle = document.createElement('style');
        siteStyle.textContent = SITE_SUBS_CSS;
        (document.head || document.documentElement).append(siteStyle);
      }
      // Tracks the browser draws itself: "hidden" still loads their lines (players keep working).
      // (In Reddit's feed the other videos keep theirs.)
      for (const v of onReddit && video ? [video] : findVideos()) {
        for (const t of v.textTracks) if (t.mode === 'showing') { t.mode = 'hidden'; hiddenTracks.push(t); }
      }
    } else {
      if (siteStyle) siteStyle.remove();
      siteStyle = null;
      for (const t of hiddenTracks) if (t.mode === 'hidden') t.mode = 'showing';
      hiddenTracks = [];
    }
  }

  // Players that draw subtitles with their own code (Prima+ and many others).
  // The site shows the very file we caught, so we know its current line. The
  // first time that text shows up next to the video, its box is hidden and,
  // when the box has class names, a style rule hides every later box like it,
  // so new lines never paint. A watcher on the player also catches a new line
  // before the browser draws it. If something still shows (we couldn't hide
  // it), a note asks you to switch the site's subtitles off in its player.
  let siteTimer = 0;
  let siteSeen = false;      // the site's line is on screen right now
  let siteDismissed = false; // you closed the note (until the next file)
  let siteObs = null;        // watches the player for new caption lines
  let sitePlayer = null;     // the element it watches
  const siteRules = new Map(); // document or shadow root -> <style> with the hide rules
  const siteMarked = new Set(); // boxes hidden directly
  const squash = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

  // The nearest ancestor of the video that is about as big as the video.
  function playerOf(v) {
    const vr = v.getBoundingClientRect();
    // On Reddit out of a web component too: its captions may be drawn beside it.
    const up = (n) => n.parentElement || (onReddit && n.getRootNode() instanceof ShadowRoot ? n.getRootNode().host : null);
    let player = up(v);
    for (let i = 0; i < 6 && player && up(player); i++) {
      const r = up(player).getBoundingClientRect();
      if (r.width > vr.width * 1.3 || r.height > vr.height * 1.6) break;
      player = up(player);
    }
    return player;
  }

  // YouTube's player keeps its captions in known boxes, hidden by
  // SITE_SUBS_CSS. Searching its text as well never finds anything (the
  // boxes are hidden) and on every change in the player, so it only cost
  // time: up to 86 ms at once while the page scrolled.
  const knownPlayer = () => !!(video && video.closest && video.closest('.html5-video-player'));

  function startSiteWatch() {
    if (siteObs || !video || knownPlayer()) return;
    const player = sitePlayer = playerOf(video);
    if (!player) return;
    // Mutation callbacks run before the next paint, so a line hidden here never shows.
    siteObs = new MutationObserver(checkSiteText);
    watchedRoots = new WeakSet(); // the last watcher is gone: parts of the player it knew are watched anew
    siteObs.observe(player, SITE_WATCH);
  }
  // Text changes, new elements, and boxes shown by switching a class or style.
  const SITE_WATCH = { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] };
  let watchedRoots = new WeakSet(); // shadow roots inside the player already watched
  const siteHiddenLog = []; // what was hidden, shown in the popup

  function stopSiteWatch() {
    if (siteObs) siteObs.disconnect();
    siteObs = sitePlayer = null;
    for (const st of siteRules.values()) st.remove();
    siteRules.clear();
    for (const el of siteMarked) el.style.removeProperty('visibility');
    siteMarked.clear();
    siteHiddenLog.length = 0;
    setSiteNote(false);
  }

  // A class selector for a caption box, without state classes that come and go.
  function boxSelector(el) {
    const cls = [...el.classList].filter((c) => !/^(is-|has-)?(active|visible|show(n|ing)?|hidden|on|off|open|in|out|enter|leave|fade.*)$/i.test(c)
      && !/[-_]\d+$/.test(c)); // numbered per line ("line-17"): would never match the next one
    return cls.length ? el.localName + cls.map((c) => '.' + CSS.escape(c)).join('') : '';
  }

  function hideBox(box) {
    box.style.setProperty('visibility', 'hidden', 'important');
    siteMarked.add(box);
    let sel = boxSelector(box);
    // No class of its own: name it through its parent, if the parent holds no controls.
    const p = box.parentElement;
    if (!sel && p && !p.querySelector('button, input, select, [role=slider]')) {
      const ps = boxSelector(p);
      if (ps) sel = ps + ' > ' + box.localName;
    }
    const label = (sel || box.localName + ' (no class)') + (box.getRootNode() instanceof ShadowRoot ? ' in shadow DOM' : '');
    if (!siteHiddenLog.includes(label)) siteHiddenLog.push(label);
    if (!sel) return;
    const root = box.getRootNode();
    let st = siteRules.get(root);
    if (!st) {
      st = document.createElement('style');
      siteRules.set(root, st);
      (root instanceof ShadowRoot ? root : (document.head || document.documentElement)).append(st);
    }
    const rule = sel + ' { visibility: hidden !important; }';
    if (!st.textContent.includes(rule)) st.textContent += rule + '\n';
  }

  function checkSiteText() {
    if (!video || !cues.length || !siteStyle || knownPlayer()) return setSiteNote(false);
    if (onReddit) hideRedditCaptions();
    const source = original ? original.cues : cues;
    // The site's own timing, without our sync offset; also the line just
    // starting, since the site may switch a moment before our clock says so.
    const t = timeOf(video) * 1000;
    const idx = [...new Set(activeAt(t, source).concat(activeAt(t + 700, source)))];
    if (!idx.length) return; // nothing to compare between lines: keep the note as it is
    const player = sitePlayer || playerOf(video); // measured once per video, not on every change
    if (!player) return;
    let visible = false;
    for (const i of idx) {
      // Every line, clean: some players (ARD) draw each line in a box of its own. The start
      // of a line is enough to recognise it, and short enough to survive the site's own line breaks.
      const needles = SubLib.toRuns(source[i].text).map((r) => r.text).join('').split('\n')
        .map((l) => squash(l).slice(0, 40)).filter((l) => l.length >= 4); // shorter: can't be sure it is a caption ("Ano.")
      if (!needles.length) continue;
      for (const el of textHolders(player, needles)) {
        // Hide it even while it is still invisible: players fade lines in or
        // reveal them by a class change a moment later.
        if (getComputedStyle(el).visibility === 'hidden') continue;
        // Climb a little while the parent holds nothing but this caption (so a
        // background box goes too), never up to anything with controls in it.
        let box = el;
        for (let k = 0; k < 3; k++) {
          const p = box.parentElement;
          if (!p || p === player || p.contains(video) || (host && p.contains(host))) break;
          if (squash(p.textContent) !== squash(box.textContent)) break;
          if (p.querySelector('button, input, select, a[href], [role=button], [role=slider], [tabindex]')) break;
          box = p;
        }
        hideBox(box);
        if (el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden') visible = true;
      }
    }
    setSiteNote(visible);
  }

  // Reddit's own captions, found by what their box is called: also when they say something
  // else than ours (another wording, or lines joined differently).
  function hideRedditCaptions() {
    const player = sitePlayer || playerOf(video);
    if (!player) return;
    const controls = 'button, input, select, a[href], video, [role=button], [role=slider], [role=menu]';
    const r = video.getBoundingClientRect();
    for (const el of deepElements(player)) {
      if (el === host || !/caption|subtitle|\bcues?\b|text-?track/i.test([el.localName, el.id, el.getAttribute('class'), el.getAttribute('part'), el.getAttribute('data-testid'), el.getAttribute('data-part')].join(' '))) continue;
      const text = (el.textContent || '') + (el.shadowRoot ? [...el.shadowRoot.children].filter((c) => c.localName !== 'style').map((c) => c.textContent).join('') : '');
      if (!text.trim() || el.closest('button, a, [role=button], [role=menu]') || el.querySelector(controls)
        || (el.shadowRoot && el.shadowRoot.querySelector(controls)) || containsDeep(el, video) || (host && containsDeep(el, host))) continue;
      const b = el.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
      if (x > r.left && x < r.right && y > r.top && y < r.bottom && getComputedStyle(el).visibility !== 'hidden') hideBox(el);
    }
  }

  // Everything inside the player, also in open shadow roots, which get watched as well.
  function deepElements(player) {
    const out = [];
    const walk = (node) => {
      for (const el of node.querySelectorAll('*')) { if (el.shadowRoot) inside(el.shadowRoot); out.push(el); }
    };
    const inside = (root) => {
      if (siteObs && !watchedRoots.has(root)) { watchedRoots.add(root); siteObs.observe(root, SITE_WATCH); }
      walk(root);
    };
    if (onReddit && player.shadowRoot) inside(player.shadowRoot);
    walk(player);
    return out;
  }

  function setSiteNote(on) {
    siteSeen = on;
    if (!siteNoteEl) return;
    siteNoteEl.classList.toggle('on', on && !siteDismissed);
  }

  // Smallest elements whose text contains one of the needles, also inside open shadow roots.
  function textHolders(root, needles) {
    const out = [];
    // Changes inside a web component don't reach the player's watcher: deepElements watches those too.
    for (const el of deepElements(root)) {
      if (el === host || el === video) continue;
      if (el.childElementCount > 8) continue;
      const text = squash(el.textContent);
      const held = needles.filter((n) => text.includes(n));
      if (!held.length) continue;
      const inside = [...el.children].map((c) => squash(c.textContent));
      if (held.every((n) => inside.some((c) => c.includes(n)))) continue; // its children hold them more tightly
      out.push(el);
    }
    return out.slice(0, 4 * needles.length);
  }


  // ---------- translation ----------

  // Lines travel as HTML so <i>/<b> and line breaks survive the round trip.
  const toHtml = (raw) => SubLib.cleanText(raw).replace(/\n/g, '<br>');
  const fromHtml = (html) => String(html || '')
    .replace(/\s*<br\s*\/?>\s*/gi, '\n')
    .replace(/(<\/(?:i|b|u)>)\s+([.,!?;:\u2026])/g, '$1$2') // Google adds a space before punctuation after a tag
    .trim();

  // The name of the captions for the deaf automatic mode loaded (autoShow), or ''.
  let sdhFile = '';

  // The untranslated file and its lines: what every translation starts from.
  const baseOf = () => original || { file, cues };

  // Translates the original lines into `to` with Google (cached per language).
  // The AI never starts here: only the Improve button starts it. Resolves
  // { ok, list } or { ok: false, error }.
  async function fetchTranslation(to, quiet) {
    const base = baseOf();
    const cached = translations.get(to);
    if (cached) return { ok: true, list: cached };
    // The site has subtitles in that language itself (Netflix, YouTube, Disney+…):
    // those are used as they are. Nothing to translate, and people wrote them.
    // Not for captions for the deaf from another language: the site's own in
    // this one have no sound labels (those for the deaf would have been picked).
    const own = sdhFile && base.file && base.file.name === sdhFile ? null : await siteTrack(to);
    if (baseOf().file !== base.file) return { ok: false, error: t('Other subtitles were loaded meanwhile.') };
    if (translations.has(to)) return { ok: true, list: translations.get(to) };
    if (own) {
      nativeSite.set(own.list, own.site);
      translations.set(to, own.list);
      countOwn();
      if (!quiet) notice(t('Subtitles from {site}: {lang}', { site: own.site, lang: SubSettings.languageName(to) }), 4000);
      return { ok: true, list: own.list };
    }
    // Translated and improved before on this computer (Saved subtitles): used
    // as it is, the model's work isn't done again and Google isn't asked.
    const kept = await keptTranslation(base, to);
    if (baseOf().file !== base.file) return { ok: false, error: t('Other subtitles were loaded meanwhile.') };
    if (translations.has(to)) return { ok: true, list: translations.get(to) };
    if (kept) {
      translations.set(to, kept);
      countOwn();
      return { ok: true, list: kept };
    }
    // Shared by someone else: asked at the same time as Google, so Google's lines never wait for it long.
    const lookup = sharedTranslation(base, to);
    if (!quiet) notice(t('Translating {n} lines to {lang}…', { n: base.cues.length, lang: SubSettings.languageName(to) }), 15000);
    const res = await chrome.runtime.sendMessage({ type: 'translate', to, texts: base.cues.map((c) => toHtml(c.text)) })
      .catch((e) => ({ ok: false, error: e.message }));
    if (!res || !res.ok) {
      toast(t('Translation didn’t work'));
      noteFail(res);
      return { ok: false, error: res ? res.error : t('Translation failed.') };
    }
    noteWorked(true);
    if (baseOf().file !== base.file) return { ok: false, error: t('Other subtitles were loaded meanwhile.') };
    // Brought back meanwhile (a reload restores a saved one, with the AI's lines): that one stays.
    if (translations.has(to)) return { ok: true, list: translations.get(to) };
    if (res.detected) origLang = res.detected;
    const list = base.cues.map((c, i) => ({ start: c.start, end: c.end, text: fromHtml(res.texts[i]) || c.text }));
    translations.set(to, list);
    // For the rating card in the popup: background.js counts each page once.
    chrome.runtime.sendMessage({ type: 'count-video', page: pageOfSubs(), lines: list.length }).catch(() => {});
    // A shared copy found in time is offered (or used at once with "Use shared automatically");
    // one that comes later is offered when it comes.
    const LATE = {};
    const found = await Promise.race([lookup, new Promise((r) => setTimeout(() => r(LATE), 1500))]);
    if (found === LATE) { lookup.then((f) => offerShared(to, list, f)); return { ok: true, list }; }
    if (found && translations.get(to) === list) {
      if (prefs.shareAuto) { googleOf.set(found.list, list); translations.set(to, found.list); return { ok: true, list: found.list }; }
      sharedOffer.set(list, found);
    }
    return { ok: true, list };
  }

  // The fingerprint of the original lines (SubSettings.sourceKey), worked out once per file.
  const srcKeys = new WeakMap(); // base file -> Promise of the key ('' when it can't be made)
  function srcKeyOf(base) {
    if (!srcKeys.has(base.file)) srcKeys.set(base.file, SubSettings.sourceKey(base.cues).catch(() => ''));
    return srcKeys.get(base.file);
  }
  // The copy of these original lines in `to` from Saved subtitles, as cues with
  // the original's timing (and its AI state when a model made it), or null.
  async function keptTranslation(base, to) {
    if (!SubSettings.REUSE_SAVED) return null;
    const src = await srcKeyOf(base);
    const item = src && (await SubSettings.findKept(src, to).catch(() => null) || await adoptOlderCopy(base, to, src).catch(() => null));
    if (!item || !item.srt) return null;
    const list = SubLib.parse(item.srt);
    if (list.length !== base.cues.length) return null;
    list.forEach((c, i) => { c.start = base.cues[i].start; c.end = base.cues[i].end; });
    if (item.model && item.model !== 'Google') {
      const chunks = new Set();
      for (let i = 0; i < list.length; i += AI_CHUNK) chunks.add(i);
      aiState.set(list, { model: item.model, done: list.length, total: list.length, chunks, running: false, error: '', stopped: false,
        ms: item.ms || 0, kept: item.t || Date.now() });
    }
    return list;
  }

  // Copies saved before they got a fingerprint (1.0.18 and early 1.0.19) can't
  // be found by it. Their lines still have the original's timing, though: same
  // number of lines, each starting and ending where the original's does (give
  // or take 150 ms, all moved by one offset if a sync shift was on). A match
  // gets the fingerprint, so next time it's found at once like any other.
  // Short files are skipped: a few lines' timing could match by chance.
  const olderChecked = new WeakMap(); // base file -> Set of languages already looked for
  async function adoptOlderCopy(base, to, src) {
    const cues = base.cues;
    if (cues.length < 20) return null;
    if (!olderChecked.has(base.file)) olderChecked.set(base.file, new Set());
    const seen = olderChecked.get(base.file);
    if (seen.has(to)) return null;
    seen.add(to);
    for (const item of await SubSettings.loadSaved()) {
      if (item.src || item.lang !== to || !item.srt) continue;
      const list = SubLib.parse(item.srt);
      if (list.length !== cues.length) continue;
      const shift = list[0].start - cues[0].start;
      const same = list.every((c, i) => Math.abs(c.start - shift - cues[i].start) <= 150 && Math.abs(c.end - shift - cues[i].end) <= 150);
      if (!same) continue;
      const { key, ...kept } = item;
      await chrome.storage.local.set({ [key]: Object.assign(kept, { src }), ['src:' + src + '|' + to]: key });
      return Object.assign({ key }, kept);
    }
    return null;
  }

  // ---------- shared improved subtitles ----------
  // Someone else improved the same original lines with a good model and shared
  // them (~/subtitle-share). The card over the video offers them in place of
  // Improve, or they're used at once with "Use shared automatically".
  const sharedOffer = new WeakMap(); // Google's cues -> { list, item }: a shared copy offered over them
  const googleOf = new WeakMap();    // shared cues -> Google's cues they replaced
  const noShared = new WeakMap();    // base file -> Set of languages whose shared copy you turned down
  const turnedDown = (base, to) => !!(noShared.get(base.file) || new Set()).has(to);
  function turnDown(to) {
    const f = baseOf().file;
    if (!noShared.has(f)) noShared.set(f, new Set());
    noShared.get(f).add(to);
  }
  // The newest shared copy of these lines in `to` as { list, item }, or null.
  async function sharedTranslation(base, to) {
    try {
      if (!SubSettings.SHARING || !prefs.shareFind || turnedDown(base, to)) return null;
      const src = await srcKeyOf(base);
      const res = src && await send({ type: 'share-find', src, lang: to });
      if (!res || !res.srt || !res.item) return null;
      // A stranger's file: read as plain .srt only, and no line longer than the server takes (MAX_CUE there).
      const list = SubLib.parseSRT(res.srt);
      const tooLong = () => list.some((c) => c.text.length > 1000);
      if (list.length !== base.cues.length || tooLong()) return null;
      // Saved and read again after a reload, its codes (&#10;) turn into characters, which could make
      // other lines or another format of it. So they're turned now, and it must read back the same.
      for (const c of list) for (let n = 0; n < 3; n++) c.text = SubLib.cleanText(c.text, false);
      if (tooLong()) return null; // that can also make them longer
      const again = SubLib.parse(SubLib.toSRT(list));
      if (again.length !== list.length || list.some((c, i) => c.start !== again[i].start || c.end !== again[i].end || c.text !== again[i].text)) return null;
      list.forEach((c, i) => { c.start = base.cues[i].start; c.end = base.cues[i].end; });
      const chunks = new Set();
      for (let i = 0; i < list.length; i += AI_CHUNK) chunks.add(i);
      aiState.set(list, { model: res.item.model, done: list.length, total: list.length, chunks, running: false, error: '', stopped: false,
        ms: res.item.ms || 0, shared: { id: res.item.id, tag: res.item.tag, t: res.item.t } });
      return { list, item: res.item };
    } catch (e) { return null; }
  }
  // A copy that came after Google's lines were already on screen.
  function offerShared(to, googleList, found) {
    if (!found || translations.get(to) !== googleList) return;
    if (prefs.shareAuto) return useShared(to, googleList, found);
    sharedOffer.set(googleList, found);
    refreshLangs();
    if (googleList === cues || googleList === secondCues()) showLangs(8000);
  }
  // Puts another version of a language's lines on screen (main or second subtitles).
  function swapTranslation(lang, list, old = translations.get(lang)) {
    translations.set(lang, list);
    if (original && file.translatedTo === lang && cues === old) showTranslation(lang, list, true);
    else { lastKey = ''; position(true); render(true); rememberFile(); }
    refreshLangs();
  }
  function useShared(lang, googleList, found) {
    sharedOffer.delete(googleList);
    googleOf.set(found.list, googleList);
    swapTranslation(lang, found.list, googleList);
  }
  // Back to Google's quick version (asked for now if the shared copy came instead of it).
  async function backToGoogle(lang, list) {
    turnDown(lang);
    const g = googleOf.get(list);
    if (g) return swapTranslation(lang, g, list);
    translations.delete(lang);
    const r = await fetchTranslation(lang, true);
    if (r.ok) swapTranslation(lang, r.list, list);
  }
  // Your own model instead: over Google's lines, or over a copy of the shared ones.
  function improveMyself(lang, list, offer) {
    turnDown(lang);
    if (offer) { sharedOffer.delete(list); improve(lang, baseOf(), list, false); return; }
    const copy = list.map((c) => ({ start: c.start, end: c.end, text: c.text }));
    swapTranslation(lang, copy, list);
    improve(lang, baseOf(), copy, false);
  }
  // "2 days ago" in the interface language.
  function agoText(ts) {
    const rtf = new Intl.RelativeTimeFormat(SubI18n.dates, { numeric: 'auto' });
    const sec = (ts - Date.now()) / 1000;
    for (const [unit, n] of [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]]) {
      if (Math.abs(sec) >= n) return rtf.format(Math.round(sec / n), unit);
    }
    return rtf.format(0, 'second');
  }
  // "🇨🇿 Local AI  SHARED", "Improved 2 days ago by user #4F2A", then Use (offer)
  // or Back to Google (in use) and Improve myself. Reporting a bad copy is in
  // "Report a problem" > "Translation is wrong" (checkFor).
  function sharedRow(lang, list, s, offer) {
    const info = s ? Object.assign({ model: s.model }, s.shared) : offer.item;
    const row = el('div', 'ai' + (s ? ' done' : ''));
    const head = el('div', 'ai-head');
    head.append(el('span', 'name', (SubSettings.flag(lang) + ' ' + shownModel(info.model)).trim()), el('span', 'shared-chip', '\u267b ' + t('Shared')));
    row.append(head);
    if (s) {
      const bar = el('div', 'ai-bar');
      const fill = el('span');
      fill.style.width = '100%';
      bar.append(fill);
      row.append(bar);
    }
    row.append(el('div', 'ai-note', t('Improved {ago} by user #{tag}', { ago: agoText(info.t), tag: info.tag })));
    const foot = el('div', 'ai-foot wrap');
    const act = (label, cls, fn, title) => {
      const b = el('button', 'ai-act' + (cls ? ' ' + cls : ''), label);
      if (title) b.title = title;
      b.addEventListener('click', (e) => { e.stopPropagation(); fn(); showLangs(); });
      foot.append(b);
    };
    if (offer) act(t('Use'), 'main', () => useShared(lang, list, offer));
    else act(t('Back to Google'), '', () => backToGoogle(lang, list));
    if (aiReady()) act(t('Improve myself'), '', () => improveMyself(lang, list, offer), t('Rewrites the lines with {model}, starting where the video is now.', { model: shownModel(aiModel()) }));
    row.append(foot);
    return row;
  }

  // ---------- "share it with others?" ----------
  // After a good model finished improving (SubSettings.shareable): sent at once
  // when you said yes before; otherwise the card asks, the first time and then
  // again after 3 more, until you say yes or "Don't ask again".
  let shareAsking = null; // the finished pass the card asks about: { src, lang, model, lines, ms, srt, tag }
  async function afterImproved(to, list, state, base) {
    dotNews = 'done';
    try {
      // Shared copies are looked up only when translating: a cleaned-up copy would never be found.
      if (cleaned.has(list)) return;
      // Made from a video's sound: never shared (each transcript differs, so no one
      // could find it by its fingerprint anyway, and it isn't the site's own subtitles).
      if (fromAudio(base)) return;
      if (!SubSettings.SHARING || !SubSettings.shareable(prefs.translator, state.model)) return;
      const src = await srcKeyOf(base);
      if (!src) return;
      // Only the formatting the server takes (italic, bold, underline).
      const srt = SubLib.toSRT(list).replace(/<\/?(?!(?:i|b|u)\b)[a-z][^>]*>/gi, '');
      const job = { src, lang: to, model: state.model, lines: list.length, ms: Math.round(state.ms || 0), srt };
      if (prefs.shareMine) { send({ type: 'share-send', job }); return; }
      const got = await chrome.storage.local.get(['shareAsk', 'shareImproved', 'askLast', 'supportAsk', 'supportAskAudio', 'rateAsk']);
      const n = (got.shareImproved || 0) + 1;
      await chrome.storage.local.set({ shareImproved: n });
      const a = got.shareAsk;
      if (a === 'never' || a === 'yes' || (a && a.next && n < a.next)) return;
      // At most one asking card a month (SubSettings.askAllowed): this one waits for its turn.
      if (!SubSettings.askAllowed(got, 'shareAsk')) return;
      job.tag = await SubSettings.shareTag(await SubSettings.shareOwner());
      shareAsking = job;
      send({ type: 'ask-shown', key: 'shareAsk' });
      shareEl.replaceChildren();
      if (list === cues || list === secondCues()) showLangs(20000);
    } catch (e) { /* nothing shared, nothing asked */ }
  }
  async function answerShare(kind) {
    const job = shareAsking;
    shareAsking = null;
    shareEl.classList.remove('on');
    if (kind === 'yes') {
      prefs.shareMine = true;
      await chrome.storage.local.set({ shareMine: true, shareAsk: 'yes' }).catch(() => {});
      const r = job && await send({ type: 'share-send', job });
      toast(r && r.ok ? t('Thanks! Shared.') : t('Sharing didn’t work this time. The next ones will be shared.'), 3500);
    } else if (kind === 'never') {
      await chrome.storage.local.set({ shareAsk: 'never' }).catch(() => {});
    } else {
      const { shareImproved } = await chrome.storage.local.get('shareImproved').catch(() => ({}));
      await chrome.storage.local.set({ shareAsk: { next: (shareImproved || 0) + 3 } }).catch(() => {});
    }
  }
  // "38 minutes" / "50 seconds" in the interface language.
  function durationText(ms) {
    const min = ms >= 60000;
    return new Intl.NumberFormat(SubI18n.lang, { style: 'unit', unit: min ? 'minute' : 'second', unitDisplay: 'long' })
      .format(Math.max(1, Math.round(ms / (min ? 60000 : 1000))));
  }
  function fillShareAsk() {
    const job = shareAsking;
    const close = el('button', 'x');
    close.innerHTML = ICON.close;
    close.title = t('Not now');
    close.addEventListener('click', () => answerShare('later'));
    const title = el('strong', 'title', job.ms >= 1000 ? t('Done in {time}. Save it for others?', { time: durationText(job.ms) }) : t('Improved. Share it with others?'));
    const intro = el('p', '', t('Share the improved subtitles and the next person with the same video gets them at once. Their computer doesn’t have to do the work again.'));
    const info = el('div', 'info');
    info.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>';
    const text = el('span', '', t('Only the subtitles and the model’s name are sent, signed anonymously as #{tag}. The page address, the video’s name and your name are not sent.', { tag: job.tag }) + ' ');
    const more = el('a', '', t('More about privacy'));
    more.href = SubSettings.PRIVACY_URL;
    more.target = '_blank';
    more.rel = 'noopener';
    text.append(more);
    info.append(text);
    const pair = el('div', 'pair');
    const yes = el('button', 'main', t('Share'));
    yes.addEventListener('click', () => answerShare('yes'));
    const later = el('button', '', t('Not now'));
    later.addEventListener('click', () => answerShare('later'));
    pair.append(yes, later);
    const never = el('button', 'never', t('Don’t ask again'));
    never.addEventListener('click', () => answerShare('never'));
    shareEl.setAttribute('aria-label', t('Share improved subtitles'));
    shareEl.append(close, title, intro, info, pair, never);
  }

  // Translations that are really the site's own subtitles in that language:
  // list -> the site's name. Their lines have their own timing, so the AI
  // (which rewrites Google's lines one by one) never works on them.
  const nativeSite = new WeakMap();
  // A video watched with the site's own subtitles in your language counts for
  // the support card like a translated one (it's still our overlay, style and
  // dual subtitles), but adds no translated lines.
  const countOwn = () => send({ type: 'count-video', page: pageOfSubs(), lines: 0 });
  // The site's own subtitles in a language, as { list, site, name, text }, or null.
  async function siteTrack(lang) {
    const res = await chrome.runtime.sendMessage({ type: 'native-track', lang }).catch(() => null);
    if (!res || !res.ok) return null;
    const list = SubLib.parse(res.text);
    return list.length ? { list, site: res.site, name: res.name, text: res.text } : null;
  }

  // A better AI pass (Gemini, Claude, OpenAI or a local model) over Google's quick
  // version, started with the Improve button: a key costs money and a local
  // model keeps the computer busy, so it never starts by itself. Small chunks
  // from where the video is now, each swapped in as it arrives. Chunks already
  // done (before a reload, or before the pass stopped) are skipped while the
  // model stays the same; another model starts over.
  const AI_CHUNK = 30;
  const improving = new Map(); // language -> { file, model } of the pass running for it
  // How far the AI pass got, shown in the card over the video.
  const aiState = new WeakMap(); // translated cues -> { model, done, total, chunks, running, error, stopped }
  // done counts the lines the pass went through (a line the model left out keeps Google's), so a finished pass is 100 %.
  const aiFinished = (s) => s.chunks.size >= Math.ceil(s.total / AI_CHUNK);
  const aiOf = () => SubSettings.AI[prefs.translator]; // undefined for Google
  const aiModel = () => (aiOf() && prefs[aiOf().model]) || '';
  // An AI translator with its key (if it needs one) and a model: Improve can start.
  const aiReady = () => { const ai = aiOf(); return !!ai && (!ai.key || !!prefs[ai.key]) && !!prefs[ai.model]; };
  // Reasons that stop every request the same way (codes from background.js)…
  const AI_BLOCKED = new Set(['no-key', 'bad-key', 'no-model', 'model-gone', 'no-credit', 'region', 'limit', 'offline', 'unreachable', 'refused', 'memory', 'unfit']);
  // …and those fixed in the AI settings. The rest is worth another try.
  const AI_SETTINGS = new Set(['no-key', 'bad-key', 'no-model', 'model-gone', 'region', 'memory', 'unfit', 'no-lines']);
  function aiFailed(res) {
    noteFail(res);
    // plain: without what the server said. found: Ollama or LM Studio answers at its usual address instead.
    return Object.assign(new Error((res && res.error) || t('Translation failed.')), { plain: res && res.plain, code: res && res.code, found: (res && res.found) || null });
  }
  const NOTHING_TO_IMPROVE = 'The AI found nothing to improve. Google’s version stays.';
  // A model on your own computer is just "Local AI" over the video; its exact name is in the
  // AI settings and in saved files. The makers' own names (Gemini, Claude, OpenAI) stay.
  const shownModel = (model) => (!model || model === 'Google' || (MODEL_NAME.test(model) && !(prefs.translator === 'local' && model === aiModel())) ? model : t('Local AI'));
  // Opens the popup at its AI settings.
  async function openAiSettings() {
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {}); // the toolbar is hidden there
    const res = await send({ type: 'open-ai-settings' });
    if (!res || !res.ok) toast(t('Click the Subtitle Overlay icon in the browser toolbar. The AI settings open there.'), 10000);
  }
  // The queue tab gives way to a pass started here and lists it, so it hears
  // how the pass goes. Files you moved above it there go first: the queue asks
  // for that again and again, so closing its tab lets the pass carry on by itself.
  const QUEUE_FIRST_MS = 90000;
  let queueFirstUntil = 0;
  function reportLive(to, state) {
    send({ type: 'ai-live', to, model: state.model, done: state.done, total: state.total, paused: !!state.paused,
      name: (window === window.top && location.href === loadedOn && pageTitle()) || baseOf().file.name, page: loadedOn || location.href });
  }
  // quiet: carrying on after a reload. A pass stopped with "Stop" stays
  // stopped then; only Continue or Improve starts it again.
  async function improve(to, base, list, quiet) {
    if (!aiReady() || nativeSite.has(list)) return;
    const model = aiModel();
    const clean = cleaned.has(list);
    const busy = improving.get(to);
    if (busy && busy.file === base.file && busy.model === model) return;
    const prev = aiState.get(list);
    const state = prev && prev.model === model ? prev
      : { model, done: 0, total: list.length, chunks: new Set(), running: false, error: '', stopped: false, ms: 0, changed: 0 };
    if (aiFinished(state) || (state.stopped && quiet)) return;
    state.stopped = false;
    const run = { file: base.file, model };
    improving.set(to, run); // a pass with another model sees this and stops
    aiState.set(list, state);
    state.running = true;
    state.error = '';
    state.helped = false;
    // Two steps on the card (read all, then improve), unless it only cleans up captions in their own language.
    state.twoSteps = !clean;
    state.found = null;
    refreshLangs();
    reportLive(to, state);
    const src = base.cues.map((c) => toHtml(c.text));
    const now = video ? timeOf(video) * 1000 - settings.offset : 0;
    const from = Math.max(0, base.cues.findIndex((c) => c.end >= now));
    const starts = [];
    for (let i = from - (from % AI_CHUNK); i < src.length; i += AI_CHUNK) starts.push(i);
    for (let i = 0; i < from - (from % AI_CHUNK); i += AI_CHUNK) starts.push(i);
    // Another model chosen meanwhile: the background would already ask that one, so this pass stops.
    const stillWanted = () => baseOf().file === base.file && improving.get(to) === run &&
      !!aiOf() && aiModel() === model;
    const shown = () => original && cues === list && file.translatedTo === to;
    // A pass you started carries on also while its language is off screen
    // (another language shown, Alt + S, dual subtitles off): you may watch in
    // one language and have another one improved for later. Stop ends it.
    const mayRun = () => Date.now() >= queueFirstUntil;
    // Remembered at once, so a reload right after Improve carries on.
    if (shown()) showTranslation(to, list, true); else rememberFile();
    let said = quiet, savedAt = Date.now();
    try {
      // Who is who, from the whole file, for every chunk. Google's lines stay on screen meanwhile.
      // How long the model worked on it (state.ms, pauses not counted): said when it's done.
      let t0 = Date.now();
      // Cleaning up captions in their own language needs no notes on who calls whom what.
      // Reading the whole file: its bar runs on what this model took last time (queue page measures it too).
      if (!clean && !state.done) {
        const kept = await chrome.storage.local.get('aiNotesMs').then((r) => r.aiNotesMs || {}, () => ({}));
        Object.assign(state, { reading: true, readFrom: Date.now(), notesMs: kept[model] || 60000 });
        refreshLangs();
      }
      const sheetRes = clean ? null : await chrome.runtime.sendMessage({ type: 'ai-sheet', to, texts: src }).catch(() => null);
      state.waiting = false;
      if (state.reading) {
        state.reading = false;
        if (sheetRes && sheetRes.sheet) {
          const kept = await chrome.storage.local.get('aiNotesMs').then((r) => r.aiNotesMs || {}, () => ({}));
          chrome.storage.local.set({ aiNotesMs: Object.assign(kept, { [model]: Date.now() - state.readFrom }) }).catch(() => {});
        }
        refreshLangs();
      }
      state.ms = (state.ms || 0) + Date.now() - t0;
      if (!stillWanted()) return;
      const sheet = (sheetRes && sheetRes.sheet) || '';
      // The lines would fail the same way: said now, not after another round of waiting.
      if (sheetRes && sheetRes.why && AI_BLOCKED.has(sheetRes.why.code)) throw aiFailed(sheetRes.why);
      let answered = state.chunks.size > 0;
      const unread = []; // pieces the model answered with something that isn't lines at all
      for (let k = 0; k < starts.length; k++) {
        const i = starts[k];
        if (state.chunks.has(i)) continue;
        // A new main translation lands on screen a moment after its pass starts: no "Paused" for that.
        for (let n = 0; stillWanted() && !mayRun(); n++) {
          if (n === 1) { state.paused = true; refreshLangs(); reportLive(to, state); }
          await new Promise((r) => setTimeout(r, 500));
        }
        if (state.paused) { state.paused = false; refreshLangs(); reportLive(to, state); }
        if (!stillWanted()) return;
        // Subtitles switched off (or the pass stopped, or a queued file moved
        // above it) while the model works on a chunk: the request stops at once,
        // so a local model stops working too, and the chunk is asked again later.
        let offMidway = false;
        const watch = setInterval(() => {
          if (stillWanted() && mayRun()) return;
          offMidway = stillWanted();
          clearInterval(watch);
          send({ type: 'ai-stop', to });
        }, 500);
        t0 = Date.now();
        const res = await chrome.runtime.sendMessage({ type: 'ai-translate', to,
          texts: src.slice(i, i + AI_CHUNK), before: src.slice(Math.max(0, i - 4), i), sheet, clean })
          .catch((e) => ({ ok: false, error: e.message }))
          .finally(() => clearInterval(watch));
        state.waiting = false;
        if (!stillWanted()) return;
        if (res && res.stopped && offMidway) { k--; continue; }
        if (!res || !res.ok) throw aiFailed(res);
        // Google's lines came back untouched because nothing the model said could be read. One such
        // piece doesn't stop a film; a model that starts with two (or with the whole file) can't do it.
        if (res.answered === false) unread.push(i); else answered = true;
        if (!answered && (unread.length > 1 || k === starts.length - 1)) {
          for (const u of unread) if (state.chunks.delete(u)) state.done -= Math.min(AI_CHUNK, src.length - u);
          throw aiFailed({ code: 'no-lines', error: t('The model did not send back the translated lines.') });
        }
        noteWorked(false);
        state.ms += Date.now() - t0;
        // Time per chunk, smoothed, for "About 12 min left" in the card.
        state.msPer = state.msPer ? Math.round(state.msPer * 0.7 + (Date.now() - t0) * 0.3) : Date.now() - t0;
        // A line you fixed by hand stays yours; the model's version is what "Back to the machine translation" brings back.
        res.texts.forEach((text, k) => {
          const c = list[i + k];
          if (!c) return;
          const v = fromHtml(text) || (c.fixed ? c.machine : c.text);
          if (state.changed === 0 && v !== (c.fixed ? c.machine : c.text)) state.changed = 1;
          if (c.fixed) c.machine = v; else c.text = v;
        });
        state.chunks.add(i);
        state.done += res.texts.length;
        // Said once the first chunk is back: said earlier, "Translated to …" would cover it.
        if (!said && cues === list) { said = true; if (prefs.aiNotices) notice(t(clean ? 'Cleaning up the captions with {model}…' : 'Improving the translation with {model}…', { model: shownModel(model) }), 4000); }
        if (cues === list) { lastKey = ''; render(true); }
        // Every little while the remembered file gets the better lines, so a reload carries on from here.
        if (Date.now() - savedAt > 10000) { savedAt = Date.now(); if (shown()) showTranslation(to, list, true); else rememberFile(); }
        refreshLangs();
        reportLive(to, state);
      }
      // Done: the saved and downloadable file gets the better lines too.
      if (shown()) {
        showTranslation(to, list, true);
        if (prefs.aiNotices) notice(state.changed === 0 ? t(NOTHING_TO_IMPROVE) : t(clean ? 'Captions cleaned up by {model}' : 'Translation improved by {model}', { model: shownModel(model) }), 3000);
      } else rememberFile();
      if (prefs.aiSaveFile) saveImproved(to, list);
      // For the support card: background.js counts each improved page once.
      send({ type: 'count-video', page: pageOfSubs(), ai: true });
      // The episode the subtitles were loaded on, even if the site moved on to the next one meanwhile.
      // With the original's fingerprint, so the same subtitles get it back without asking the model again.
      const keep = { name: improvedName(to), lang: to, model, page: loadedOn || location.href, ms: state.ms,
        title: window === window.top && location.href === loadedOn ? pageTitle() : '', srt: SubLib.toSRT(list) };
      srcKeyOf(base).then((src) => SubSettings.keepSubtitles(Object.assign({ src }, keep), prefs.keepFor)).catch(() => {});
      if (state.changed !== 0) afterImproved(to, list, state, base);
    } catch (e) {
      if (improving.get(to) !== run) return; // replaced by a pass with another model
      state.error = e.plain || e.message;
      state.errorAll = e.message;
      state.code = e.code || 'other';
      state.found = e.found || null;
      // Said in the language card, next to the button that helps (a toast on top of it said it twice).
      // The card opens by itself and stays a while, so it's seen without hovering.
      dotNews = 'error';
      const say = () => (overVideo !== 'off' && (list === cues || list === secondCues()) ? showLangs(20000) : toast(t('Didn’t work: {error}', { error: state.error }), 8000));
      if (!document.hidden) say();
      else document.addEventListener('visibilitychange', () => { if (state.error) say(); }, { once: true });
    } finally {
      if (improving.get(to) === run) improving.delete(to);
      state.running = state.paused = state.waiting = false;
      refreshLangs();
      if (!improving.has(to)) send({ type: 'ai-live', to, end: true });
    }
  }

  // A reload in the middle of a pass you started: it carries on, while the
  // same model is chosen. Nothing else starts by itself.
  function resumeShown() {
    if (!aiReady() || !cues.length) return;
    const base = baseOf();
    for (const to of [original && file.translatedTo, prefs.secondLang]) {
      const list = to && translations.get(to);
      const s = list && aiState.get(list);
      if (s && s.model === aiModel() && (list === cues || list === secondCues())) improve(to, base, list, true);
    }
  }

  // Another translator or model chosen: a pass running with the old one stops
  // (it would not start again by itself), and the card offers the new one.
  function aiChanged() {
    for (const [to] of [...improving]) {
      const list = translations.get(to);
      const s = list && aiState.get(list);
      if (s && (!aiReady() || s.model !== aiModel())) stopImproving(to, list, true);
    }
    // What failed before may work now: Continue instead of the old reason.
    for (const list of translations.values()) { const s = aiState.get(list); if (s && s.error) s.error = ''; }
    refreshLangs();
  }

  // "Stop" in the card over the video: the chunk being worked on is dropped
  // and Google's lines stay where the model hasn't been yet.
  function stopImproving(to, list, quiet) {
    const state = aiState.get(list);
    if (!state) return;
    state.stopped = true;
    if (improving.has(to)) { improving.delete(to); send({ type: 'ai-stop', to }); }
    state.running = state.paused = false;
    if (original && cues === list && file.translatedTo === to) showTranslation(to, list, true); else rememberFile();
    refreshLangs();
    if (list === cues && !quiet) toast(t(cleaned.has(list) ? 'Stopped cleaning up, the rest stays as YouTube wrote it' : 'Stopped improving, Google’s version stays'), 3000);
  }

  // The main translation on its way: { to, done, total } in lines, for the bar
  // in the card over the video (background.js reports after each batch).
  let translating = null;
  async function translate(to) {
    // Live lines: translating them is the listening's job. The new language is
    // saved; background.js and liveRelanguage take it from there.
    if (file && file.live) {
      await SubSettings.saveTranslation({ translateTo: to });
      return { ok: true, count: liveCues.length };
    }
    if (!cues.length) return { ok: false, error: t('Nothing loaded.') };
    const mine = translating = { to, done: 0, total: baseOf().cues.length };
    refreshLangs();
    return mine.answer = finishTranslation(mine);
  }
  async function finishTranslation(mine) {
    const { to } = mine;
    const base = baseOf();
    if (!translations.has(to) && await inLanguage(base.cues, to) && baseOf().file === base.file && translating === mine) {
      translating = null;
      origLang = origLang || to;
      if (original) showOriginal(); else refreshLangs();
      countOwn();
      notice(t('Already in {lang}, shown as they are', { lang: SubSettings.languageName(to) }), 4000);
      ensureSecond();
      return { ok: true, count: base.cues.length };
    }
    const r = await fetchTranslation(to);
    const latest = translating === mine;
    if (latest) { translating = null; refreshLangs(); }
    if (!r.ok) return r;
    // Another language was picked meanwhile: that one goes on screen. This one is kept for later.
    if (!latest) return { ok: true, count: r.list.length };
    showTranslation(to, r.list);
    // With an AI translator set up, the card over the video shows its Improve button for a moment.
    if (aiReady()) showLangs();
    return { ok: true, count: r.list.length };
  }

  // Another language picked (popup, welcome page, queue) while a translation is
  // on the video: it changes right here, without a reload. Subtitles shown as they
  // are get translated only in automatic mode. A translation already made comes back at once.
  let wentBack = null; // the original shown only because its own language was picked
  // asked: picked right in the card, so subtitles shown as they are get translated too.
  async function relanguage(to, asked) {
    if (off || !cues.length || (file && file.live)) return { ok: true }; // live lines: liveRelanguage
    if (!asked && !original && !translating && file !== wentBack && !(prefs.autoTranslate && autoLoaded)) return { ok: true };
    if (translating && translating.to === to) return translating.answer;
    if (original ? file.translatedTo === to : origLang && sameLanguage(origLang, to)) {
      // Back to what is on screen while another one was on its way.
      if (translating) notice(original ? t('Translated to {lang}', { lang: SubSettings.languageName(to) }) : t('Original subtitles'), 3000); // in place of "Translating…"
      translating = null;
      refreshLangs();
      return { ok: true };
    }
    // The original is in that language: nothing to translate.
    if (original && origLang && sameLanguage(origLang, to) && !translations.has(to)) {
      translating = null;
      showOriginal();
      wentBack = file;
      ensureSecond();
      return { ok: true };
    }
    const r = await translate(to);
    ensureSecond(); // it may have been the same language as the main ones until now
    return r;
  }
  // A tab in the background waits until you come back to it: ten open videos
  // would otherwise all be translated at once.
  let relangWaiting = false;
  function relanguageSoon() {
    relangWaiting = document.hidden;
    if (!relangWaiting) relanguage(prefs.translateTo);
  }
  document.addEventListener('visibilitychange', () => { if (relangWaiting && !document.hidden) { relangWaiting = false; relanguage(prefs.translateTo); } });

  // Second subtitles: the original or another language, at the opposite edge.
  // Two people can each read their own language (Czech and Vietnamese over a French film).
  let secondPending = null; // { lang, base }: the second translation being fetched
  // The language the second subtitles are in ('orig' for the original), or ''
  // when there are none: dual subtitles off, or the same language as the main ones.
  // The second language you chose, or 'orig' when that is the language the
  // original is in anyway (Czech second over a Czech film): no Google pass, and
  // no two "Czech" switches while the main translation is still on its way.
  // "cs", "cze" and "cs-CZ" are one language, "zh-CN" and "zh-TW" are not.
  const sameLanguage = (a, b) => SubLib.langMatch(a, b) > 0;
  function secondWanted() {
    const lang = prefs.secondLang || 'orig';
    return lang !== 'orig' && origLang && sameLanguage(lang, origLang) ? 'orig' : lang;
  }
  // Two sets that read the same (a Czech video "translated" into Czech): one is enough.
  function sameLines(a, b) {
    const n = Math.min(a.length, b.length, 40);
    if (!n) return false;
    let same = 0;
    for (let i = 0; i < n; i++) if (SubLib.cleanText(a[i].text).trim() === SubLib.cleanText(b[i].text).trim()) same++;
    return same >= n * 0.9;
  }
  function secondLanguage() {
    if (!cues.length) return '';
    // Made from the video's sound: what was said comes as a second line under the
    // translation (popup: Audio settings), whatever Second subtitles is set to.
    if (original && fromAudio(original) && prefs.audioSecond !== false) return sameLines(original.cues, cues) ? '' : 'orig';
    if (!settings.dual) return '';
    const lang = secondWanted();
    // The main subtitles already are the original, or its cleaned-up copy in the same language.
    if (lang === 'orig') return original && !cleaned.has(cues) && !sameLines(original.cues, cues) ? lang : '';
    return lang === (original ? file.translatedTo : '') ? '' : lang;
  }
  function secondCues() {
    const lang = secondLanguage();
    if (!lang) return null;
    return lang === 'orig' ? original.cues : translations.get(lang) || null;
  }
  // Switched off, they aren't translated: that waits until they're switched on.
  async function ensureSecond() {
    // The original's language first: a second language that is the original's own needs no Google.
    if (langPending) await langPending;
    const lang = secondWanted();
    const base = baseOf().file;
    if (!settings.dual || !cues.length || !dualVisible || lang === 'orig' || translations.has(lang)) return;
    // A fetch for other subtitles doesn't count: YouTube often sends its captions
    // again while the first translation is still on its way.
    if (secondPending && secondPending.lang === lang && secondPending.base === base) return;
    const mine = secondPending = { lang, base };
    const r = await fetchTranslation(lang, true);
    if (secondPending === mine) secondPending = null;
    if (r.ok) { lastKey = ''; position(true); render(true); refreshLangs(); }
  }

  // Swaps the lines on screen for a translation and keeps the original for "Show original".
  function showTranslation(to, list, quiet) {
    if (!list.length) return;
    if (!original) original = { file, cues };
    translations.set(to, list);
    cues = list;
    const name = original.file.name.replace(SubLib.SUB_FILE, '') + '.' + to + '.srt';
    const ai = aiState.get(list);
    file = { name, b64: SubLib.bytesToBase64(new TextEncoder().encode(SubLib.toSRT(list))), encoding: 'utf-8', usedEncoding: 'utf-8',
      translatedTo: to, origLang, original: original.file, native: nativeSite.get(list) || '', clean: cleaned.has(list),
      // That you asked the AI to improve it and which chunks it already rewrote, so a reload shows it and carries on.
      ai: ai ? { model: ai.model, done: ai.done, chunks: [...ai.chunks], stopped: ai.stopped, ms: ai.ms || 0, kept: ai.kept || 0, shared: ai.shared || null } : null };
    lastKey = '';
    render(true);
    refreshLangs();
    rememberFile();
    // The site's own subtitles in that language: fetchTranslation already said where they came from.
    if (!quiet && !nativeSite.has(list)) notice(t('Translated to {lang}', { lang: SubSettings.languageName(to) }), 3000);
  }

  function showOriginal() {
    if (!original) return;
    cues = original.cues;
    file = original.file;
    original = null;
    lastKey = '';
    render(true);
    refreshLangs();
    rememberFile();
    toast(t('Original subtitles'));
  }

  // ---------- fixing a line by hand ----------
  // Paused, each translated line gets a small Fix button; the line turns into a
  // text field in its place. Fixes are kept per original subtitles (their
  // fingerprint) and language, by line number, under 'fix:<src>|<lang>', and
  // laid over any version of that translation (Google, the AI, a shared copy).
  // A fixed line keeps the machine's text in c.machine for "Back to the machine translation".
  const fixShareTimers = new WeakMap();
  const PENCIL = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  const fixKey = (src, lang) => 'fix:' + src + '|' + lang;
  // The language of a translation on screen, or '' (the original isn't fixed here).
  function langOfList(list) {
    if (!list || !list.length) return '';
    for (const [lang, l] of translations) if (l === list) return lang;
    return '';
  }
  // The text as it is typed, without tags.
  const plainOf = (text) => SubLib.toRuns(text).map((r) => r.text).join('');
  async function loadFixes(lang) {
    const src = await srcKeyOf(baseOf());
    if (!src) return null;
    const key = fixKey(src, lang);
    const rec = (await chrome.storage.local.get(key).catch(() => ({})))[key];
    return { key, rec: rec && rec.lines ? rec : { lines: {} } };
  }
  async function applyFixes(list) {
    const lang = langOfList(list);
    const got = lang && await loadFixes(lang);
    if (!got || langOfList(list) !== lang) return;
    let changed = false;
    for (const [i, f] of Object.entries(got.rec.lines)) {
      const c = list[i];
      if (!c || !f || !f.text) continue;
      // Already fixed in a saved file (a reload): the machine's text is the one kept with the fix.
      if (!c.fixed) { c.machine = c.text === f.text ? (f.was || c.text) : c.text; c.fixed = true; changed = true; }
      if (c.text !== f.text) { c.text = f.text; changed = true; }
    }
    if (changed && (list === cues || list === secondCues())) { lastKey = ''; render(true); }
  }
  // All fixes deleted in the popup: the lines on screen go back to the machine's.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !Object.keys(changes).some((k) => k.startsWith('fix:') && !changes[k].newValue)) return;
    srcKeyOf(baseOf()).then((src) => {
      let changed = false;
      for (const [lang, list] of translations) {
        const ch = changes[fixKey(src, lang)];
        if (!ch || ch.newValue) continue;
        for (const c of list) if (c.fixed) { c.text = c.machine; c.fixed = false; delete c.machine; changed = true; }
      }
      if (changed) { closeFix(); lastKey = ''; render(true); }
    }).catch(() => {});
  });
  // After render: a dot after fixed lines; paused, a Fix button instead (and
  // the line being fixed hidden under its field).
  // Switched off in the popup: no button and no dot; lines already fixed stay fixed.
  function decorateFixes(layer, shown, list) {
    if (!prefs.fixLines) return;
    const can = video && video.paused && !!langOfList(list);
    [...layer.children].forEach((block, k) => {
      const c = shown[k] && (shown[k].ref || shown[k]);
      if (!c) return;
      const i = list ? list.indexOf(c) : -1;
      if (fixing && fixing.list === list && fixing.i === i) { block.style.visibility = 'hidden'; return; }
      if (can && !fixing && i >= 0) {
        const b = el('button', 'fix-btn');
        b.type = 'button';
        b.innerHTML = PENCIL;
        b.append(el('span', '', t('Fix')));
        b.title = t('Fix this line');
        b.setAttribute('aria-label', t('Fix this line'));
        b.addEventListener('click', (e) => { e.stopPropagation(); startFix(list, i, block); });
        block.append(b);
      } else if (c.fixed) block.append(el('span', 'fix-dot'));
    });
  }
  function startFix(list, i, block) {
    closeFix();
    const c = list[i];
    if (!c || !picEl) return;
    const pr = picEl.getBoundingClientRect(), br = block.getBoundingClientRect();
    const line = block.querySelector('.front .line');
    const box = el('div', 'fix-edit');
    // Clicks and keys stay ours: no pause, no fullscreen, no player shortcuts while typing.
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'keydown', 'keyup', 'keypress', 'wheel']) {
      box.addEventListener(type, (e) => e.stopPropagation());
    }
    const field = el('textarea', 'fix-field');
    // Typed earlier and closed by the video playing on: it's still here.
    const was = plainOf(c.text), key = [langOfList(list), i, c.start, was].join('|');
    field.value = fixDrafts.has(key) ? fixDrafts.get(key) : was;
    field.rows = 1;
    field.spellcheck = true;
    field.lang = langOfList(list);
    field.setAttribute('aria-label', t('Fix this line'));
    if (line) {
      const cs = getComputedStyle(line);
      field.style.font = cs.font;
      field.style.letterSpacing = cs.letterSpacing;
    }
    const fit = () => { field.style.height = 'auto'; field.style.height = field.scrollHeight + 'px'; };
    field.addEventListener('input', fit);
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); saveFix(field.value); }
      else if (e.key === 'Escape') { e.preventDefault(); closeFix(true); }
    });
    // The original line above, when this translation was made from it line by line.
    const base = baseOf();
    const orig = base.cues.length === list.length && base.cues[i];
    const ref = orig ? el('div', 'fix-ref') : null;
    if (ref) ref.append(el('b', '', (origLang || '').toUpperCase()), plainOf(orig.text));
    const bar = el('div', 'fix-bar');
    bar.append(el('span', 'keys', t('Enter saves · Esc cancels')));
    if (c.fixed) {
      const back = el('button', '', t('Back to the machine translation'));
      back.type = 'button';
      back.addEventListener('click', () => saveFix(null));
      bar.append(back);
    }
    const save = el('button', 'main', t('Save'));
    save.type = 'button';
    save.addEventListener('click', () => saveFix(field.value));
    bar.append(save);
    // Low on the picture, the buttons go above the field with the original line.
    const up = pr.bottom - br.bottom < 56;
    const above = el('div', 'fix-above');
    if (up) above.append(bar);
    if (ref) above.append(ref);
    box.append(field);
    if (above.childNodes.length) box.append(above);
    if (!up) { const below = el('div', 'fix-below'); below.append(bar); box.append(below); }
    box.style.left = (br.left + br.width / 2 - pr.left) + 'px';
    box.style.top = (br.top - pr.top) + 'px';
    box.style.width = Math.min(pr.width - 24, Math.max(br.width + 48, 360)) + 'px';
    picEl.append(box);
    fixing = { list, i, box, field, was, key };
    fit();
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
    lastKey = '';
    render(true);
  }
  // drop: saved or cancelled. Otherwise something else closed it, and what was typed waits for the next Fix on that line.
  function closeFix(drop) {
    if (!fixing) return;
    const { field, was, key } = fixing;
    if (drop || field.value === was) fixDrafts.delete(key); else fixDrafts.set(key, field.value);
    fixing.box.remove();
    fixing = null;
    lastKey = '';
    render(true);
  }
  // Played on or other subtitles came: the field goes, its text is kept as a draft.
  function closeFixIfStale() {
    if (fixing && (!video || !video.paused || (fixing.list !== cues && fixing.list !== secondCues()))) closeFix();
  }
  // text: what was typed; null: back to the machine's line.
  async function saveFix(text) {
    const f = fixing;
    if (!f) return;
    const { list, i } = f;
    const c = list[i];
    const machine = c.fixed ? c.machine : c.text;
    let value = text == null ? machine : text.replace(/\r/g, '').split('\n').map((s) => s.trim()).filter(Boolean).join('\n');
    closeFix(true);
    if (!value) return;
    // A tag around the whole machine line stays (italics for a voice off screen).
    const wrap = /^<([ibu])>([\s\S]*)<\/\1>$/.exec(machine.trim());
    if (text != null && wrap && value !== plainOf(machine) && !/<[ibu]>/i.test(value)) value = '<' + wrap[1] + '>' + value + '</' + wrap[1] + '>';
    if (text != null && value === plainOf(machine)) value = machine;
    if (value === c.text) return; // nothing changed
    const lang = langOfList(list);
    const got = lang && await loadFixes(lang).catch(() => null);
    if (!got) { toast(t('Couldn’t save the fix')); return; }
    const back = value === machine;
    if (back) { delete got.rec.lines[i]; c.text = machine; c.fixed = false; delete c.machine; }
    else { got.rec.lines[i] = { text: value, was: machine }; c.text = value; c.fixed = true; c.machine = machine; }
    got.rec.t = Date.now();
    try {
      if (Object.keys(got.rec.lines).length) await chrome.storage.local.set({ [got.key]: got.rec });
      else await chrome.storage.local.remove(got.key);
    } catch (e) { toast(t('Couldn’t save the fix')); return; }
    lastKey = '';
    // The remembered file gets the fixed line too, so a reload shows it.
    if (list === cues && original) showTranslation(lang, list, true); else { render(true); rememberFile(); }
    const shared = shareFix(list, lang);
    toast(back ? t('Machine translation is back') : shared ? t('Saved. Others watching this will get it too.') : t('Saved on this computer.'), 3000);
  }
  // A finished AI version you share (or a shared one in use) goes out again with
  // the fix, so the next person gets it. A few seconds later, so several fixes
  // in a row go as one.
  function fixShareable(list) {
    const state = aiState.get(list);
    if (!SubSettings.SHARING || !prefs.shareMine || !state || !state.model || state.model === 'Google') return false;
    if (state.running || state.done < list.length || cleaned.has(list) || fromAudio(baseOf())) return false;
    return !!state.shared || SubSettings.shareable(prefs.translator, state.model);
  }
  function shareFix(list, lang) {
    if (!fixShareable(list)) return false;
    const base = baseOf();
    clearTimeout(fixShareTimers.get(list));
    fixShareTimers.set(list, setTimeout(async () => {
      fixShareTimers.delete(list);
      const state = aiState.get(list);
      const src = state && await srcKeyOf(base);
      if (!src) return;
      const srt = SubLib.toSRT(list).replace(/<\/?(?!(?:i|b|u)\b)[a-z][^>]*>/gi, '');
      send({ type: 'share-send', job: { src, lang, model: state.model, lines: list.length, ms: Math.round(state.ms || 0), srt, again: true } });
    }, 5000));
    return true;
  }

  // ---------- fullscreen ----------

  document.addEventListener('fullscreenchange', () => {
    dropOldHosts();
    const fe = document.fullscreenElement;
    // Leaving all of it: each exitFullscreen only steps one level back.
    if (leavingFullscreen) {
      if (fe) { document.exitFullscreen().catch(() => { leavingFullscreen = false; }); return; }
      leavingFullscreen = false;
    }
    if (ownFullscreen && fe !== ownFullscreen.container) {
      video && (video.style.cssText = ownFullscreen.videoStyle);
      ownFullscreen = null;
      setFsMode(false);
      fsBtn.classList.remove('on');
      // The site sized its video for the page before; let it measure again
      // (YouTube's own fullscreen otherwise keeps the small size).
      setTimeout(() => window.dispatchEvent(new Event('resize')), 50);
      // The player's own fullscreen button pressed inside ours: it shows "enter
      // fullscreen" there and puts the bare video fullscreen on top of ours,
      // but you meant to leave. Both levels go, back to the page.
      if (fe && video && fe === video) {
        leavingFullscreen = true;
        document.exitFullscreen().catch(() => { leavingFullscreen = false; });
        return;
      }
    }
    if (!video || !cues.length) return;
    placeHost();
    // A bare video in fullscreen shows the overlay as a popover on top (placeHost);
    // only a browser that can't do that hides the subtitles there.
    if (fe === video) bareFullscreen = !host.hasAttribute('popover');
    else if (!fe && bareFullscreen) {
      bareFullscreen = false;
      if (shortcuts.fullscreen) setTimeout(() => toast(t('This site’s fullscreen hides subtitles. Use {key} instead.', { key: fsKeyText() })), 300);
    }
    position(true);
    render(true);
  });

  // Over a bare fullscreen video the overlay is a popover (placeHost), but
  // Chrome makes all outside the fullscreen element inert: the language
  // switches showed and clicks on them went to the video beneath
  // (handy.computer's plain <video controls> in Arc, 9 Dec 2026). Those clicks
  // still reach the page as clicks on the video, so the ones that land on one
  // of our buttons click that button instead, and the video doesn't pause.
  // Inert elements never get :hover either, so the elements under the mouse
  // get the class "so-hover", which every :hover rule also accepts (hoverCss).
  const inertOverlay = () => !!(popoverOver && document.fullscreenElement === popoverOver && shadow);
  // Our visible elements under the point, outermost first.
  function oursAt(x, y) {
    const hits = [];
    for (const n of shadow.querySelectorAll('*')) {
      const r = n.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      if (n.checkVisibility({ opacityProperty: true, visibilityProperty: true })) hits.push(n);
    }
    return hits;
  }
  function ourButtonAt(x, y) {
    if (!inertOverlay()) return null;
    return oursAt(x, y).filter((n) => n.matches('button, a[href]')).pop() || null; // the innermost
  }
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick']) {
    document.addEventListener(type, (e) => {
      const b = e.isTrusted && ourButtonAt(e.clientX, e.clientY);
      if (!b) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (type === 'click') b.click();
    }, true);
  }
  let hoverOn = [], hoverAt = 0, hoverTimer = 0;
  function setHover(nodes) {
    for (const n of hoverOn) if (!nodes.includes(n)) n.classList.remove('so-hover');
    for (const n of nodes) n.classList.add('so-hover');
    hoverOn = nodes;
  }
  // At most every 30 ms, and once more where the mouse stops.
  document.addEventListener('mousemove', (e) => {
    if (!hoverOn.length && !inertOverlay()) return;
    const run = () => { hoverAt = performance.now(); setHover(inertOverlay() ? oursAt(e.clientX, e.clientY) : []); };
    clearTimeout(hoverTimer);
    if (performance.now() - hoverAt > 30) run(); else hoverTimer = setTimeout(run, 40);
  }, { passive: true, capture: true });
  document.addEventListener('fullscreenchange', () => setHover([]));
  function hoverCss(css) { return css.replaceAll(':hover', ':is(:hover, .so-hover)'); }
  function hovered(n) { return n.matches(':hover') || n.classList.contains('so-hover'); }

  // Our own fullscreen: the video's parent element plus the overlay inside it.
  async function toggleFullscreen() {
    if (!video || smallPlayer(video)) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
      return;
    }
    // Disney+: its own button, or its controls (a layer next to the video's) would be left out.
    const own = onDisney && disneyBar() && [...disneyBar().querySelectorAll('toggle-fullscreen')].find((e) => e.getClientRects().length);
    const press = own && own.shadowRoot && own.shadowRoot.querySelector('button');
    if (press) return press.click();
    const container = video.parentElement || (video.getRootNode() instanceof ShadowRoot ? video.getRootNode().host : null);
    if (!container) return;
    const videoStyle = video.style.cssText;
    try {
      await container.requestFullscreen();
      ownFullscreen = { container, videoStyle };
      for (const [k, v] of Object.entries({
        position: 'absolute', inset: '0', width: '100%', height: '100%', 'max-width': 'none',
        'max-height': 'none', 'object-fit': 'contain', transform: 'none', margin: '0',
      })) video.style.setProperty(k, v, 'important');
      fsBtn.classList.remove('on');
      setFsMode(true);
    } catch (e) {
      toast(shortcuts.fullscreen ? t('Click the video once, then press {key}', { key: fsKeyText() }) : t('Click the video once, then try again'));
    }
  }

  // Show the fullscreen button (its exit form in our own fullscreen, nothing
  // in the site's fullscreen) and the language switches
  // (also in fullscreen) briefly when the mouse moves over the video.
  let fsTimer = 0, langsTimer = 0, mouseQueued = false;
  // Runs on every frame the mouse moves, so it only keeps what is already up
  // a while longer: building the card again or testing what covers it each
  // frame made the whole page lag (YouTube with dual subtitles).
  function onMouseMove(e) {
    if (mouseQueued || !video || !fsBtn) return;
    mouseQueued = true;
    requestAnimationFrame(() => {
      mouseQueued = false;
      const r = stageOf(video).getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inside || smallPlayer(video)) return;
      let fsAppeared = false, appeared = false;
      const ours = ownFullscreen && document.fullscreenElement === ownFullscreen.container;
      if (ours || (!document.fullscreenElement && cues.length)) {
        fsAppeared = !fsBtn.classList.contains('on');
        fsBtn.classList.add('on');
        clearTimeout(fsTimer);
        fsTimer = setTimeout(() => { fsBtn.classList.remove('on'); liftForControls(); }, 2000);
      }
      if (langsUp()) keepLangs();
      else { showLangs(); appeared = langsUp(); }
      // Something that just appeared is checked at once, the rest a few times a second.
      if (fsAppeared || appeared) checkCovered(); else checkCoveredSoon();
      if (fsAppeared) liftForControls(); // subtitles at the top step below the button
    });
  }

  // ---------- the one-time "support the creator" card ----------

  // Under the language switches, once SubSettings.supportAskDue says so: on 3
  // videos at most, and any click on it (the cross too) ends it for good.
  const KOFI = 'https://ko-fi.com/cleedek';
  // Filip's own Stripe link with Alipay (CNY, any amount), in place of Ko-fi for Chinese (Simplified and Traditional).
  const ALIPAY = 'https://buy.stripe.com/7sYdRa1FleEm97lbVecQU00';
  const tipUrl = () => (SubI18n.lang.startsWith('zh') ? ALIPAY : KOFI);
  const STORE = 'https://chromewebstore.google.com/detail/subtitle-overlay/kfiihdconjdcclppmdhopeejkbmkkalo';
  const GITHUB = 'https://github.com/Cleedek/subtitle-overlay';
  const ICON = {
    heart: '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13.5S2 10 2 6a3 3 0 0 1 6-1 3 3 0 0 1 6 1c0 4-6 7.5-6 7.5Z" fill="currentColor"/></svg>',
    share: '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 10V2M5 5l3-3 3 3M3.5 8v5.5h9V8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    star: '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.6l1.95 4.02 4.43.62-3.22 3.1.78 4.4L8 11.65l-3.94 2.09.78-4.4L1.62 6.24l4.43-.62L8 1.6Z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
    github: '<svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>',
    check: '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    close: '<svg width="10" height="10" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3 3 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  };
  // The cards are two, each shown once (SubSettings.supportAskPick picks): after
  // translations (supportAsk) and after subtitles from the audio (supportAskAudio).
  // Each comes as 'full' (the other one never ended) or 'short' (it ended without
  // a tip: only the tip part). After a tip neither comes (tipped, see supportAskPick).
  const ASK_KEYS = ['stats', 'installedAt', 'supportAsk', 'supportAskAudio', 'rateAsk', 'askLast', 'tipped', 'modelAsk'];
  let askData = null; // those keys from storage
  let askNow = null;  // { key, look } the card is filled for
  let askHold = false; // "Copied" on screen: the language switches stay until the card ends
  chrome.storage.local.get(ASK_KEYS).then((v) => { askData = v; }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !askData) return;
    for (const k of ASK_KEYS) if (changes[k]) askData[k] = changes[k].newValue;
    // Ended in another frame or tab: gone here too.
    if (askNow && changes[askNow.key] && (askData[askNow.key] || {}).done && askEl) { askHold = false; askEl.classList.remove('on'); }
  });

  // Due, over subtitles it's about, on a video tall enough (a small one waits
  // for a bigger one), and on one of its 3 pages. A 4th page ends it for good.
  function askWanted() {
    if (!askData || !cues.length || !video) return null;
    if (stageOf(video).getBoundingClientRect().height < 300) return null;
    const pick = SubSettings.supportAskPick(askData, { main: !!original, audio: fromAudio(original) || fromAudio({ file }) });
    if (!pick) return null;
    // At most one asking card a month, whichever it is (SubSettings.askAllowed).
    if (!SubSettings.askAllowed(askData, pick.key)) return null;
    const a = askData[pick.key] || {};
    const pages = a.pages || [];
    const id = SubSettings.fingerprint(String(pageOfSubs()));
    if (!pages.includes(id)) {
      if (pages.length >= SubSettings.SUPPORT_ASK.pages) { endAsk('auto', pick.key); return null; }
      askData[pick.key] = Object.assign({}, a, { pages: pages.concat(id) });
      askData.askLast = SubSettings.askMark(askData.askLast, pick.key); // here at once; the background stores it
      send({ type: 'support-ask', key: pick.key, page: id });
    }
    return pick;
  }

  // via: what ended it ('support', 'share', 'review', 'github', 'close', 'auto').
  function endAsk(via, key) {
    key = key || (askNow && askNow.key) || 'supportAsk';
    if (askData) askData[key] = Object.assign({}, askData[key], { done: true, via, doneAt: Date.now() });
    send({ type: 'support-ask', key, done: true, via });
    askHold = false;
    if (askEl) askEl.classList.remove('on');
  }

  // With the language switches: right under them, compact on a smaller video.
  function updateAsk() {
    if (!askEl) return;
    // "Share it with others?" goes first: the support card waits while it's there.
    const shareOn = langsEl.classList.contains('on') && !!shareAsking && !!video;
    if (shareOn && !shareEl.firstChild) fillShareAsk();
    shareEl.classList.toggle('on', shareOn);
    if (shareOn) stackCard(shareEl, []);
    const pick = langsEl.classList.contains('on') && !shareOn ? askWanted() : null;
    if (pick && (!askNow || askNow.key !== pick.key || askNow.look !== pick.look || !askEl.firstChild)) fillAsk(pick);
    askEl.classList.toggle('on', !!pick);
    if (!pick) return;
    // The switches step down below the fullscreen button at times: right under wherever they are.
    stackCard(askEl, []);
    askEl.classList.toggle('compact', stageOf(video).getBoundingClientRect().height < 500);
  }

  // "14 hours", "45 minutes" in the interface language.
  function audioTime(ms) {
    const [v, unit] = ms < 36e5 ? [Math.max(1, Math.round(ms / 6e4)), 'minute'] : [Math.round(ms / 36e5), 'hour'];
    try { return new Intl.NumberFormat(SubI18n.lang, { style: 'unit', unit, unitDisplay: 'long' }).format(v); }
    catch (e) { return v + (unit === 'hour' ? ' h' : ' min'); }
  }

  function fillAsk(pick) {
    askNow = pick;
    askEl.replaceChildren();
    askEl.className = 'ask';
    const audio = pick.key === 'supportAskAudio';
    const stats = (askData && askData.stats) || {};
    const n = (audio ? stats.audioVideos : stats.videos) || 0;
    const title = audio ? t('{n} videos transcribed from the audio', { n }) : t('{n} videos translated', { n });
    const link = (cls, href, via) => {
      const a = el('a', cls);
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener';
      a.addEventListener('click', () => endAsk(via));
      return a;
    };
    // Copies the store link and turns green with a check for a moment, so it's
    // clear the link is ready to paste; then the card ends.
    const share = (cls, copied) => {
      const b = el('button', cls);
      b.addEventListener('click', async () => {
        if (b.classList.contains('copied')) return;
        try { await navigator.clipboard.writeText(STORE); }
        catch (e) { endAsk('share'); toast(STORE, 6000); return; }
        b.classList.add('copied');
        b.innerHTML = ICON.check;
        b.append(copied);
        askHold = true; // the switches (and the card under them) stay while it shows
        const key = askNow && askNow.key;
        setTimeout(() => { if (!(askData && askData[key] || {}).done) endAsk('share', key); }, 2200);
      });
      return b;
    };
    const photo = (size) => {
      const img = el('img');
      img.src = chrome.runtime.getURL('icons/support/filip.jpg');
      img.width = img.height = size;
      img.alt = '';
      img.addEventListener('error', () => img.remove()); // a page that blocks it: the card works without
      return img;
    };
    const two = (strong, small, tagStrong, tagSmall) => {
      const d = el('div');
      d.append(el(tagStrong || 'b', '', strong), el(tagSmall || 'small', '', small));
      return d;
    };

    const close = el('button', 'x');
    close.innerHTML = ICON.close;
    close.title = close.ariaLabel = t('Close (it won’t come back)');
    close.addEventListener('click', () => endAsk('close'));
    askEl.setAttribute('aria-label', t('Support the creator'));

    const hello = el('div', 'hello');
    hello.append(el('strong', '', title));
    if (audio && stats.audioLines) {
      hello.append(el('span', '', t('That’s {time} of audio and {count} lines. Nice!', { n: stats.audioLines, time: audioTime(stats.audioMs || 0), count: stats.audioLines.toLocaleString(SubI18n.lang) })));
    } else if (!audio && stats.lines) {
      hello.append(el('span', '', t('That’s {count} translated lines. Nice!', { n: stats.lines, count: stats.lines.toLocaleString(SubI18n.lang) })));
    }
    // The why, under a thin line, apart from the numbers.
    const why = pick.look === 'short'
      ? (audio ? 'It runs on your computer and costs you nothing. If it saved you time, a tip would make my day.' : 'I make Subtitle Overlay on my own, for free. If it helps you, a tip would make my day.')
      : (audio ? 'I make Subtitle Overlay on my own, for free. It writes the subtitles down right on your computer, and if that saved you time, any support helps.' : 'I make Subtitle Overlay on my own, for free. Any support helps me keep giving it the care it deserves.');
    const intro = el('p', 'intro', t(why));

    const tile = el('div', 'tile');
    const who = el('div', 'who');
    who.append(photo(38), two(t('Send me any tip you like'), t('No account needed'), 'strong', 'span'));
    const logos = el('img', 'logos');
    const alipay = SubI18n.lang.startsWith('zh');
    logos.src = chrome.runtime.getURL(alipay ? 'icons/support/pay-logos-alipay-dark.svg' : 'icons/support/pay-logos-dark.svg');
    logos.alt = alipay ? 'Alipay, Google Pay, Apple Pay, Visa, Mastercard' : 'Google Pay, Apple Pay, PayPal, Visa, Mastercard';
    logos.addEventListener('error', () => logos.remove());
    const main = link('main', tipUrl(), 'support');
    main.innerHTML = ICON.heart;
    main.append(t('Support the creator'));
    tile.append(who, logos, main, el('span', 'more', t('More ways to pay in the extension popup')));

    // The smaller video's version.
    const compact = el('div', 'compact');
    const cWho = el('div', 'who');
    cWho.append(photo(34), two(title, t('I make it on my own, for free. Will you support me?'), 'strong', 'span'));
    const cMain = link('main', tipUrl(), 'support');
    cMain.innerHTML = ICON.heart;
    cMain.append(t('Support the creator'));
    const links = el('div', 'links');
    const cShare = share('', t('Copied'));
    cShare.textContent = t('Share the link');
    const cReview = link('', STORE + '/reviews', 'review');
    cReview.textContent = t('Write a review');
    const cGh = link('', GITHUB, 'github');
    cGh.textContent = 'GitHub ★';
    links.append(cShare, '·', cReview, '·', cGh);
    compact.append(cWho, cMain, links);

    // B: only the tip part (sharing and the review were offered on the first card).
    if (pick.look === 'short') {
      askEl.append(close, hello, intro, tile, el('p', 'once', t('You’ll only see this once.')), compact);
      return;
    }

    const minor = el('div', 'minor');
    const shareBtn = share('', two(t('Copied'), t('Send it to a friend')));
    shareBtn.innerHTML = ICON.share;
    shareBtn.append(two(t('Share the link'), t('Send it to a friend')));
    const review = link('', STORE + '/reviews', 'review');
    review.innerHTML = ICON.star;
    review.append(two(t('Write a review'), t('In the Chrome Web Store')));
    minor.append(shareBtn, review);

    const gh = link('gh', GITHUB, 'github');
    gh.innerHTML = ICON.github;
    gh.append(t('Or give it a star on GitHub'));

    askEl.append(close, hello, intro, tile, minor, gh, el('p', 'once', t('You’ll only see this once.')), compact);
  }

  // ---------- the one-time "write a review" card ----------

  // Near the end of a translated video (SubSettings.RATE_ASK), on its own in the
  // top right, under the language switches while they show. Stored as rateAsk,
  // shared with the popup's rating card: whichever ends first ends both. Any
  // click on it (the cross too) ends it for good; left alone it comes back at
  // the end of a later video, 3 videos at most.
  let rateWatch = { page: '', ms: 0, at: 0 }; // this video's page and how long it played translated
  let rateTrouble = '';  // the page "Report a problem" was opened on
  let rateShown = '';    // the page the card is on
  let rateCheckAt = 0;
  function rateSoon() {
    const now = performance.now();
    if (now - rateCheckAt < 1000) return;
    const gap = now - rateCheckAt;
    rateCheckAt = now;
    if (!video || !rateEl || !askData || overVideo === 'off') return;
    const page = SubSettings.fingerprint(String(pageOfSubs()));
    if (rateWatch.page !== page) rateWatch = { page, ms: 0 };
    // Played with the translation on screen (a gap over 2 s: the tab slept or the video was paused).
    if (original && visible && cues.length && !video.paused && gap < 2000) rateWatch.ms += gap * (video.playbackRate || 1);
    if (rateShown === page) {
      // Ended in another frame or tab: gone here too (a thank-you stays until its bar runs out).
      if ((askData.rateAsk || {}).done && !rateEl.classList.contains('thanks')) rateEl.classList.remove('on');
      placeRate();
      return;
    }
    if (rateShown) { rateShown = ''; rateEl.classList.remove('on'); } // another video now
    if (!rateWanted(page)) return;
    const r = askData.rateAsk || {};
    const pages = r.pages || [];
    if (!pages.includes(page)) {
      if (pages.length >= SubSettings.RATE_ASK.pages) { endRate('auto'); return; }
      askData.rateAsk = Object.assign({}, r, { pages: pages.concat(page) });
      askData.askLast = SubSettings.askMark(askData.askLast, 'rateAsk');
      send({ type: 'support-ask', key: 'rateAsk', page });
    }
    rateShown = page;
    fillRate();
    placeRate();
  }

  function rateWanted(page) {
    const d = lengthOf(video);
    const due = SubSettings.rateAskDue(askData, {
      translated: !!original && visible && cues.length > 0,
      watchedMs: rateWatch.ms,
      left: Number.isFinite(d) ? d - timeOf(video) : Infinity,
      duration: Number.isFinite(d) ? d : 0,
      trouble: rateTrouble === page,
    });
    if (!due || !SubSettings.askAllowed(askData, 'rateAsk')) return false;
    if (modelShown === page || modelEl.classList.contains('on')) return false; // one card a video
    // The support card or "Share it with others?" on this video go first.
    if (askEl.classList.contains('on') || shareAsking || SubSettings.supportAskPick(askData, { main: !!original, audio: false })) return false;
    return stageOf(video).getBoundingClientRect().height >= 300;
  }

  // Where the cards in the top right corner start: below the player's own buttons there.
  function cornerTop() { return topClear(false, 300); } // a declaration: position() may call it before this line

  function placeRate() {
    if (!rateEl || !rateEl.classList.contains('on')) return;
    stackCard(rateEl, [askEl, shareEl]);
  }

  // via: what ended it ('review', 'problem', 'close', 'auto').
  function endRate(via) {
    if (askData) askData.rateAsk = Object.assign({}, askData.rateAsk, { done: true, via, doneAt: Date.now() });
    send({ type: 'support-ask', key: 'rateAsk', done: true, via });
  }

  function fillRate() {
    rateEl.className = 'ask rate';
    rateEl.replaceChildren();
    rateEl.setAttribute('aria-label', t('Write a review'));
    const stats = askData.stats || {};
    const photo = () => {
      const img = el('img');
      img.src = chrome.runtime.getURL('icons/support/filip.jpg');
      img.width = img.height = 38;
      img.alt = '';
      img.addEventListener('error', () => img.remove());
      return img;
    };
    const close = el('button', 'x');
    close.innerHTML = ICON.close;
    close.title = close.ariaLabel = t('Close (it won’t come back)');
    close.addEventListener('click', () => { endRate('close'); rateEl.classList.remove('on'); });

    const who = el('div', 'who');
    const words = el('div');
    words.append(el('strong', '', t('Hi, Filip here')), el('span', '', t('I make Subtitle Overlay on my own. A short review helps other people find it.')));
    who.append(photo(), words);

    const count = el('div', 'count');
    count.innerHTML = ICON.star.replace('fill="none" stroke="currentColor" stroke-width="1.5"', 'fill="currentColor"');
    const n = stats.videos || 0;
    const line = el('span');
    line.append(el('b', '', t('{n} videos translated', { n })));
    if (stats.lines) line.append(' · ' + t('{n} lines', { n: stats.lines }).replace(String(stats.lines), stats.lines.toLocaleString(SubI18n.lang)));
    count.append(line);

    const main = el('a', 'main', t('Write a review'));
    main.href = STORE + '/reviews';
    main.target = '_blank';
    main.rel = 'noopener';
    main.addEventListener('click', () => { endRate('review'); rateThanks(photo()); });

    const problem = el('button', 'quiet', t('Something not working? Tell me'));
    problem.addEventListener('click', () => { endRate('problem'); rateEl.classList.remove('on'); openWizard(''); });

    rateEl.append(close, who, count, main, problem);
    rateEl.classList.add('on');
  }

  // A thank-you in the card's place; it closes by itself after 6 s (it waits under the mouse).
  function rateThanks(img) {
    rateEl.className = 'ask rate thanks on';
    const close = el('button', 'x');
    close.innerHTML = ICON.close;
    close.title = close.ariaLabel = t('Dismiss');
    close.addEventListener('click', () => rateEl.classList.remove('on'));
    const text = el('div');
    text.append(el('strong', '', t('Thanks, it really helps ♥').replace(/\s+♥$/, '\u00a0♥')));
    const bar = el('span', 'timer');
    bar.addEventListener('animationend', () => rateEl.classList.remove('on'));
    rateEl.replaceChildren(close, img, text, bar);
  }

  // ---------- a better local AI model ----------

  // For people who translate with the model that was our pick before (SubSettings.modelUpgrade)
  // and have it in Ollama: near the end of a video, 3 videos at most. Replace downloads the new
  // one, tries it, and only then deletes the old one (background.js pullModel), also with this
  // page closed. The cross ends it for good; the popup keeps its own "New pick" card.
  // Stored as modelAsk. Progress: storage.session localPull.
  let modelShown = '';     // the page the card is on
  let modelAskedPage = ''; // the page Ollama was asked on
  let modelNews = null;    // { from, to, better }
  let modelCheckAt = 0;
  async function modelSoon() {
    const now = performance.now();
    if (now - modelCheckAt < 1000) return;
    modelCheckAt = now;
    if (!video || !modelEl || !askData || overVideo === 'off') return;
    const page = SubSettings.fingerprint(String(pageOfSubs()));
    if (modelShown === page) { placeModel(); return; }
    if (modelShown) { modelShown = ''; modelEl.classList.remove('on'); } // another video now
    const a = askData.modelAsk || {};
    const pages = a.pages || [];
    if (a.done || modelAskedPage === page || (pages.length >= 3 && !pages.includes(page))) return;
    const d = lengthOf(video);
    const { endShare, endMs } = SubSettings.RATE_ASK;
    if (!original || !visible || !cues.length || !Number.isFinite(d) || d - timeOf(video) > Math.max(d * endShare, endMs / 1000)) return;
    if (stageOf(video).getBoundingClientRect().height < 300) return;
    if ([askEl, rateEl].some((e) => e.classList.contains('on')) || shareAsking) return; // one card a video
    modelAskedPage = page;
    const p = await SubSettings.loadTranslation();
    const news = p.translator === 'local' && SubSettings.modelUpgrade(p.translateTo, p.localModel);
    if (!news) return;
    const { localPull } = await chrome.storage.session.get('localPull');
    const info = await chrome.runtime.sendMessage({ type: 'local-model' }).catch(() => null);
    if (!info || !info.ok || !info.models[news.from] || (localPull && localPull.state === 'running')) return;
    if (page !== SubSettings.fingerprint(String(pageOfSubs())) || rateEl.classList.contains('on')) return;
    modelNews = news;
    modelShown = page;
    if (!pages.includes(page)) {
      askData.modelAsk = Object.assign({}, a, { pages: pages.concat(page) });
      send({ type: 'support-ask', key: 'modelAsk', page });
    }
    fillModel();
    placeModel();
  }
  function placeModel() {
    if (!modelEl || !modelEl.classList.contains('on')) return;
    stackCard(modelEl, [askEl, shareEl]);
  }
  function endModel(via) {
    askData.modelAsk = Object.assign({}, askData.modelAsk, { done: true, via, doneAt: Date.now() });
    send({ type: 'support-ask', key: 'modelAsk', done: true, via });
  }
  // pull: storage.session localPull once Replace was clicked.
  function fillModel(pull) {
    const M = SubSettings.LOCAL_MODELS;
    const from = M[modelNews.from], to = M[modelNews.to];
    const gb = (n) => n.toLocaleString(SubI18n.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const says = (title, text) => {
      const who = el('div', 'who'), words = el('div');
      words.append(el('strong', '', title));
      if (text) words.append(el('span', '', text));
      who.append(words);
      return who;
    };
    const hide = () => modelEl.classList.remove('on');
    const close = el('button', 'x');
    close.innerHTML = ICON.close;
    close.title = close.ariaLabel = pull ? t('Dismiss') : t('Close (it won’t come back)');
    close.addEventListener('click', () => { if (!pull) endModel('close'); hide(); });
    const replace = (label) => {
      const b = el('button', 'main', label);
      b.addEventListener('click', () => {
        if (!pull) endModel('replace');
        fillModel({ state: 'running', completed: 0, total: 0 });
        send({ type: 'ai-pull', model: modelNews.to, replace: modelNews.from });
      });
      return b;
    };
    const parts = [close];
    if (!pull) {
      const n = (from.secs / to.secs).toLocaleString(SubI18n.lang, { maximumFractionDigits: 1 });
      const later = el('button', 'quiet', t('Not now'));
      later.addEventListener('click', hide);
      parts.push(says(t('New local AI model: {model}', { model: to.name }), t('We test new models every month.') + ' ' + t(modelNews.better
        ? 'In your language this one is more accurate than your {old}, and about {n}× faster.'
        : 'In your language this one is as accurate as your {old}, and about {n}× faster.', { old: from.name, n })),
      el('p', 'facts', t('Downloads {size} GB. {old} is deleted only once the new one works.', { size: gb(to.gb), old: from.name })),
      replace(t('Replace the model')), later);
    } else if (pull.state === 'done') {
      parts.push(says('✓ ' + t('Now translating with {model}.', { model: to.name }),
        pull.freed ? t('Deleted, {size} free.', { size: gb(pull.freed / 1e9) + ' GB' }) : ''));
      setTimeout(hide, 10000); // said and gone: nothing to do here
    } else if (pull.state === 'error') {
      parts.push(says(t('The model wasn’t replaced'), pull.error), el('p', 'facts', t('{model} keeps working meanwhile.', { model: from.name })), replace(t('Try again')));
    } else {
      const track = el('div', 'track'), bar = el('i');
      bar.style.width = (pull.total ? Math.min(100, pull.completed / pull.total * 100) : 0) + '%';
      track.append(bar);
      parts.push(says(pull.checking ? t('Trying out {model}…', { model: to.name }) : t('Downloading {model}', { model: to.name }),
        pull.checking || !pull.total ? (pull.checking ? '' : t('Starting the download…')) : t('{done} of {total} GB', { done: gb(pull.completed / 1e9), total: gb(pull.total / 1e9) })),
      track, el('p', 'facts', t('You can close this card.') + ' ' + t('{model} keeps working meanwhile.', { model: from.name })));
    }
    modelEl.setAttribute('aria-label', t('New local AI model: {model}', { model: to.name }));
    modelEl.replaceChildren(...parts);
    if (!pull) modelEl.classList.add('on');
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    const pull = area === 'session' && changes.localPull && changes.localPull.newValue;
    if (pull && pull.replace && modelNews && pull.model === modelNews.to && modelEl && modelEl.classList.contains('on')) fillModel(pull);
  });

  // ---------- help: "turn the site's subtitles on" and "report a problem" ----------

  // Many sites send their subtitles only once you switch them on in their own
  // player. When a video has played a while with sound and none came, a card
  // in the bottom right says so (once per site). After that a small "Help"
  // label shows there while the mouse moves over the video. Both open a short
  // check that fixes the common cases and ends in a problem report, which
  // sends only the site's name and the checks shown (background.js).
  const HELP_AFTER_MS = 10000;
  // The "No subtitles? Help" label: a short nudge, not a fixture. It shows for
  // a moment (moving the mouse doesn't keep it up), then rests for a minute,
  // and stops for that video after a few tries.
  const PILL_SHOW_MS = 2500, PILL_REST_MS = 60000, PILL_MAX = 3;
  const PROBLEMS = {
    no_subs: 'Subtitles don’t show',
    bad_translation: 'Translation is wrong',
    timing: 'Subtitles are out of sync',
    other: 'Something else',
  };
  // Asked before sending "Subtitles don't show": it tells our bug (on) apart from a video
  // with no subtitles (none) or with them painted into the picture (burned). Keys as in the
  // feedback service (extension-feedback, report.js CC).
  const CC_ANSWERS = [['on', 'Yes, and they’re on'], ['wontTurnOn', 'Yes, but they won’t turn on'], ['none', 'No, the video has none'],
    ['burned', 'They’re part of the picture'], ['unknown', 'I don’t know']];
  // What exactly, for the other problems: a few chips, as in report.js DETAILS.
  const DETAILS = {
    bad_translation: { q: 'What’s wrong with the translation?', multi: true, list: [['wrongLanguage', 'A different language'], ['nonsense', 'Doesn’t make sense'],
      ['caps', 'Strange capital letters'], ['terms', 'Technical terms'], ['names', 'Names and titles'], ['missing', 'Parts missing']] },
    timing: { q: 'How are they off?', list: [['late', 'They come late'], ['early', 'They come early'], ['drift', 'They drift apart over time'], ['gone', 'They vanish and come back']] },
    other: { q: 'What’s going on?', multi: true, list: [['vanish', 'Subtitles disappear'], ['inTheWay', 'They get in the way'], ['slow', 'It slows the video down'],
      ['switches', 'The language switches'], ['elsewhere', 'Something else']] },
  };
  // Why the last translation or improvement on this page failed, for the report: a short code
  // from background.js (fail), never the message. "google-": Google's step, else the AI's.
  // One that worked since then isn't a problem any more.
  let failed = null; // { code, page }
  const herePage = () => SubSettings.pageOf(location.href);
  function noteFail(res) { failed = { code: (res && res.code) || 'other', page: herePage() }; }
  function noteWorked(google) { if (failed && failed.code.startsWith('google-') === google) failed = null; }
  const FAILS = { 'no-key': 'No API key', 'bad-key': 'API key not accepted', 'no-model': 'No model chosen', limit: 'Limit used up',
    'no-credit': 'No credit left', region: 'Not available in this country', offline: 'No connection', unreachable: 'Local model not answering',
    refused: 'Local model refused', timeout: 'No answer in time', 'no-lines': 'No lines came back', other: 'Something else' };
  function failLabel(code) {
    const c = code.replace('google-', '');
    return (c === code ? '' : 'Google: ') + (/^http-/.test(c) ? c.replace('http-', 'HTTP ') : t(FAILS[c] || FAILS.other));
  }
  // Only the makers' own model names go into a report, any other name is 'other': a model
  // on your computer or server can be called anything.
  const MODEL_NAME = /^(gemini|gemma|claude|gpt)(-(\d[\d.]{0,9}[a-z]{0,2}|flash|pro|lite|ultra|preview|exp|latest|thinking|it|e\db|opus|sonnet|haiku|fable|mini|nano|turbo|chat|sol|terra|luna))+$/;
  // The translator chosen, what failed last, and whether the lines are the site's automatic captions.
  function translatorFacts() {
    const ai = aiOf(), model = aiModel(), base = baseOf().file, queued = queueJobFor(prefs.translateTo);
    return {
      translator: ai ? prefs.translator : 'google',
      model: !model ? '' : (prefs.translator === 'local' ? SubSettings.LOCAL_MODELS[model] : MODEL_NAME.test(model)) ? model : 'other',
      error: failed && failed.page === herePage() ? failed.code
        : queued && queued.status === 'error' ? queued.code || 'other'
        // Improve doesn't even start without these, so nothing failed yet.
        : ai && ai.key && !prefs[ai.key] ? 'no-key' : ai && !model ? 'no-model' : '',
      // Known on YouTube only (its files are named youtube-…); null elsewhere.
      autoCaptions: base ? (base.asr ? true : base.asr === false && /^youtube-/.test(base.name || '') ? false : null) : offered && offered.yt ? !!offered.asr : null,
    };
  }
  const EMAIL_OK = /^[^\s@<>,;:"]{1,64}@[^\s@<>,;:"]{1,189}\.[^\s@<>,;:".]{2,}$/;
  let helpEl = null;
  let helpVideo = null;   // the video being watched for it
  let helpPlayed = 0;     // ms it played with sound, no subtitles
  let helpArmed = false;  // played long enough: the label may show
  let helpMode = '';      // '' | 'hint' | 'pill' | 'wizard'
  let helpTimer = 0, pillTimer = 0, helpMouseQueued = false;
  let pillShown = 0, pillRestUntil = 0; // per video
  let wiz = null;         // { step, problem, note, sending }
  const hasSubs = () => !!(offered || cues.length);

  const HELP_CSS = `
    :host([data-rtl]) .help { direction: rtl; }
    .help .btn.main, .help .pill i { color: var(--so-ink); }
    .help {
      position: absolute; inset-inline-end: 12px; bottom: max(76px, 14%); display: none; pointer-events: auto;
      font: 500 13px/1.4 "SO Flags", system-ui, -apple-system, "Segoe UI", sans-serif; color: #fff;
    }
    .help.on { display: block; }
    .help button, .help textarea { font: inherit; color: #fff; }
    .help button { cursor: pointer; border: 0; }
    .help .pill {
      display: flex; align-items: center; gap: 7px; padding: 7px 12px 7px 10px; border-radius: 999px;
      background: rgba(20,20,20,.86); font-weight: 600; font-size: 12.5px;
    }
    .help .pill:hover { background: rgba(40,40,40,.95); }
    .help .pill i { font-style: normal; display: grid; place-items: center; width: 18px; height: 18px; border-radius: 50%; background: var(--so-acc); font-size: 11px; font-weight: 800; }
    .help .pill u { text-decoration: none; color: var(--so-soft); }
    .help .card {
      position: relative; width: 300px; max-width: calc(100vw - 24px); max-height: var(--help-max, 420px); overflow: auto;
      display: flex; flex-direction: column; gap: 10px; padding: 14px 12px 12px; border-radius: 12px;
      background: rgba(20,20,20,.94); box-shadow: 0 12px 32px -8px rgba(0,0,0,.6);
      animation: help-in .35s cubic-bezier(.25, 1, .5, 1) both;
    }
    @keyframes help-in { from { opacity: 0; transform: translateY(6px) scale(.98); } }
    @media (prefers-reduced-motion: reduce) { .help .card { animation: none; } }
    .help .head { display: flex; align-items: center; gap: 6px; padding-inline-end: 26px; min-height: 24px; }
    .help .head strong { font-size: 14.5px; font-weight: 700; line-height: 1.3; }
    .help .x, .help .back { display: grid; place-items: center; width: 24px; height: 24px; padding: 0; border-radius: 7px; background: transparent; color: rgba(255,255,255,.65); flex: none; }
    .help .x { position: absolute; top: 10px; inset-inline-end: 8px; }
    .help .x:hover, .help .back:hover { background: rgba(255,255,255,.14); color: #fff; }
    :host([data-rtl]) .help .back svg { transform: scaleX(-1); }
    .help p { margin: 0; }
    .help .lead { font-size: 13.5px; font-weight: 600; }
    .help .soft { font-size: 12px; color: rgba(255,255,255,.7); line-height: 1.45; }
    .help .acts { display: flex; gap: 6px; flex-wrap: wrap; }
    .help .btn { padding: 7px 12px; border-radius: 8px; background: rgba(255,255,255,.14); font-weight: 600; font-size: 12.5px; }
    .help .btn:hover { background: rgba(255,255,255,.24); }
    .help .btn.main { background: var(--so-acc); }
    .help .btn.main:hover { background: var(--so-hover); }
    .help .btn:disabled { opacity: .6; cursor: default; }
    .help .link { align-self: flex-start; padding: 2px 4px; margin: -4px -4px 0; border-radius: 5px; background: none; color: rgba(255,255,255,.55); font-size: 11.5px; }
    .help .link:hover { color: #fff; background: rgba(255,255,255,.1); }
    .help .chips { display: flex; flex-direction: column; gap: 6px; }
    .help .chip { text-align: start; padding: 9px 11px; border-radius: 9px; background: rgba(255,255,255,.08); font-weight: 600; }
    .help .chip:hover { background: rgba(255,255,255,.16); }
    .help .steps { display: flex; flex-direction: column; gap: 9px; margin: 0; padding: 0; list-style: none; }
    .help .steps li { display: grid; grid-template-columns: 20px 1fr; gap: 8px; align-items: start; }
    .help .dot { width: 18px; height: 18px; border-radius: 50%; display: grid; place-items: center; font-size: 10.5px; font-weight: 800; margin-top: 1px; }
    .help .dot.ok { background: rgba(134,239,172,.18); color: #86efac; }
    .help .dot.now { background: rgba(252,211,77,.2); color: #fcd34d; }
    .help .dot.todo { box-shadow: inset 0 0 0 1.5px rgba(255,255,255,.28); color: rgba(255,255,255,.6); }
    .help .steps b { display: block; font-weight: 600; }
    .help .steps small { display: block; margin-top: 2px; font-size: 11.5px; color: rgba(255,255,255,.66); line-height: 1.45; }
    .help .steps .btn { margin-top: 6px; padding: 4px 10px; font-size: 11.5px; }
    .help .good { display: flex; gap: 8px; align-items: center; padding: 9px 10px; border-radius: 9px; background: rgba(134,239,172,.12); color: #bbf7d0; font-weight: 600; }
    .help dl { display: grid; grid-template-columns: auto 1fr; gap: 3px 10px; margin: 0; padding: 9px 10px; border-radius: 9px; background: rgba(255,255,255,.07); font-size: 12px; }
    .help dt { color: rgba(255,255,255,.6); }
    .help dd { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
    .help textarea {
      resize: vertical; min-height: 56px; padding: 8px 10px; border-radius: 9px; border: 1px solid rgba(255,255,255,.16);
      background: rgba(255,255,255,.06); font-size: 12.5px;
    }
    .help textarea:focus, .help input[type=email]:focus { outline: 2px solid var(--so-acc); outline-offset: 0; border-color: transparent; }
    .help .q { font-size: 12.5px; font-weight: 700; }
    .help .q small { font-weight: 500; color: rgba(255,255,255,.55); }
    .help .opts { display: flex; flex-wrap: wrap; gap: 5px; }
    .help .opt { padding: 5px 10px; border-radius: 999px; background: rgba(255,255,255,.08); box-shadow: inset 0 0 0 1px rgba(255,255,255,.14); font-size: 12px; font-weight: 600; text-align: start; }
    .help .opt:hover { background: rgba(255,255,255,.16); }
    .help .opt[aria-pressed="true"] { background: var(--so-acc); box-shadow: none; color: var(--so-ink); }
    .help .tip { display: flex; flex-direction: column; align-items: flex-start; gap: 7px; padding: 9px 10px; border-radius: 9px; background: rgba(255,255,255,.08); font-size: 12px; line-height: 1.45; }
    .help .check { display: flex; gap: 8px; align-items: flex-start; font-size: 12.5px; font-weight: 600; cursor: pointer; }
    .help .check input { margin: 2px 0 0; accent-color: var(--so-acc); }
    .help input[type=email] { padding: 8px 10px; border-radius: 9px; border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.06); font-size: 12.5px; color: #fff; }
    .help input[type=email][aria-invalid=true] { border-color: #fca5a5; }
    .help .field { display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; font-weight: 600; }
    .help .field > :is(textarea, input) { font-weight: 400; }
    .help .bad { color: #fca5a5; }
    .help button:focus-visible { outline: 2px solid var(--so-focus); outline-offset: 2px; }
  `;
  const BACK_SVG = '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function ensureHelp() {
    ensureHost();
    if (helpEl) return;
    const style = document.createElement('style');
    style.textContent = hoverCss(HELP_CSS);
    helpEl = el('div', 'help');
    helpEl.setAttribute('role', 'dialog');
    // Clicks and keys stay ours: no pause, no fullscreen, no player shortcuts while typing.
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'keydown', 'keyup', 'keypress', 'wheel']) {
      helpEl.addEventListener(type, (e) => e.stopPropagation());
    }
    helpEl.addEventListener('mouseleave', () => { if (helpMode === 'pill') hidePillSoon(800); });
    shadow.append(style, helpEl);
  }

  // A video plays somewhere on the page: watch it for a while. "timeupdate"
  // too, for a video that started before this script did (autoplay).
  function onHelpPlay(e) {
    const v = e.target;
    if (!(v instanceof HTMLVideoElement) || off || hasSubs()) return;
    if (v === helpVideo && helpTimer) return;
    if (v !== helpVideo) {
      if (helpVideo && helpVideo.isConnected && isPlaying(helpVideo) && area(helpVideo) >= area(v)) return; // a preview next to the main one
      helpVideo = v; helpPlayed = 0; helpArmed = false; pillShown = 0; pillRestUntil = 0;
    }
    if (!helpTimer && isPlaying(v)) helpTimer = setInterval(helpWatch, 1000);
  }
  document.addEventListener('playing', onHelpPlay, true);
  document.addEventListener('timeupdate', onHelpPlay, true);

  function stopHelpWatch() {
    clearInterval(helpTimer);
    helpTimer = 0;
  }

  function helpWatch() {
    if (helpMode === 'wizard') renderWizard(); // its checks follow what happens
    const v = helpVideo;
    if (!v || !v.isConnected || off) { if (helpMode !== 'wizard') stopHelpWatch(); return; }
    if (hasSubs()) {
      if (helpMode === 'hint' || helpMode === 'pill') hideHelp();
      helpArmed = false;
      helpPlayed = 0;
      if (helpMode !== 'wizard') stopHelpWatch();
      return;
    }
    if (!isPlaying(v)) { if (helpMode !== 'wizard') stopHelpWatch(); return; } // the next "playing" starts it again
    const watching = audible(v) && area(v) > 0 && !smallPlayer(v)
      && !(v.closest && v.closest('.ad-showing')) && document.visibilityState === 'visible';
    if (!watching) return;
    helpPlayed += 1000;
    noSubsWatch(v);
    if (!helpArmed && helpPlayed >= HELP_AFTER_MS) armHelp(v);
  }

  async function armHelp(v) {
    helpArmed = true;
    const r = stageOf(v).getBoundingClientRect();
    if (r.width < 360 || r.height < 200) return; // a preview or a small embed
    if (video !== v && !cues.length) attach(v); // the overlay sits over this video
    ensureHelp();
    position(true);
    enableHelpMouse(true);
    const st = await chrome.storage.local.get(['helpSites', 'helpOff']).catch(() => ({}));
    if (hasSubs() || helpMode || overVideo === 'off') return;
    const sites = Array.isArray(st.helpSites) ? st.helpSites : [];
    if (st.helpOff || !site || sites.includes(site)) return;
    if (noSubsUp || await noSubsKind(v)) return; // the "no subtitles" card says it
    if (hasSubs() || helpMode) return;
    chrome.storage.local.set({ helpSites: sites.concat(site).slice(-200) }).catch(() => {});
    showHint();
  }

  function enableHelpMouse(on) {
    document[on ? 'addEventListener' : 'removeEventListener']('mousemove', onHelpMouse, { passive: true, capture: true });
  }
  function onHelpMouse(e) {
    if (helpMouseQueued || overVideo === 'off' || !helpArmed || helpMode || noSubsUp || hasSubs() || !helpVideo || off) return;
    if (pillShown >= PILL_MAX || Date.now() < pillRestUntil) return;
    helpMouseQueued = true;
    requestAnimationFrame(() => {
      helpMouseQueued = false;
      if (smallPlayer(helpVideo)) return;
      const r = stageOf(helpVideo).getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
      showPill();
    });
  }

  function setHelp(mode, nodes) {
    ensureHelp();
    helpMode = mode;
    helpEl.replaceChildren(...nodes);
    helpEl.classList.toggle('on', !!mode);
    if (!mode) return;
    if (video) position(true);
    const h = stageOf(video || helpVideo).getBoundingClientRect().height;
    helpEl.style.setProperty('--help-max', Math.max(200, Math.round(h * 0.86 - 76)) + 'px');
    checkCovered();
  }
  function hideHelp() {
    clearTimeout(pillTimer);
    wiz = null;
    if (helpEl) setHelp('', []);
  }

  function button(cls, text, onClick) {
    const b = el('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }
  function closeButton(onClick) {
    const b = button('x', '', onClick);
    b.innerHTML = ICON.close;
    b.title = t('Close');
    b.setAttribute('aria-label', t('Close'));
    return b;
  }

  // The card once per site: turn the subtitles on in the player.
  function showHint() {
    const card = el('div', 'card');
    card.setAttribute('aria-label', t('Turn on subtitles in the player'));
    const head = el('div', 'head');
    head.append(el('strong', '', t('Turn on subtitles in the player')));
    const never = button('link', t('Don’t show this again'), () => {
      chrome.storage.local.set({ helpOff: true }).catch(() => {});
      hideHelp();
    });
    card.append(closeButton(hideHelp), head,
      el('p', 'lead', t('Then I’ll translate them: {lang}', { lang: langLabel(prefs.translateTo) })),
      el('p', 'soft', t('Some sites send their subtitles only once you turn them on in their player. Until then I can’t see them. Any language works.')));
    const acts = el('div', 'acts');
    acts.append(button('btn main', t('Got it'), hideHelp), button('btn', t('Still nothing?'), () => openWizard('no_subs')));
    card.append(acts, never);
    setHelp('hint', [card]);
  }

  // The small label while the mouse moves over a video without subtitles.
  function showPill() {
    if (helpMode) return;
    const pill = button('pill', '', () => openWizard('no_subs'));
    pill.append(el('i', '', '?'), t('No subtitles?'), ' ', el('u', '', t('Help')));
    setHelp('pill', [pill]);
    pillShown += 1;
    hidePillSoon(PILL_SHOW_MS);
  }
  function hidePillSoon(ms) {
    clearTimeout(pillTimer);
    pillTimer = setTimeout(() => {
      if (helpMode !== 'pill') return;
      if (hovered(helpEl)) return hidePillSoon(800);
      pillRestUntil = Date.now() + PILL_REST_MS;
      hideHelp();
    }, ms);
  }

  // ---------- "This video has no subtitles" card ----------

  // Automatic mode, a real video that has played 10 s with sound, and no subtitles
  // anywhere: the card offers to write them from the audio. Where the player has a CC
  // button it says to try that first, as some sites send subtitles only then. On YouTube
  // only when the video's own list of captions is empty. It can be dragged and snaps to
  // the corners and side middles. Design: mockups/no-subs-on-video.html.
  const NO_SUBS_MS = 10000;
  const NO_SUBS_SPOTS = ['tl', 'tr', 'ml', 'mr', 'bl', 'br'], NO_SUBS_GAP = 14;
  let noSubsEl = null;
  let noSubsUp = null;    // { v, page, len } the card is up for
  let noSubsPlay = { v: null, page: '', len: 0, ms: 0, tries: 0 }; // the video being watched for it
  let noSubsSpot = 'br';  // where it was dragged last (kept for all sites)
  let noSubsSites = null; // sites where it's off ("Don't show here", and the cross in the popup's card)
  let noSubsClosed = [];  // videos it was closed on: [fingerprint of the page, length in seconds]
  let noSubsPos = { x: 0, y: 0 }, noSubsBar = 76, noSubsTimer = 0, noSubsSize = null;
  chrome.storage.local.get(['noSubsHidden', 'noSubsClosed', 'noSubsSpot']).then((v) => {
    noSubsSites = Array.isArray(v.noSubsHidden) ? v.noSubsHidden : [];
    noSubsClosed = (Array.isArray(v.noSubsClosed) ? v.noSubsClosed : []).concat(noSubsClosed);
    if (NO_SUBS_SPOTS.includes(v.noSubsSpot)) noSubsSpot = v.noSubsSpot;
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.noSubsHidden) noSubsSites = changes.noSubsHidden.newValue || [];
    if (changes.noSubsClosed) noSubsClosed = changes.noSubsClosed.newValue || [];
    if (changes.noSubsSpot && NO_SUBS_SPOTS.includes(changes.noSubsSpot.newValue)) { noSubsSpot = changes.noSubsSpot.newValue; placeNoSubs(false); }
    if (noSubsUp && (changes.noSubsHidden || changes.noSubsClosed)) noSubsCheck();
  });

  const noSubsPage = () => SubSettings.fingerprint(String(SubSettings.pageOf(location.href)));
  // A live stream's length grows, so it never stays the same video for 10 s.
  const sameNoSubs = (s, v) => s.v === v && s.page === noSubsPage() && Math.abs(lengthOf(v) - s.len) <= 2;

  // "Make them from the audio" was pressed for this video in YouTube's menu (youtube-menu.js).
  let audioAsked = '';
  chrome.storage.session.get('audio-ask:' + SubSettings.pageOf(location.href)).then((v) => {
    if (Object.keys(v).length) { audioAsked = SubSettings.pageOf(location.href); chrome.storage.session.remove('audio-ask:' + audioAsked); }
  }).catch(() => {});

  // "Translate subtitles" was pressed for this video in YouTube's menu, but an ad came
  // first (youtube-menu.js): it goes the way of automatic mode here, also with that off.
  let whenOpened = [], openedId = '';
  if (/(^|\.)youtube\.com$/.test(location.hostname)) {
    SubSettings.loadWhenOpened().then((list) => { whenOpened = list; }).catch(() => {});
    chrome.storage.onChanged.addListener((c, where) => { if (where === 'local' && c.whenOpened) whenOpened = c.whenOpened.newValue || []; });
  }
  function askedToTranslate() {
    const id = SubSettings.youTubeId(location.href);
    if (id && whenOpened.includes(id)) openedId = id;
    return !!id && id === openedId; // also after it was taken off the list
  }

  // What can be told at once: a film or a clip of its own, not an ad, a live
  // stream, a preview or a background loop, and nothing loaded or on its way.
  function noSubsMay(v) {
    const d = lengthOf(v), page = noSubsPage();
    const asked = !!audioAsked && audioAsked === SubSettings.pageOf(location.href);
    if (off || (overVideo === 'off' && !asked) || !prefsLoaded || !site || !noSubsSites || (!asked && (!prefs.autoTranslate || noSubsSites.includes(site)))) return false;
    if (hasSubs() || waiting.length || liveOn || restorePending || helpMode) return false;
    if (!(d >= 60 && d < 12 * 3600) || v.loop || v.webkitAudioDecodedByteCount === 0 || !v.isConnected || !area(v) || smallPlayer(v)) return false;
    if (v.closest('.ad-showing, .jw-flag-ads, .vjs-ad-playing') || /(^|\.)(imasdk\.googleapis|doubleclick)\./.test(location.hostname)) return false;
    if (!asked && noSubsClosed.some(([p, len]) => p === page && Math.abs(len - d) <= 2)) return false;
    // Subtitles the page has: read by the player already, or files listed with the video.
    if ([...v.textTracks].some((x) => /subtitles|captions/.test(x.kind) && x.cues && x.cues.length)) return false;
    if (v.querySelector('track[src]:not([kind=chapters], [kind=metadata], [kind=descriptions])')) return false;
    return !queueJobs.some((j) => j && j.page && SubSettings.pageOf(j.page) === SubSettings.pageOf(location.href));
  }

  // YouTube's list of the video's captions, from the page itself (youtube-hook.js).
  function youTubeInfo() {
    let info = null;
    const got = (e) => { try { info = JSON.parse(e.detail); } catch (err) { /* no list */ } };
    document.addEventListener('subtitle-overlay-yt-tracks', got);
    document.dispatchEvent(new CustomEvent('subtitle-overlay-yt-tracks-ask'));
    document.removeEventListener('subtitle-overlay-yt-tracks', got);
    return info && info.v && info.v === SubSettings.youTubeId(location.href) ? info : null;
  }
  function noSubsYouTube() {
    const info = youTubeInfo();
    return !!info && !info.live && !info.tracks.length;
  }

  // The player's own CC or subtitles button, also while its bar is faded out.
  const CC_WORDS = /caption|subtitle|\bcc\b|untertitel|sous-titre|titulk|subt[ií]t|sottotitol|legenda|napisy|ondertitel|undertext|undertekst|tekstity|altyaz|субтитр|字幕|자막/i;
  // Elements lying over the video or on the bar right under it, also inside open shadow roots.
  function onPlayer(v, selector) {
    const r = v.getBoundingClientRect(), hits = [];
    const walk = (root) => {
      for (const n of root.querySelectorAll(selector)) {
        const b = n.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2;
        if (b.width && b.height && x > r.left && x < r.right && y > r.top && y < r.bottom + 60 && n !== host) hits.push(n);
      }
      for (const n of root.querySelectorAll('*')) if (n.shadowRoot) walk(n.shadowRoot);
    };
    walk(document);
    return hits;
  }
  const CC_KINDS = 'button, a, [role=button], [role=switch], [role=menuitemcheckbox], media-captions-button';
  function isCcButton(b) {
    const icon = onReddit && b.querySelector('[icon-name]'); // Reddit names its icons, also where the label is translated
    return !b.disabled && b.getAttribute('aria-disabled') !== 'true'
      && CC_WORDS.test([b.localName, b.getAttribute('aria-label'), b.title, b.getAttribute('data-testid'), b.getAttribute('data-plyr'), b.getAttribute('class'), icon && icon.getAttribute('icon-name'), (b.textContent || '').length < 25 ? b.textContent : ''].join(' '));
  }
  function hasCcButton(v) {
    if (v.controls && [...v.textTracks].some((x) => /subtitles|captions/.test(x.kind))) return true; // the browser's own player
    return onPlayer(v, CC_KINDS).some(isCcButton);
  }

  // '' (no card), 'audio', or 'cc': the player's button first, then the audio.
  async function noSubsKind(v) {
    if (!noSubsMay(v) || !SubSettings.audioOffered(prefs.translateTo)) return '';
    const yt = /(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname);
    if (yt && !noSubsYouTube()) return '';
    const tab = await send({ type: 'no-subs-check' });
    if (!tab || tab.subs || tab.listening || !noSubsMay(v)) return '';
    noSubsDownload = tab.download || '';
    // Said in your language already (known from the stream): only the deaf need it written down.
    if (tab.audio.length && !settings.forDeaf && tab.audio.every((l) => SubLib.langMatch(l, prefs.translateTo))) return '';
    return !yt && hasCcButton(v) ? 'cc' : 'audio';
  }

  // Once a second while a video plays with sound and without subtitles (helpWatch).
  async function noSubsWatch(v) {
    if (noSubsUp) return;
    const p = noSubsPlay;
    if (!sameNoSubs(p, v)) { noSubsPlay = { v, page: noSubsPage(), len: lengthOf(v), ms: 0, tries: 0 }; return; }
    p.ms += 1000;
    // Asked again a little later if not yet: the page may still be starting, or the video is too small.
    if (p.ms < NO_SUBS_MS * (p.tries + 1) || p.tries >= 6) return;
    p.tries++;
    const kind = await noSubsKind(v);
    if (kind && !noSubsUp && p === noSubsPlay && sameNoSubs(p, v)) showNoSubs(v, kind);
  }

  // ---------- 30 seconds to try, right from the card ----------

  // The player's own sound (captureStream), so one click on the card is enough: no window of
  // the extension needed. Works while the video or the tab is muted. Throws where the player
  // won't give it (another site's file, protected films): then the popup is the way (noSubsBlocked).
  // onBlock gets a quarter of a second at a time, 16 kHz.
  const SOUND_RATE = 16000;
  function pageSound(v, onBlock) {
    const stream = v.captureStream();
    const ctx = new AudioContext({ sampleRate: SOUND_RATE });
    // Not an AudioWorklet: its file would have to pass the page's own rules on scripts.
    const node = ctx.createScriptProcessor(4096, 1, 1);
    const joined = new Map();
    // A jump or another quality can bring a new sound track.
    const join = () => {
      for (const track of stream.getAudioTracks()) {
        if (joined.has(track.id)) continue;
        const src = ctx.createMediaStreamSource(new MediaStream([track]));
        src.connect(node);
        joined.set(track.id, src);
      }
    };
    join();
    stream.addEventListener('addtrack', join);
    node.onaudioprocess = (e) => onBlock(Float32Array.from(e.inputBuffer.getChannelData(0)), joined.size > 0);
    node.connect(ctx.destination); // plays nothing: its output stays empty
    ctx.resume().catch(() => {});
    return { stop() {
      node.onaudioprocess = null;
      stream.removeEventListener('addtrack', join);
      for (const track of stream.getTracks()) track.stop();
      ctx.close().catch(() => {});
    } };
  }
  // Blocks of sound as 16-bit numbers in text, the way they can be sent to offscreen.js.
  function pcm64(blocks) {
    const out = new Int16Array(blocks.reduce((n, b) => n + b.length, 0));
    let i = 0;
    for (const b of blocks) for (const x of b) out[i++] = Math.max(-1, Math.min(1, x)) * 32767;
    return SubLib.bytesToBase64(new Uint8Array(out.buffer));
  }

  // The card's steps (noSubsUp.step): '' the offer, 'wait' listening and getting the model,
  // 'ready', 'sample' playing it, 'verdict', 'whole' the whole video, 'queue' its translation,
  // 'done'; 'none' no one talked, 'fail', 'blocked'. Design: mockups/no-subs-sample-flow.html.
  const TRIAL_S = 30;
  let noSubsDownload = ''; // "560 MB" while the speech model isn't on this computer yet
  let trial = null; // the sample: { v, sound, blocks, n, marks, last, silent, from, to, lines, pct, … }

  function noSubsStep(step) {
    noSubsUp.step = step;
    fillNoSubs(step);
    noSubsEl.classList.toggle('on', step !== 'sample'); // nothing over the picture while it plays
    paintNoSubs();
    placeNoSubs(false);
  }

  function startTrial() {
    if (trial) return;
    const v = noSubsUp.v;
    trial = { v, sound: null, blocks: [], n: 0, marks: [], last: null, silent: 0, from: 0, to: 0, back: 0, lines: [], pct: 0, ready: !noSubsDownload, loadAt: 0, sentAt: 0 };
    try { trial.sound = pageSound(v, trialHeard); } catch (e) { noSubsBlocked(); return; }
    if (v.paused) v.play().catch(() => {});
    noSubsStep('wait');
    loadTrial();
  }
  // The model gets ready while the page listens; the sound goes to it when both are there.
  async function loadTrial() {
    const mine = trial;
    mine.loadAt = Date.now();
    mine.loaded = false;
    mine.sentAt = 0;
    const r = await send({ type: 'sample-load' });
    if (trial !== mine) return;
    if (!r || !r.ok) { trialFailed(); return; }
    mine.loaded = true;
    sendTrial();
  }
  function sendTrial() {
    if (!trial.loaded || trial.sound || trial.sentAt) return;
    trial.sentAt = Date.now();
    send({ target: 'offscreen', type: 'sample-heard', b64: pcm64(trial.blocks) });
  }
  const adOver = (v) => !!v.closest('.ad-showing, .jw-flag-ads, .vjs-ad-playing');
  function trialHeard(block, hasTrack) {
    const T = trial, v = T && T.v;
    if (!T || !T.sound || v.paused || v.seeking || adOver(v)) return;
    const now = Date.now(), at = timeOf(v), rate = v.playbackRate, secs = block.length / SOUND_RATE;
    // Jumped somewhere else: the 30 seconds start again there.
    if (T.last && (at < T.last.t - 0.5 || at > T.last.t + ((now - T.last.at) / 1000) * rate + 1.5)) Object.assign(T, { blocks: [], n: 0, marks: [] });
    T.last = { t: at, at: now };
    // Nothing at all, not even noise: a protected film, or no sound track. The popup can still listen.
    if (block.some((x) => x !== 0)) T.silent = -Infinity;
    else if ((T.silent += secs) > (hasTrack ? 10 : 2)) { noSubsBlocked(); return; }
    T.marks.push({ n: T.n, t: at - secs * rate, rate });
    T.blocks.push(block);
    T.n += block.length;
    if (T.n < TRIAL_S * SOUND_RATE) return;
    T.from = Math.max(0, T.marks[0].t);
    T.to = at;
    T.sound.stop();
    T.sound = null;
    sendTrial();
  }
  // The video's time (ms) at a moment of the 30 seconds (also at another speed, or paused in between).
  function trialTime(ms) {
    const n = (ms / 1000) * SOUND_RATE;
    let m = trial.marks[0];
    for (const x of trial.marks) { if (x.n > n) break; m = x; }
    return (m.t + ((n - m.n) / SOUND_RATE) * m.rate) * 1000 - settings.offset;
  }
  function trialNews(msg) {
    if (!trial || !noSubsUp || noSubsUp.step !== 'wait') return;
    if (msg.type === 'sample-progress') { if (msg.ready) trial.ready = true; else trial.pct = msg.pct; }
    else if (msg.type === 'sample-failed') { console.warn('Subtitle Overlay:', msg.error); trialFailed(); }
    else trialDone(msg);
  }
  function trialFailed() {
    if (noSubsUp && noSubsUp.step === 'wait') noSubsStep('fail');
  }
  async function trialDone({ parts, lang }) {
    const mine = trial;
    parts = parts.filter((p) => !(p.speech < 0.3)); // music, mostly: Whisper makes something up for it (see doubtOf)
    if (!parts.length) { noSubsStep('none'); return; }
    let texts = parts.map((p) => p.text);
    if (!lang || !SubLib.langMatch(lang, prefs.translateTo)) {
      const r = await send({ type: 'translate', to: prefs.translateTo, texts });
      if (trial !== mine) return;
      if (!r || !r.ok) { trialFailed(); return; }
      texts = r.texts;
    }
    mine.lines = readable(parts.flatMap((p, i) => splitLong(texts[i] || p.text, trialTime(p.from), Math.max(trialTime(p.from) + 1000, trialTime(p.to)))));
    if (noSubsUp && noSubsUp.step === 'wait') noSubsStep('ready');
  }
  // Back to where it listened, with the lines on the video. They are only shown: not
  // kept for the page, not shared.
  function playTrial() {
    const T = trial, v = T.v;
    T.back = timeOf(v);
    T.wasPaused = v.paused;
    T.landed = false;
    cues = T.lines;
    file = { name: 'Live.vtt', b64: SubLib.bytesToBase64(new TextEncoder().encode(SubLib.toVTT(cues))), encoding: 'utf-8', usedEncoding: 'utf-8', live: true, sample: true };
    loadedOn = location.href;
    visible = true;
    noSubsStep('sample');
    jumpTo(v, T.from);
    v.play().catch(() => {});
    lastKey = '';
    position(true);
    render(true);
    kick();
  }
  function trialPlayed() {
    const T = trial, v = T.v, at = timeOf(v);
    if (v.seeking || adOver(v)) return;
    if (!T.landed) { T.landed = Math.abs(at - T.from) < 3; return; }
    if (at >= T.from - 2 && at < T.to) return;
    clearSubs();
    if (at >= T.to && at < T.to + 3) { // to its end; you jumped elsewhere yourself: it stays there
      jumpTo(v, T.back);
      if (T.wasPaused) v.pause();
    }
    noSubsStep('verdict');
  }
  function endTrial() {
    if (!trial) return;
    if (trial.sound) trial.sound.stop();
    trial = null;
    if (file && file.sample) clearSubs();
    send({ target: 'offscreen', type: 'sample-stop' });
  }

  async function wholeVideo() {
    if (trial.sound) trial.sound.stop();
    trial = null; // the model stays loaded: the whole video goes on with it
    const up = noSubsUp;
    up.since = Date.now();
    noSubsStep('whole');
    const r = await send({ type: 'live-start-page' });
    if (noSubsUp !== up || (r && r.ok)) return;
    hideNoSubs();
    toast((r && r.error) || t('Live subtitles stopped'), 8000);
  }
  // Twice a second: does this step still belong to the video?
  function stepGoesOn() {
    const { v, step } = noSubsUp;
    if (off || !v.isConnected) return false;
    if (adOver(v)) return true; // it goes on after the ad
    if (!sameNoSubs(noSubsUp, v)) return false;
    if (step === 'whole') {
      // Over without lines for the queue (an error, which has its own message).
      if (liveOn) noSubsUp.gone = 0;
      else if (noSubsUp.gone != null && ++noSubsUp.gone > 8) return false;
    } else if (step === 'queue') {
      const job = queueJobs.find((j) => j && j.added >= noSubsUp.since && j.page && SubSettings.pageOf(j.page) === SubSettings.pageOf(location.href));
      if (job && job.status === 'error') return false;
      if (job && job.status === 'done') noSubsStep('done');
    } else if (step !== 'done') {
      // Subtitles turned up after all: better than ours.
      if (offered || waiting.length || liveOn || (cues.length && !(file && file.sample))) return false;
      if (step === 'sample') trialPlayed();
    }
    paintNoSubs();
    return true;
  }
  // What moves in the card: how long it takes yet.
  function paintNoSubs() {
    const { v, step } = noSubsUp, bar = noSubsEl.querySelector('.bar i'), title = noSubsEl.querySelector('strong');
    if (!bar) return;
    let text, share;
    if (step === 'wait') {
      const T = trial, heard = T.sound ? T.n / SOUND_RATE : TRIAL_S;
      const listen = (TRIAL_S - heard) / (v.playbackRate || 1);
      const load = T.ready ? 0 : T.pct >= 8 ? ((Date.now() - T.loadAt) / 1000) * (100 / T.pct - 1) : 90;
      let left = Math.max(listen, load);
      // A guess that wavers around a minute: it goes up again only when it's clearly longer.
      if (left > T.told && left < T.told + 45) left = T.told;
      T.told = left;
      share = Math.min(heard / TRIAL_S, T.ready ? 1 : T.pct / 100);
      text = T.sound && v.paused ? t('Press Play: {n} more seconds needed', { n: Math.ceil(listen) })
        : left >= 60 ? t('Sample ready in about {n} min', { n: Math.ceil(left / 60) }) : left > 3 ? t('Sample ready in under a minute') : t('Almost ready');
    } else if (step === 'whole') {
      const at = liveOn ? timeOf(v) : 0;
      share = at / noSubsUp.len;
      // The rest of the video, and about a minute of translating; to five minutes, as it's a guess.
      const five = 5 * 60000, end = Date.now() + ((noSubsUp.len - at) / (v.playbackRate || 1) + 60) * 1000;
      text = t('Ready around {time}', { time: new Date(Math.ceil(end / five) * five).toLocaleTimeString(SubI18n.lang, { hour: 'numeric', minute: '2-digit' }) });
    } else share = 1;
    bar.style.width = Math.round(share * 1000) / 10 + '%';
    if (text && title.textContent !== text) title.textContent = text;
  }

  const NO_SUBS_CSS = `
    :host([data-rtl]) .nosubs { direction: rtl; }
    .nosubs {
      position: absolute; left: 0; top: 0; width: 292px; box-sizing: border-box; display: none; flex-direction: column; gap: 10px;
      padding: 14px; border-radius: 12px; background: rgba(20,20,20,.94); box-shadow: 0 12px 32px -8px rgba(0,0,0,.6);
      font: 500 13px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; color: #fff; text-align: start;
      pointer-events: auto; cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none;
    }
    .nosubs.on { display: flex; animation: nosubs-in .3s ease-out both; }
    @keyframes nosubs-in { from { opacity: 0; } }
    .nosubs.tight { visibility: hidden; } /* no room for it without covering the controls */
    .nosubs.glide { transition: transform .4s cubic-bezier(.22, 1, .36, 1); }
    .nosubs.dragging { cursor: grabbing; box-shadow: 0 20px 44px -8px rgba(0,0,0,.75); }
    @media (prefers-reduced-motion: reduce) { .nosubs.on { animation: none; } .nosubs.glide { transition: none; } }
    .nosubs strong { font-size: 14.5px; font-weight: 700; padding-inline-end: 26px; }
    .nosubs p { margin: 0; color: rgba(255,255,255,.75); font-size: 12.5px; }
    .nosubs button { margin: 0; border: 0; border-radius: 8px; font: inherit; font-size: 13px; font-weight: 600; color: #fff; cursor: pointer; }
    .nosubs .go { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 9px 12px; background: var(--so-acc); color: var(--so-ink); }
    .nosubs .go:hover { background: var(--so-hover); }
    .nosubs .go svg { flex: none; }
    .nosubs .quiet { align-self: center; padding: 2px 8px; background: none; color: rgba(255,255,255,.6); font-size: 12px; font-weight: 500; }
    .nosubs .quiet:hover { color: #fff; }
    .nosubs .x { position: absolute; top: 9px; inset-inline-end: 9px; width: 26px; height: 26px; padding: 0; display: grid; place-items: center; border-radius: 7px; background: none; color: rgba(255,255,255,.65); }
    .nosubs .x:hover { background: rgba(255,255,255,.14); color: #fff; }
    .nosubs button:focus-visible { outline: 2px solid var(--so-focus); outline-offset: 2px; }
    .nosubs.pill { width: auto; flex-direction: row; align-items: center; padding: 9px 9px 9px 12px; font-size: 12.5px; font-variant-numeric: tabular-nums; }
    .nosubs.pill strong { font: inherit; padding: 0; }
    .nosubs.pill .x { position: static; }
    .nosubs.pill .bar { width: 64px; }
    .nosubs .bar { flex: none; height: 5px; border-radius: 5px; background: rgba(255,255,255,.2); overflow: hidden; }
    .nosubs .bar i { display: block; height: 100%; width: 0; background: var(--so-acc); }
    /* Side by side; one under the other where a language needs more room. */
    .nosubs .row { display: flex; flex-wrap: wrap; gap: 8px; }
    .nosubs .row .go { flex: 1000 0 auto; }
    .nosubs .row .ghost { flex: 1 0 auto; }
    .nosubs .ghost { padding: 9px 12px; background: rgba(255,255,255,.12); }
    .nosubs .ghost:hover { background: rgba(255,255,255,.2); }
    .nosubs p.note { color: rgba(255,255,255,.65); font-size: 12px; }
    .nosubs .cc { display: inline-grid; place-items: center; min-width: 22px; height: 16px; box-sizing: border-box; padding: 0 3px; border-radius: 3px; border: 1.5px solid currentColor; font-size: 9.5px; font-weight: 800; line-height: 1; color: #fff; vertical-align: middle; position: relative; top: -1px; }
  `;

  function showNoSubs(v, kind) {
    if (video !== v) attach(v); // the overlay sits over this video
    ensureHost();
    if (!noSubsEl) {
      const style = document.createElement('style');
      style.textContent = hoverCss(NO_SUBS_CSS);
      noSubsEl = el('div', 'nosubs');
      noSubsEl.setAttribute('role', 'dialog');
      for (const type of ['pointerdown', 'mousedown', 'pointermove', 'mousemove', 'pointerup', 'mouseup', 'click', 'dblclick', 'keydown', 'keyup', 'keypress', 'wheel']) noSubsEl.addEventListener(type, (e) => e.stopPropagation());
      noSubsEl.addEventListener('pointerdown', dragNoSubs);
      shadow.append(style, noSubsEl);
      noSubsSize = new ResizeObserver(() => placeNoSubs(false));
      noSubsSize.observe(host);
      noSubsSize.observe(noSubsEl);
    }
    noSubsUp = { v, page: noSubsPage(), len: lengthOf(v), step: '' };
    // The hint to turn subtitles on in the player would say the same on the next video.
    chrome.storage.local.get('helpSites').then(({ helpSites }) => {
      const list = Array.isArray(helpSites) ? helpSites : [];
      if (!list.includes(site)) chrome.storage.local.set({ helpSites: list.concat(site).slice(-200) });
    }).catch(() => {});
    fillNoSubs(kind);
    noSubsEl.classList.add('on');
    placeHost();
    position(true);
    measureNoSubsBar();
    placeNoSubs(false);
    checkCovered();
    clearInterval(noSubsTimer);
    noSubsTimer = setInterval(noSubsCheck, 500);
  }

  const SOUND_ICON = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 7v2M5 4.5v7M8 2v12M11 4.5v7M14 7v2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>';
  // 'cc' and 'audio' are the offer; the rest are the steps above.
  function fillNoSubs(kind) {
    const go = (text, onClick, icon) => { const b = button('go', '', onClick); b.innerHTML = icon || ''; b.append(el('span', '', text)); return b; };
    const bar = () => { const b = el('div', 'bar'); b.append(el('i')); return b; };
    const close = () => closeNoSubs(true);
    let title, nodes;
    if (kind === 'wait') {
      title = t('Almost ready');
      nodes = [el('strong', '', title), bar(), closeButton(close)];
    } else if (kind === 'ready') {
      title = t('Your sample is ready');
      nodes = [el('p', '', t('It goes back to {time} for 30 seconds, then returns here.', { time: clock(trial.from * 1000) })), go(t('Play the sample'), playTrial)];
    } else if (kind === 'verdict') {
      title = t('Good enough?');
      const row = el('div', 'row');
      row.append(go(t('Do the whole video'), wholeVideo), button('ghost', t('No, thanks'), close));
      nodes = [el('p', '', t('The whole video takes about {n} minutes. It plays from the start without sound.', { n: Math.ceil(noSubsUp.len / 60) })), row];
    } else if (kind === 'whole') {
      title = t('Ready around {time}', { time: '' }).trim();
      nodes = [bar(), el('p', '', t('Keep this tab open and use the others as usual. I’ll let you know.')), button('quiet', t('Stop and use what’s done'), () => send({ type: 'live-stop' }))];
    } else if (kind === 'queue') {
      title = t('Translating…');
      nodes = [el('p', '', t('Keep this tab open and use the others as usual. I’ll let you know.'))];
    } else if (kind === 'done') {
      title = t('Subtitles are ready');
      nodes = [go(t('Play from the start'), playWhole)];
    } else if (kind === 'none') {
      title = t('No one talked');
      nodes = [el('p', '', t('I heard no words in these 30 seconds. Try it where people talk.')), go(t('Try again'), () => { endTrial(); startTrial(); })];
    } else if (kind === 'fail') {
      const net = !trial.ready;
      title = t(net ? 'The download stopped' : 'The sample didn’t work');
      nodes = [el('p', '', t(net ? 'Your 30 seconds are saved. Check your connection and try again.' : 'Your 30 seconds are saved.')), go(t('Try again'), () => { noSubsStep('wait'); loadTrial(); })];
    } else if (kind === 'blocked') {
      title = t('One more click');
      nodes = [el('p', '', t('This player doesn’t let me listen from here. Open Subtitle Overlay in the browser toolbar and press the highlighted button.')), go(t('Got it'), () => closeNoSubs(false))];
    } else {
      title = t(kind === 'cc' ? 'No subtitles yet' : 'This video has no subtitles');
      // "Try [CC] in the player first…": the key is drawn where {cc} stands.
      const text = el('p');
      const [before, after] = t(kind === 'cc' ? 'Try {cc} in the player first. Nothing there? I can write them from the sound. Try 30 seconds and see if they’re good enough.'
        : 'I can write them from the sound. Try 30 seconds and see if they’re good enough.').split('{cc}');
      text.append(before);
      if (after != null) text.append(el('span', 'cc', 'CC'), after);
      nodes = [text, go(t('Try 30 seconds'), startTrial, SOUND_ICON),
        ...(noSubsDownload ? [el('p', 'note', t('Downloads {size}, only the first time.', { size: noSubsDownload }))] : []),
        button('quiet', t('Don’t show here'), () => {
          noSubsSites = [site, ...(noSubsSites || []).filter((s) => s !== site)].slice(0, 100);
          chrome.storage.local.set({ noSubsHidden: noSubsSites }).catch(() => {});
          hideNoSubs();
        })];
    }
    if (kind !== 'wait') nodes.unshift(closeButton(kind === 'whole' || kind === 'queue' || kind === 'done' ? hideNoSubs : close), el('strong', '', title));
    noSubsEl.classList.toggle('pill', kind === 'wait');
    noSubsEl.setAttribute('aria-label', title);
    noSubsEl.replaceChildren(...nodes);
  }

  // The queue kept the finished subtitles for this page: they go on screen, from the start.
  async function playWhole() {
    const v = noSubsUp.v;
    hideNoSubs();
    const record = await memRecord();
    if (record) restoreRecord(record, v);
    jumpTo(v, 0);
    v.play().catch(() => {});
  }

  // The player doesn't give its sound to the page. Chrome lets only the extension's window,
  // opened from the toolbar, listen to a tab (a window opened from here with action.openPopup()
  // is refused, tested in Chrome 159). So the card says where to go, and the button is lit up
  // there (popup.js audioNudge).
  function noSubsBlocked() {
    endTrial();
    chrome.storage.local.set({ audioNudge: Date.now() }).catch(() => {});
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); // the toolbar is hidden there
    noSubsStep('blocked');
  }

  // keep: also after a reload (the cross). "Got it" is only for now: nothing may have been started.
  function closeNoSubs(keep) {
    if (noSubsUp) {
      noSubsClosed = [[noSubsUp.page, Math.round(noSubsUp.len)], ...noSubsClosed].slice(0, 100);
      if (keep) chrome.storage.local.set({ noSubsClosed }).catch(() => {});
    }
    pillShown = PILL_MAX; // no "No subtitles? Help" right after it either
    hideNoSubs();
  }
  function hideNoSubs() {
    clearInterval(noSubsTimer);
    endTrial();
    noSubsUp = null;
    noSubsPlay = { v: null, page: '', len: 0, ms: 0, tries: 0 }; // another 10 s before it may come again
    if (noSubsEl) noSubsEl.classList.remove('on');
  }
  // Subtitles turned up, an ad or another video started, the audio is being written down: it goes.
  function noSubsCheck() {
    if (!noSubsUp) return;
    if (noSubsUp.step ? !stepGoesOn() : !sameNoSubs(noSubsUp, noSubsUp.v) || !noSubsMay(noSubsUp.v)) hideNoSubs();
    else checkCoveredSoon();
  }

  // How much of the bottom the player's controls take: from the top of its progress
  // line or buttons, as they lie when shown (they keep their place while faded out).
  function measureNoSubsBar() {
    const v = noSubsUp && noSubsUp.v;
    if (!v) return;
    const b = host.getBoundingClientRect();
    const tops = onPlayer(v, '[role=slider], input[type=range], progress, button, .ytp-chrome-bottom')
      .map((n) => n.getBoundingClientRect()).filter((r) => r.height < 90 && r.top > b.bottom - 130 && r.top < b.bottom).map((r) => b.bottom - r.top);
    noSubsBar = Math.max(v.controls ? 84 : 64, ...tops.map((h) => Math.round(h) + 10));
  }
  function noSubsAt(spot) {
    const W = host.clientWidth, H = host.clientHeight, w = noSubsEl.offsetWidth, h = noSubsEl.offsetHeight;
    return { x: spot[1] === 'l' ? NO_SUBS_GAP : W - w - NO_SUBS_GAP,
      y: spot[0] === 't' ? topClear(spot[1] === 'l', w) : Math.max(NO_SUBS_GAP, spot[0] === 'b' ? H - h - noSubsBar : Math.min((H - h) / 2, H - h - noSubsBar)) };
  }
  const moveNoSubs = () => { noSubsEl.style.transform = `translate(${Math.round(noSubsPos.x)}px, ${Math.round(noSubsPos.y)}px)`; };
  function placeNoSubs(glide) {
    if (!noSubsUp || !noSubsEl || noSubsEl.classList.contains('dragging')) return;
    noSubsEl.classList.toggle('tight', host.clientWidth < noSubsEl.offsetWidth + 2 * NO_SUBS_GAP || host.clientHeight < noSubsEl.offsetHeight + NO_SUBS_GAP + noSubsBar);
    noSubsPos = noSubsAt(noSubsSpot);
    noSubsEl.classList.toggle('glide', glide);
    moveNoSubs();
  }
  // Drag and snap from Stage (stage-ui.js draggable): a quick flick counts where it was heading.
  function dragNoSubs(e) {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    const card = noSubsEl;
    card.setPointerCapture(e.pointerId);
    const start = { x: e.clientX - noSubsPos.x, y: e.clientY - noSubsPos.y };
    const trail = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }];
    card.classList.remove('glide');
    card.classList.add('dragging');
    const move = (ev) => {
      noSubsPos = { x: ev.clientX - start.x, y: ev.clientY - start.y };
      moveNoSubs();
      trail.push({ x: ev.clientX, y: ev.clientY, t: ev.timeStamp });
      if (trail.length > 6) trail.shift();
    };
    const up = (ev) => {
      card.removeEventListener('pointermove', move);
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) card.removeEventListener(type, up);
      card.classList.remove('dragging');
      const a = trail[0], b = trail[trail.length - 1], dt = Math.max(1, b.t - a.t);
      const flick = trail.length < 2 || ev.timeStamp - b.t > 90 ? 0 : 180 / dt; // stopped before letting go: no flick
      const x = noSubsPos.x + (b.x - a.x) * flick, y = noSubsPos.y + (b.y - a.y) * flick;
      const far = (s) => { const p = noSubsAt(s); return Math.hypot(p.x - x, p.y - y); };
      const spot = NO_SUBS_SPOTS.reduce((m, s) => (far(s) < far(m) ? s : m));
      if (spot !== noSubsSpot) { noSubsSpot = spot; chrome.storage.local.set({ noSubsSpot }).catch(() => {}); }
      placeNoSubs(true);
    };
    card.addEventListener('pointermove', move);
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) card.addEventListener(type, up);
  }
  // The overlay follows the video by itself only while subtitles show; the card needs it too.
  const followNoSubs = () => { if (noSubsUp) position(false); };
  window.addEventListener('resize', followNoSubs);
  window.addEventListener('scroll', followNoSubs, { capture: true, passive: true });
  document.addEventListener('fullscreenchange', () => {
    if (!noSubsUp) return;
    placeHost();
    // The player lays its controls out again first.
    for (const ms of [0, 300]) setTimeout(() => { if (noSubsUp) { position(true); measureNoSubsBar(); placeNoSubs(false); } }, ms);
  });

  // ---------- the check and the report ----------

  function openWizard(problem) {
    rateTrouble = rateWatch.page; // a problem on this video: no review card on it
    ensureHelp();
    helpEl.dataset.key = helpEl.dataset.step = '';
    wiz = { step: problem ? (problem === 'other' ? 'send' : 'check') : 'pick', problem: problem || '', note: '', from: problem ? 'video' : 'langs',
      cc: '', details: [], notify: false, email: '', emailBad: false, audioBack: 'check' };
    if (!helpTimer) helpTimer = setInterval(helpWatch, 1000);
    renderWizard();
    const first = helpEl.querySelector('.chip, .btn.main, textarea');
    if (first) first.focus({ preventScroll: true });
  }

  function step(dotKind, mark, title, note, extra) {
    const li = el('li');
    const body = el('div');
    body.append(el('b', '', title));
    if (note) body.append(el('small', '', note));
    if (extra) body.append(extra);
    li.append(el('span', 'dot ' + dotKind, mark), body);
    return li;
  }

  function renderWizard() {
    if (!wiz) return;
    // Re-drawing every second would throw away what you type and where the focus is.
    if (wiz.step === 'send' || wiz.step === 'sent' || wiz.step === 'failed' || wiz.step === 'audio') {
      if (helpMode === 'wizard' && helpEl.dataset.step === wiz.step) return;
    }
    const key = wiz.step + ':' + hasSubs() + ':' + !!(video || helpVideo);
    if (helpMode === 'wizard' && helpEl.dataset.key === key) return;
    helpEl.dataset.key = key;
    helpEl.dataset.step = wiz.step;

    const card = el('div', 'card');
    const head = el('div', 'head');
    if (wiz.step === 'check' || wiz.step === 'send' || wiz.step === 'failed' || wiz.step === 'audio') {
      const back = button('back', '', () => {
        wiz.step = wiz.step === 'audio' ? wiz.audioBack : wiz.step === 'check' || !wiz.problem || wiz.problem === 'other' ? 'pick' : 'check';
        if (wiz.step === 'pick') wiz.problem = '';
        renderWizard();
      });
      back.innerHTML = BACK_SVG;
      back.title = t('Back');
      back.setAttribute('aria-label', t('Back'));
      head.append(back);
    }
    const titles = { pick: 'What’s wrong?', check: 'Let’s try to fix it', send: 'Send a report', sent: 'Thank you', failed: 'Couldn’t send it', audio: 'Subtitles from the audio' };
    head.append(el('strong', '', t(titles[wiz.step])));
    card.setAttribute('aria-label', t(titles[wiz.step]));
    card.append(closeButton(hideHelp), head);

    if (wiz.step === 'pick') {
      const chips = el('div', 'chips');
      for (const [k, label] of Object.entries(PROBLEMS)) {
        chips.append(button('chip', t(label), () => {
          wiz.problem = k;
          wiz.step = k === 'other' ? 'send' : 'check';
          renderWizard();
        }));
      }
      card.append(chips);
    } else if (wiz.step === 'check') {
      card.append(...checkFor(wiz.problem));
    } else if (wiz.step === 'send') {
      card.append(...sendForm());
    } else if (wiz.step === 'audio') {
      card.append(...audioInfo());
    } else if (wiz.step === 'sent') {
      card.append(el('p', 'soft', t('Only the site’s name, your answers and a few technical details were sent. I look at every site that comes up, and the most reported ones first.')));
      if (wiz.notify && wiz.email) card.append(el('p', 'soft', t('I’ll write to you once it’s fixed.')));
      const acts = el('div', 'acts');
      acts.append(button('btn main', t('Close'), hideHelp));
      card.append(acts);
    } else if (wiz.step === 'failed') {
      card.append(el('p', 'soft', t('Check your connection and try again in a moment.')));
      const acts = el('div', 'acts');
      acts.append(button('btn main', t('Try again'), () => { wiz.step = 'send'; sendReport(); }), button('btn', t('Close'), hideHelp));
      card.append(acts);
    }
    setHelp('wizard', [card]);
  }

  function checkFor(problem) {
    const out = [];
    const acts = el('div', 'acts');
    const report = (label) => button('btn' + (label ? '' : ' main'), t(label || 'Still nothing, report it'), () => { wiz.step = 'send'; renderWizard(); });
    if (problem === 'no_subs') {
      if (hasSubs()) {
        const good = el('div', 'good');
        good.append('✓ ', t('It works now. The subtitles arrived.'));
        out.push(good);
        acts.append(button('btn main', t('Close'), hideHelp), report('Report it anyway'));
        out.push(acts);
        return out;
      }
      const list = el('ol', 'steps');
      const hasVideo = !!(video || helpVideo);
      list.append(
        step(hasVideo ? 'ok' : 'now', hasVideo ? '✓' : '!', t(hasVideo ? 'Video found' : 'No video found yet'), hasVideo ? '' : t('Start the video, then open this again.')),
        step('now', '2', t('Turn on subtitles in the player'), t('Use the CC or Subtitles button in the site’s player and let the video play a few seconds. This check updates by itself.')),
        step('todo', '3', t('Still nothing? Reload the page'), t('Needed after the extension updates. Then start the video again.'),
          button('btn', t('Reload page'), () => location.reload())),
      );
      if (SubSettings.audioOffered(prefs.translateTo)) {
        list.append(step('todo', '4', t('Video has no subtitles?'), t('I can write them from the audio, then translate them.'),
          button('btn', t('Subtitles from the audio'), () => openAudio('check'))));
      }
      out.push(list);
      acts.append(report());
    } else {
      // Shared subtitles on screen: reporting them (3 reports hide them for everyone) and Google's version back.
      const sharedOn = problem === 'bad_translation' && [[cues, original && file.translatedTo], [secondCues(), secondLanguage()]]
        .find(([list]) => list && aiState.get(list) && aiState.get(list).shared);
      if (sharedOn) {
        const [list, lang] = sharedOn;
        const info = aiState.get(list).shared;
        out.push(el('p', 'soft', t('These are shared subtitles from user #{tag}.', { tag: info.tag })));
        const fix = el('div', 'acts');
        fix.append(button('btn main', t('Report them and go back to Google'), () => {
          send({ type: 'share-report', id: info.id });
          backToGoogle(lang, list);
          hideHelp();
          toast(t('Thanks, reported. Back to Google’s version.'), 3500);
        }));
        out.push(fix);
      }
      const tips = problem === 'timing'
        ? [['Shift the subtitles', 'Open the extension and use Sync to move them earlier or later.']]
        : [['Try Improve with AI', 'In the language switches over the video or in the extension. AI translation reads the whole scene, so it sounds more natural.'],
          ['Check the language', 'The language you translate into is in the extension, on the Subtitles tab.']];
      const list = el('ol', 'steps');
      tips.forEach(([title, note], i) => list.append(step('todo', String(i + 1), t(title), t(note))));
      out.push(list);
      acts.append(report('Report it'));
    }
    out.push(acts);
    return out;
  }

  function reportData() {
    return {
      site,
      problem: wiz.problem || 'other',
      checks: { video: !!(video || helpVideo), siteSubs: hasSubs() },
      translateTo: prefs.translateTo || '',
      lang: SubI18n.lang,
      note: wiz.note.trim(),
      cc: wiz.problem === 'no_subs' ? wiz.cc : '',
      details: DETAILS[wiz.problem] ? wiz.details : [],
      email: wiz.notify ? wiz.email.trim() : '',
      ...wiz.facts,
    };
  }

  // Redraws the send step (it is kept as it is while typing, see renderWizard).
  function redrawSend() { helpEl.dataset.step = helpEl.dataset.key = ''; renderWizard(); }

  function opts(list, isOn, onPick) {
    const row = el('div', 'opts');
    for (const [key, label] of list) {
      const b = button('opt', t(label), () => onPick(key));
      b.setAttribute('aria-pressed', String(isOn(key)));
      row.append(b);
    }
    return row;
  }

  // "Video has no subtitles?": what making them from the audio takes. It starts in the
  // extension's window (Chrome lets only that listen to a tab), so this says where, and
  // the popup lights up its button when opened in the next few minutes (popup.js audioNudge).
  function openAudio(from) {
    wiz.audioBack = from;
    wiz.step = 'audio';
    chrome.storage.local.set({ audioNudge: Date.now() }).catch(() => {});
    renderWizard();
  }
  function audioInfo() {
    const model = SubSettings.AUDIO_MODELS[prefs.audioModel] || SubSettings.AUDIO_MODELS.balanced;
    const list = el('ol', 'steps');
    list.append(
      step('todo', '1', t('It takes about as long as the video'), t('The video plays muted in this tab from start to end. You can use other tabs meanwhile.')),
      step('todo', '2', t('The first time, a speech model downloads'), t('{size}, only once. The speech is written down on this computer.', { size: model.size })),
      step('now', '3', t('Start it in the extension'), t('Click the Subtitle Overlay icon in the browser toolbar and choose Make subtitles from the audio. It’s highlighted there for a few minutes.')),
    );
    const acts = el('div', 'acts');
    acts.append(button('btn main', t('Got it'), hideHelp));
    return [el('p', 'lead', t('I’ll listen to the video, write down what’s said and translate it into {lang}.', { lang: langLabel(prefs.translateTo) })), list, acts];
  }

  function sendForm() {
    wiz.facts = translatorFacts(); // read once here, so what goes out is what you see
    const d = reportData();
    const yes = t('Yes'), no = t('No');
    const dl = el('dl');
    for (const [k, v] of [['Site', d.site], ['Problem', t(PROBLEMS[d.problem])], ['Video', d.checks.video ? yes : no],
      ['Subtitles from the site', d.checks.siteSubs ? yes : no],
      ...(d.autoCaptions == null ? [] : [['YouTube auto captions', d.autoCaptions ? yes : no]]),
      ['Translator', [d.translator === 'google' ? 'Google' : d.translator === 'local' ? t('Local model') : SubSettings.AI[d.translator].name,
        d.model === 'other' ? t('Another model') : d.model].filter(Boolean).join(' · ')],
      ...(d.error ? [['Last error', failLabel(d.error)]] : []),
      ['Version', chrome.runtime.getManifest().version]]) {
      dl.append(el('dt', '', t(k)), el('dd', '', v));
    }
    const out = [dl];
    if (d.problem === 'no_subs') {
      out.push(el('p', 'q', t('Does the player have a CC or Subtitles button?')),
        opts(CC_ANSWERS, (k) => wiz.cc === k, (k) => { wiz.cc = wiz.cc === k ? '' : k; redrawSend(); }));
      if ((wiz.cc === 'none' || wiz.cc === 'burned') && SubSettings.audioOffered(prefs.translateTo)) {
        const tip = el('div', 'tip');
        tip.append(el('span', '', t(wiz.cc === 'none' ? 'Then I can make them from the audio. No report needed.' : 'I can’t read subtitles that are part of the picture. Subtitles from the audio can help.')),
          button('btn main', t('Subtitles from the audio'), () => openAudio('send')));
        out.push(tip);
      }
    } else if (DETAILS[d.problem]) {
      const a = DETAILS[d.problem];
      const q = el('p', 'q', t(a.q));
      if (a.multi) q.append(' ', el('small', '', t('(pick any)')));
      out.push(q, opts(a.list, (k) => wiz.details.includes(k), (k) => {
        wiz.details = wiz.details.includes(k) ? wiz.details.filter((x) => x !== k) : a.multi ? [...wiz.details, k] : [k];
        redrawSend();
      }));
    }
    const note = el('textarea');
    note.rows = 2;
    note.maxLength = 1000;
    note.value = wiz.note;
    note.addEventListener('input', () => { wiz.note = note.value; });
    // "Let me know when it's fixed": the only way to hear back, so it says what the address is for.
    const notify = el('input');
    notify.type = 'checkbox';
    notify.checked = wiz.notify;
    notify.addEventListener('change', () => { wiz.notify = notify.checked; redrawSend(); if (wiz.notify) helpEl.querySelector('input[type=email]')?.focus({ preventScroll: true }); });
    const notifyRow = el('label', 'check');
    notifyRow.append(notify, el('span', '', t('Let me know when it’s fixed on {site}', { site: d.site })));
    const noteRow = el('label', 'field');
    noteRow.append(el('span', '', t('Anything to add? (optional)')), note);
    out.push(noteRow, notifyRow);
    if (wiz.notify) {
      const mail = el('input');
      mail.type = 'email';
      mail.autocomplete = 'email';
      mail.value = wiz.email;
      const hint = el('p');
      hint.id = 'so-mailhint';
      hint.setAttribute('role', 'status');
      mail.setAttribute('aria-describedby', hint.id);
      // Changed in place: a redraw on blur would take Send away from under the click that caused it.
      const mark = (bad) => {
        wiz.emailBad = bad;
        mail.setAttribute('aria-invalid', String(bad));
        hint.className = 'soft' + (bad ? ' bad' : '');
        hint.textContent = t(bad ? 'This email doesn’t look right.' : 'Only to write to you about this.');
      };
      mark(!!wiz.emailBad);
      mail.addEventListener('input', () => { wiz.email = mail.value; if (wiz.emailBad) mark(false); });
      mail.addEventListener('blur', () => { const v = mail.value.trim(); if (wiz && v && !EMAIL_OK.test(v)) { mark(true); hint.scrollIntoView({ block: 'nearest' }); } });
      const mailRow = el('label', 'field');
      mailRow.append(el('span', '', t('Your email')), mail);
      out.push(mailRow, hint);
    }
    const acts = el('div', 'acts');
    const go = button('btn main', t('Send'), sendReport);
    const answered = d.problem !== 'no_subs' || !!wiz.cc;
    go.disabled = !!wiz.sending || !site || !answered;
    acts.append(go);
    out.push(acts);
    if (!answered) out.push(el('p', 'soft', t('Pick one answer. I don’t know is fine too.')));
    out.push(el('p', 'soft', t('Only the site’s name and the details above are sent, never the page address or what you watch.')));
    return out;
  }

  async function sendReport() {
    if (!wiz || wiz.sending) return;
    if (wiz.notify && wiz.email.trim() && !EMAIL_OK.test(wiz.email.trim())) { wiz.emailBad = true; redrawSend(); helpEl.querySelector('input[type=email]')?.focus(); return; }
    wiz.sending = true;
    const go = helpEl.querySelector('.btn.main');
    if (go) { go.disabled = true; go.textContent = t('Sending…'); }
    const res = await send({ type: 'report-problem', report: reportData() });
    if (!wiz) return;
    wiz.sending = false;
    wiz.step = res && res.ok ? 'sent' : 'failed';
    renderWizard();
  }

  window.addEventListener('scroll', () => helpMode && !cues.length && position(false), { capture: true, passive: true });

  // ---------- language switches (dual subtitles) ----------

  const cap = (s) => s.charAt(0).toLocaleUpperCase(SubI18n.lang) + s.slice(1);
  function langLabel(code) {
    return code ? (SubSettings.flag(code) + ' ' + cap(SubSettings.languageName(code))).trim() : t('Original');
  }

  // One language on or off (its switch over the video, or its shortcut). The
  // page remembers it, so a reload keeps it off; one switched on is translated
  // now if it wasn't yet. True when it is on now.
  function flipLang(second) {
    mainOffHabit = false;
    const on = second ? (dualVisible = !dualVisible) : (visible = !visible);
    // The last one switched off: everything is off now, like after Alt + S or
    // YouTube's CC button, and switching back on with those brings back this one.
    shownBefore = anyOn() ? null : { visible: visible || !second, dualVisible: dualVisible || second };
    saveLangsOff();
    lastKey = '';
    position(true);
    render(true);
    ensureSecond();
    rememberFile();
    return on;
  }

  // The names of the main and the second subtitles, with their flags.
  function langLabels() {
    const mainLang = original ? file.translatedTo : origLang;
    const secondLang = secondWanted() === 'orig' ? origLang : secondWanted();
    return { main: langLabel(mainLang), second: langLabel(secondLang) };
  }

  // ---------- the language menu in that card ----------
  // The arrow in a row: the languages you used lately, or all of them with a search
  // when there are fewer than three. A pick is saved, so the popup shows it too.
  // Design: mockups/language-switch-on-video.html, 1D.
  let langMenu = null; // { second, all, keys, drawn }: whose menu is open; keys: opened from the keyboard

  // The codes on screen, as the list of languages has them ("en-US" -> "en"). said: the second ones are what was said.
  function langCodes(hasSecond) {
    const known = (code) => (SubSettings.LANGUAGES.find((l) => l[0] === code) || (code && SubSettings.LANGUAGES.find((l) => sameLanguage(code, l[0]))) || [''])[0];
    const orig = known(origLang);
    return {
      orig, main: original ? known(file.translatedTo) : orig,
      second: !hasSecond ? '' : secondWanted() === 'orig' ? orig || 'orig' : secondWanted(),
      said: !!original && fromAudio(original) && prefs.audioSecond !== false,
    };
  }
  // By name, so each keeps its place in the menu. The ones on screen, yours and the original's are always there.
  function langsKnown(names) {
    const must = [names.main, names.second, prefs.translateTo, names.orig].filter((c) => c && c !== 'orig');
    return [...new Set(must.concat(recentLangs))].slice(0, 5).sort(byLangName);
  }
  const byLangName = (a, b) => SubSettings.languageName(a).localeCompare(SubSettings.languageName(b), SubI18n.lang);
  function langIcon(path) {
    const box = el('span');
    box.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + path + '"/></svg>';
    return box.firstChild;
  }

  function openLangMenu(menu) {
    const was = langMenu;
    langMenu = menu && { second: menu.second, all: menu.all, keys: menu.keys };
    showLangs();
    if (!langMenu) {
      // Back to the arrow only for the keyboard: after a click Space should still pause the video.
      const arrow = was && was.keys && langsEl.querySelector('.lang-arrow[data-second=' + was.second + ']');
      if (arrow) arrow.focus({ preventScroll: true });
      return;
    }
    const first = langMenu.all ? langsEl.querySelector('.lang-all input') : langMenu.keys && langsEl.querySelector('.lang-item');
    if (first) first.focus({ preventScroll: true });
  }
  // A click anywhere else closes it.
  window.addEventListener('pointerdown', (e) => { if (langMenu && e.target !== host && !e.composedPath().includes(host)) openLangMenu(null); }, true);

  function langItem(names, code) {
    const second = langMenu.second;
    const now = code === (second ? names.second : names.main);
    const swap = !now && !names.said && !!names.main && code === (second ? names.main : names.second);
    const b = button('lang-item', '', () => pickLang(names, code));
    if (now) b.setAttribute('aria-current', 'true');
    const tick = el('span', 'tick');
    if (now) tick.append(langIcon('M2 6.5 4.8 9 10 3.5'));
    b.append(tick, el('span', 'name', langLabel(code === 'orig' ? '' : code)));
    if (swap) b.append(el('span', 'why', t('Swap')));
    else if (code === names.orig) b.append(el('span', 'why', t('Original')));
    return b;
  }

  // All languages in place of the switches: the known ones first, then the rest by name.
  function langAll(names, label) {
    const wrap = el('div', 'lang-all');
    const known = langsKnown(names), short = known.length > 2;
    const back = button('lang-back', '', () => openLangMenu(short ? Object.assign({}, langMenu, { all: false }) : null));
    back.setAttribute('aria-label', t('Back'));
    back.append(langIcon('M7.5 2.5 4 6l3.5 3.5'), el('span', 'name', label));
    const find = el('input');
    find.type = 'text';
    find.placeholder = t('Search');
    find.setAttribute('aria-label', t('Search'));
    const list = el('div', 'lang-list');
    // The original in a language we don't know (or don't have) can still be the second one.
    const top = langMenu.second && !names.orig ? ['orig'].concat(known) : known;
    const plain = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const own = (code) => { try { return new Intl.DisplayNames([code], { type: 'language' }).of(code); } catch (e) { return ''; } };
    const rest = SubSettings.LANGUAGES.map((l) => l[0]).sort(byLangName);
    const fill = () => {
      const q = plain(find.value.trim());
      // Found by its name in the interface's language, in its own, in English, or by its code.
      const hits = q && rest.filter((c) => [SubSettings.languageName(c), own(c), SubSettings.LANGUAGES.find((l) => l[0] === c)[1], c]
        .some((n) => plain(n).startsWith(q) || plain(n).split(/[\s(]+/).some((w) => w.startsWith(q))));
      if (hits) list.replaceChildren(...(hits.length ? hits.map((c) => langItem(names, c)) : [el('div', 'none', t('No language found'))]));
      else list.replaceChildren(el('div', 'sec', t(short ? 'Recent' : 'Suggested')), ...top.map((c) => langItem(names, c)),
        el('div', 'sec', t('All languages')), ...rest.filter((c) => !known.includes(c)).map((c) => langItem(names, c)));
      list.scrollTop = 0;
    };
    find.addEventListener('input', () => { fill(); keepLangs(8000); });
    fill();
    wrap.append(back, find, list);
    return wrap;
  }

  function langKeys(e) {
    if (!langMenu) return;
    keepLangs(8000); // the mouse may rest elsewhere while you type
    const items = [...langsEl.querySelectorAll('.lang-item, .lang-more')];
    const at = items.indexOf(shadow.activeElement);
    if (e.key === 'Escape') openLangMenu(null);
    else if (e.key === 'Enter' && !e.isComposing && shadow.activeElement && shadow.activeElement.tagName === 'INPUT') { if (shadow.activeElement.value.trim() && items[0]) items[0].click(); }
    else if (e.key === 'ArrowDown' && items.length) items[Math.min(at + 1, items.length - 1)].focus();
    else if (e.key === 'ArrowUp' && items.length) items[Math.max(at - 1, 0)].focus();
    else return;
    e.preventDefault();
  }

  // Saved like a pick in the popup; what is on the video changes right away.
  // The other row's language: the two swap.
  async function pickLang(names, code) {
    const { second } = langMenu;
    const now = second ? names.second : names.main, other = second ? names.main : names.second;
    openLangMenu(null);
    // A language picked is one you want to see.
    if (!(second ? dualVisible : visible)) { if (names.second) flipLang(second); else runAction(ACTIONS.toggle); }
    if (code === now) return showLangs();
    const swap = !names.said && !!other && code === other;
    // The original's language is kept as "original", so the next film has its own there.
    const patch = !second ? { translateTo: code } : { secondLang: code === names.orig ? 'orig' : code };
    if (swap) Object.assign(patch, second ? { translateTo: now } : { secondLang: now === names.orig ? 'orig' : now });
    if (patch.translateTo === 'orig') return showLangs(); // the original's language isn't known: nothing to swap it with
    Object.assign(prefs, await SubSettings.saveTranslation(patch));
    if (patch.translateTo) await relanguage(patch.translateTo, true);
    else ensureSecond();
    showLangs();
  }

  // One switch per language while dual subtitles are on in the settings, even
  // with one of them hidden, so it can be switched back on. Below them, for each
  // translation on screen (not the original): how far the AI got with it, or
  // its Improve button. The top one first. False when there is nothing to show.
  function fillLangs() {
    if (!cues.length) {
      langMenu = null;
      // Nothing on the video, but the site has subtitles (the card went away, or
      // you removed them): one click brings them, the way the card would.
      const item = offered;
      if (!item || foundEl.classList.contains('on')) return false;
      if (fetching) { langsEl.replaceChildren(fetchingRow(fetching)); return true; }
      const b = el('button', 'offer', foundLabel(item));
      b.addEventListener('click', async () => {
        b.disabled = true;
        await useFound(item);
        showLangs();
      });
      langsEl.replaceChildren(b);
      return true;
    }
    if (langMenu && langMenu.drawn) return true; // open: progress doesn't redraw it under your hand
    const second = secondCues();
    // Switched off before it was ever translated, the second language still gets its switch.
    const hasSecond = !!second || (!dualVisible && !!secondLanguage());
    const labels = langLabels();
    const main = { label: labels.main, lang: original && file.translatedTo, list: cues, on: visible, second: false };
    const dual = { label: labels.second, lang: secondWanted(), list: second, on: dualVisible, second: true };
    // With one language the card is its on/off switch: no shortcut to remember.
    const rows = !hasSecond ? [main] : settings.place === 'top' ? [main, dual] : [dual, main];
    if (langMenu && !rows.some((row) => row.second === langMenu.second)) langMenu = null;
    if (langMenu) langMenu.drawn = true;
    const names = langCodes(hasSecond);
    if (langMenu && langMenu.all) {
      langsEl.replaceChildren(langAll(names, rows.find((row) => row.second === langMenu.second).label));
      return true;
    }
    const switches = rows.flatMap((row) => {
      const b = el('button');
      b.setAttribute('role', 'switch');
      b.setAttribute('aria-checked', String(row.on));
      b.append(el('span', 'name', row.label), el('span', 'sw'));
      b.addEventListener('click', () => {
        langMenu = null;
        if (hasSecond) flipLang(row.second); else runAction(ACTIONS.toggle);
        showLangs();
      });
      const box = el('div', 'lang-row');
      box.append(b);
      // What was said, under subtitles made from the sound: always the video's own language.
      if (row.second && names.said) return [box];
      const open = !!langMenu && langMenu.second === row.second;
      const arrow = button('lang-arrow', '', (e) => openLangMenu(open ? null : { second: row.second, all: langsKnown(names).length < 3, keys: !e.detail }));
      arrow.append(langIcon('M2.5 4.5 6 8l3.5-3.5'));
      arrow.dataset.second = String(row.second);
      arrow.title = t('Change language');
      arrow.setAttribute('aria-label', t('Change language') + ': ' + row.label);
      arrow.setAttribute('aria-expanded', String(open));
      box.append(arrow);
      if (!open) return [box];
      const menu = el('div', 'lang-menu');
      menu.append(...langsKnown(names).map((code) => langItem(names, code)),
        button('lang-more', t('More languages…'), () => openLangMenu(Object.assign({}, langMenu, { all: true }))));
      return [box, menu];
    });
    const progress = rows.filter((row) => row.list && row.lang && row.lang !== 'orig' && !nativeSite.has(row.list) && (aiState.has(row.list) || aiOf() || sharedOffer.has(row.list) || queueJobFor(row.lang)))
      .map((row) => aiRow(row.lang, row.list));
    if (cleanable() && aiOf()) progress.push(aiReady() ? cleanRow() : notReadyRow(prefs.translateTo));
    // The AI has no key yet: said once, not under each of the two subtitles.
    progress.filter((e) => e.classList.contains('not-ready')).slice(1).forEach((e) => progress.splice(progress.indexOf(e), 1));
    if (!original && file && file.made) progress.push(madeRow(file.made));
    if (reviewOn() && review.count > 0) progress.push(reviewRow());
    // While Google translates: its bar, in place of the switch the new language gets when it's done.
    if (translating) progress.unshift(translatingRow(translating));
    const report = el('button', 'report', t('Report a problem'));
    report.addEventListener('click', () => { hideLangs(); openWizard(''); });
    langsEl.replaceChildren(...switches, ...progress, report);
    return switches.length + progress.length > 0;
  }

  // Loaded already translated (the queue's Show on…, Play of Saved subtitles):
  // "🇻🇳 Local AI ✓", a full green bar, "Done · 640 lines".
  // Nothing left to start, so no buttons.
  function madeRow(m) {
    const row = el('div', 'ai done');
    const head = el('div', 'ai-head');
    head.append(el('span', 'name', (SubSettings.flag(m.lang) + ' ' + shownModel(m.model)).trim()), el('span', 'ai-check', '✓'));
    const bar = el('div', 'ai-bar');
    const fill = el('span');
    fill.style.width = '100%';
    bar.append(fill);
    const lines = t('{n} lines', { n: cues.length });
    const foot = el('div', 'ai-foot');
    foot.append(el('div', 'ai-note', (m.from === 'saved' ? t('Saved subtitles') : t('Done')) + ' · ' + lines + (m.audio ? ' · ' + t('From audio') : '')));
    row.append(head, bar, foot);
    return row;
  }

  // YouTube's automatic captions on screen as they came, in the language you read:
  // nothing to translate, but the AI can add punctuation and fix misheard words.
  function cleanable() {
    return !original && !!file && !!file.asr && cues.length > 0 && !!origLang && sameLanguage(origLang, prefs.translateTo);
  }
  // "🇨🇿 Local AI", "YouTube auto captions · 640 lines", then Improve (the same button as for a translation).
  function cleanRow() {
    const row = el('div', 'ai');
    const head = el('div', 'ai-head');
    head.append(el('span', 'name', (SubSettings.flag(prefs.translateTo) + ' ' + shownModel(aiModel())).trim()));
    const foot = el('div', 'ai-foot');
    const b = el('button', 'ai-act', t('Improve'));
    b.title = t('Fixes punctuation, misheard words and broken sentences with {model}, starting where the video is now.', { model: shownModel(aiModel()) });
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      startClean();
      showLangs();
    });
    foot.append(b);
    row.append(head, el('div', 'ai-note', t('YouTube auto captions') + ' · ' + t('{n} lines', { n: cues.length })), foot);
    return row;
  }
  // A copy of the captions goes on screen like a translation into their own
  // language, and the AI rewrites it chunk by chunk. Cleaned before (then
  // "Show original"): that copy comes back and carries on.
  function startClean() {
    if (!cleanable()) return;
    const to = prefs.translateTo;
    const base = baseOf();
    let list = translations.get(to);
    if (!list || !cleaned.has(list)) {
      list = base.cues.map((c) => ({ start: c.start, end: c.end, text: c.text }));
      cleaned.add(list);
    }
    showTranslation(to, list, true);
    improve(to, base, list, false);
  }

  // "🇻🇳 Google 47 %", a bar, and "Translating · 300 / 640 lines". Before the
  // first batch is back the bar only runs to and fro: no share to tell yet.
  function translatingRow(job) {
    const row = el('div', 'ai running' + (job.done ? '' : ' waiting'));
    const head = el('div', 'ai-head');
    const share = Math.floor((job.done / job.total) * 100) / 100;
    head.append(el('span', 'name', (SubSettings.flag(job.to) + ' Google').trim()));
    if (job.done) head.append(el('span', 'pct', new Intl.NumberFormat(SubI18n.lang, { style: 'percent' }).format(share)));
    const bar = el('div', 'ai-bar');
    const fill = el('span');
    if (job.done) fill.style.width = share * 100 + '%';
    bar.append(fill);
    const lines = t('{n} lines', { n: job.total });
    const foot = el('div', 'ai-foot');
    foot.append(el('div', 'ai-note', t('Translating') + ' · ' + (job.done ? job.done + ' / ' + lines : lines)));
    row.append(head, bar, foot);
    return row;
  }

  const percent = (pct) => new Intl.NumberFormat(SubI18n.lang, { style: 'percent' }).format(pct / 100);

  // "🇻🇳 Vietnamese 37 %", a bar, and "Getting the subtitles…": before there are lines to translate.
  function fetchingRow(job) {
    const row = el('div', 'ai running' + (job.pct ? '' : ' waiting'));
    const head = el('div', 'ai-head');
    head.append(el('span', 'name', langLabel(job.to)));
    if (job.pct) head.append(el('span', 'pct', percent(job.pct)));
    const bar = el('div', 'ai-bar');
    const fill = el('span');
    if (job.pct) fill.style.width = job.pct + '%';
    bar.append(fill);
    row.append(head, bar, el('div', 'ai-note', t('Getting the subtitles…')));
    return row;
  }

  // For the popup: which model worked on these lines and whether it's still at it.
  function aiReport(list) {
    const s = aiState.get(list);
    return s ? { model: s.model, running: s.running, finished: aiFinished(s), done: s.done, total: s.total, error: s.error } : null;
  }

  // The improved lines as an .srt in Downloads, named like the file they came from.
  const improvedName = (lang) => baseOf().file.name.replace(SubLib.SUB_FILE, '') + '.' + lang + '.srt';
  function saveImproved(lang, list) {
    SubLib.saveText(SubLib.toSRT(list), improvedName(lang));
  }

  // "🇨🇿 gemini-2.5-flash 47 %", a bar, and "Improving · 300 / 640 lines".
  // Not asked yet, or asked with another model than the one chosen now: Improve.
  function aiRow(lang, list) {
    const s = aiState.get(list);
    // In the translation queue (and not being improved here, nor already its finished copy): how far it got.
    const q = queueJobFor(lang);
    if (q && q.status === 'done' && !queueApplied.has(q.id) && showsQueued(list, q)) queueApplied.add(q.id);
    // A job that stopped with an error doesn't stand in the way of a pass from here (its model may be deleted by now).
    if (q && !(s && (s.running || q.status === 'error')) && !(q.status === 'done' && queueApplied.has(q.id) && s)) return queueRow(lang, list, q);
    if (s && s.shared && !s.running) return sharedRow(lang, list, s, null);
    if (!s && sharedOffer.has(list)) return sharedRow(lang, list, null, sharedOffer.get(list));
    if (aiOf() && !aiReady() && !(s && (s.running || aiFinished(s)))) return notReadyRow(lang);
    if (!s || (aiReady() && s.model !== aiModel() && !s.running)) return offerRow(lang, list, s);
    // A finished pass is all of it, also for a count saved before the count went by lines gone through.
    const done = aiFinished(s) ? s.total : Math.min(s.done, s.total);
    const readShare = s.running && s.reading ? Math.min(0.95, (Date.now() - s.readFrom) / s.notesMs) : null;
    const share = Math.floor(((readShare != null ? readShare : done / s.total)) * 100) / 100;
    const finished = aiFinished(s);
    const row = el('div', 'ai' + (s.running && !s.paused ? ' running' : '') + (s.error ? ' error' : '') + (finished ? ' done' : ''));
    const head = el('div', 'ai-head');
    // Running in two steps: a split bar and the step under it, as for a queue job (queueRow), and
    // the time at the top: "Translation starts in a moment" while it reads, then the time left.
    const steps = s.running && !s.paused && s.twoSteps && !s.error;
    const prog = steps && { step: s.reading ? 1 : 2, steps: 2, reading: readShare };
    const chunksLeft = Math.max(0, Math.ceil(s.total / AI_CHUNK) - s.chunks.size);
    const readLeft = s.reading ? Math.max(0, s.notesMs - (Date.now() - s.readFrom)) : 0;
    const when = steps && (s.reading ? SubSettings.etaText({ startsIn: readLeft }, t)
      : s.msPer ? SubSettings.etaText({ left: chunksLeft * s.msPer }, t) : '');
    // Finished: a green bar and a check, as the queue shows a finished file.
    head.append(el('span', 'name', (SubSettings.flag(lang) + ' ' + shownModel(s.model)).trim()),
      finished ? el('span', 'ai-check', '✓') : when ? el('span', 'pct when', when) : el('span', 'pct', new Intl.NumberFormat(SubI18n.lang, { style: 'percent' }).format(share)));
    const plan = { plan: ['notes', 'improve'] };
    const bar = steps ? stepBars(plan, prog, done / s.total) : el('div', 'ai-bar');
    if (!steps) {
      const fill = el('span');
      fill.style.width = share * 100 + '%';
      bar.append(fill);
    }
    const fromQueue = finished && q && q.status === 'done' && queueApplied.has(q.id);
    const note = s.error ? s.error
      : s.waiting ? t('The AI is busy. Trying again by itself…')
      : finished && s.changed === 0 ? t(NOTHING_TO_IMPROVE)
      : fromQueue ? t('Done') + ' · ' + t('{n} lines', { n: s.total })
      : finished && s.kept ? t('Improved on this computer · {date}', { date: new Intl.DateTimeFormat(SubI18n.dates, { day: 'numeric', month: 'numeric' }).format(s.kept) })
      : s.running && s.reading ? t('Reading all the lines first') + ' · ' + t('{n} lines', { n: s.total })
      : t(s.running ? (s.paused ? 'Paused' : 'Improving') : aiFinished(s) ? 'Improved' : 'Stopped') + ' · ' + done + ' / ' + t('{n} lines', { n: s.total });
    const foot = el('div', 'ai-foot');
    foot.append(steps && !s.waiting ? stepLine(plan, prog, done + ' / ' + s.total) : el('div', 'ai-note', note));
    if (s.error && s.errorAll !== s.error) foot.firstChild.title = s.errorAll; // what the server said, for whoever wants it
    // Stop a pass (a local model can keep the computer busy for minutes), or carry on with a stopped one.
    if (s.error) {
      foot.append(s.found
        // The address set doesn't answer, but the usual one does: fixed from here.
        ? helpButton(t('Use {url}', { url: s.found.url.replace(/^https?:\/\//, '') }), async () => {
          await chrome.storage.local.set({ localUrl: s.found.url });
          improve(lang, baseOf(), list, false);
          showLangs();
        }, t('{name} is running at {url}', { name: s.found.name, url: s.found.url }))
        // Once you've been there: another try.
        : AI_SETTINGS.has(s.code) && !s.helped ? helpButton(t('Show settings'), () => { s.helped = true; openAiSettings(); showLangs(8000); })
          : helpButton(t('Try again'), () => { improve(lang, baseOf(), list, false); showLangs(); }, t('Carries on improving from here.')));
    } else if (!aiFinished(s) && (s.running || aiReady())) {
      const b = el('button', 'ai-act', t(s.running ? 'Stop' : 'Continue'));
      b.title = s.running ? t('Stops improving. The lines done so far stay.') : t('Carries on improving from here.');
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (s.running) stopImproving(lang, list);
        else improve(lang, baseOf(), list, false);
        showLangs();
      });
      if (s.running) {
        // A running pass is in the translation queue too, where it can be moved ahead or behind.
        const open = el('button', 'ai-act', t('Open the queue') + ' ↗');
        open.addEventListener('click', (e) => { e.stopPropagation(); send({ type: 'open-queue' }); });
        const acts = el('div', 'ai-acts');
        acts.append(open, b);
        foot.classList.add('stack');
        foot.append(acts);
      } else foot.append(b);
    } else if (aiFinished(s)) {
      const b = el('button', 'ai-act', t('Download .srt'));
      b.title = t('Saves the improved subtitles to your Downloads folder.');
      b.addEventListener('click', (e) => { e.stopPropagation(); saveImproved(lang, list); });
      foot.append(b);
    }
    row.append(head, bar, foot);
    // How long it still takes (a pass in two steps says it at the top): the chunks left at the measured pace, plus the reading if it's still on.
    if (s.running && !s.paused && !steps) {
      const eta = SubSettings.etaText({ startsIn: null, left: s.msPer ? chunksLeft * s.msPer + readLeft : null }, t);
      if (eta) row.append(el('div', 'ai-eta', eta));
    }
    return row;
  }

  // The one button next to what went wrong.
  function helpButton(label, onClick, title) {
    const b = el('button', 'ai-act main', label);
    if (title) b.title = title;
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    return b;
  }
  // "🇨🇿 Gemini", "Add your Gemini API key in the extension popup.", Show settings: the AI is
  // on but has no key or model yet, so there's nothing to improve with.
  const NEED_KEY = { gemini: 'Add your Gemini API key in the extension popup.', claude: 'Add your Claude API key in the extension popup.', openai: 'Add your OpenAI API key in the extension popup.' };
  function notReadyRow(lang) {
    const ai = aiOf();
    const row = el('div', 'ai not-ready');
    const head = el('div', 'ai-head');
    head.append(el('span', 'name', (SubSettings.flag(lang) + ' ' + (ai.key ? t(ai.name) : t('Local AI'))).trim()));
    const foot = el('div', 'ai-foot stack');
    foot.append(el('div', 'ai-note', t(ai.key && !prefs[ai.key] ? NEED_KEY[prefs.translator] : 'Choose a model in the extension popup.')), helpButton(t('Show settings'), openAiSettings));
    row.append(head, foot);
    return row;
  }

  // "🇨🇿 Local AI", then "Google · 640 lines" (or how far the previous model
  // got), then Improve and Add to queue. Nothing is sent to the AI before you click one.
  function offerRow(lang, list, prev) {
    const model = shownModel(aiModel());
    const row = el('div', 'ai');
    const head = el('div', 'ai-head');
    head.append(el('span', 'name', (SubSettings.flag(lang) + ' ' + model).trim()));
    const pct = prev && new Intl.NumberFormat(SubI18n.lang, { style: 'percent' }).format(aiFinished(prev) ? 1 : Math.floor((prev.done / prev.total) * 100) / 100);
    const clean = cleaned.has(list);
    const note = queued.has(list) ? t('Added to the translation queue')
      : prev ? shownModel(prev.model) + ' · ' + pct : clean ? t('YouTube auto captions') + ' · ' + t('{n} lines', { n: list.length }) : 'Google · ' + t('{n} lines', { n: list.length });
    const foot = el('div', 'ai-foot');
    const b = el('button', 'ai-act', t('Improve'));
    b.title = clean ? t('Fixes punctuation, misheard words and broken sentences with {model}, starting where the video is now.', { model })
      : t('Rewrites the lines with {model}, starting where the video is now.', { model });
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      improve(lang, baseOf(), list, false);
      showLangs();
    });
    // The queue translates; it has no clean-up pass.
    if (clean) foot.append(b); else foot.append(b, queueButton(lang, list, model));
    row.append(head, el('div', 'ai-note', note), foot);
    return row;
  }

  // Add to queue: the queue tab translates the whole file with the same model
  // while you watch something else, and its Play brings the result back here.
  const queued = new WeakSet(); // translations sent to the queue from this card
  function queueButton(lang, list, model) {
    const b = el('button', 'ai-act', queued.has(list) ? t('Open the queue') + ' ↗' : t('Add to queue'));
    if (!queued.has(list)) b.title = t('Translates the whole file with {model} in the translation queue, in the background. Its Play button brings it back here.', { model });
    b.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (queued.has(list)) return send({ type: 'open-queue' });
      b.disabled = true;
      const base = baseOf();
      const res = await send({ type: 'add-to-queue', lang, title: window === window.top ? pageTitle() : '', fileName: base.file.name,
        lines: base.cues.map((c) => ({ start: c.start, end: c.end, text: c.text })) });
      b.disabled = false;
      if (!res || !res.ok) return toast(t('Didn’t work: {error}', { error: res ? res.error : t('Failed.') }), 5000);
      queued.add(list);
      showLangs();
    });
    return b;
  }

  // ---------- this video's file in the translation queue ----------

  // Added to the queue and still watching: the card over the video shows how
  // far the queue tab got with it (the queue saves after every chunk), and
  // the finished file replaces Google's lines on screen.
  let queueJobs = [];           // the queue's jobs plus files it hasn't taken in yet
  const queueApplied = new Set(); // job ids already put on screen here
  const queueSeen = new Map();  // job id -> status at the last look (to notice it finishing)
  let queuePaused = false;
  let queueStartAt = 0; // "Start later" on the queue page
  // Only the queue's own keys, kept up to date from the changes: this runs in every
  // frame of every page, and reading everything stored each time the queue saves is slow.
  const isQueueKey = (k) => k === 'batchQueue' || k.startsWith('queue:');
  let queueStore = {};
  function readQueue() {
    const q = queueStore.batchQueue || {};
    queuePaused = !!q.paused;
    queueStartAt = q.startAt || 0;
    const inbox = Object.keys(queueStore).filter((k) => k.startsWith('queue:') && queueStore[k]).map((k) => queueStore[k]);
    queueJobs = (Array.isArray(q.jobs) ? q.jobs : []).concat(inbox);
  }
  // (getKeys: Chrome 130 and later.)
  const queueRead = async () => {
    const area = chrome.storage.local;
    const keys = area.getKeys ? (await area.getKeys()).filter(isQueueKey) : null;
    const all = keys ? (keys.length ? await area.get(keys) : {}) : await area.get(null);
    return Object.fromEntries(Object.entries(all).filter(([k]) => isQueueKey(k)));
  };
  const queueChanged = {}; // changes that came while the first read was on its way
  let queueLoaded = false;
  queueRead().then((all) => {
    queueStore = Object.assign(all, queueChanged);
    queueLoaded = true;
    readQueue();
    for (const j of queueJobs) if (j && j.id) queueSeen.set(j.id, j.status);
    refreshLangs();
  }).catch(() => { queueLoaded = true; Object.assign(queueStore, queueChanged); });
  chrome.storage.onChanged.addListener((changes, area) => {
    const keys = area === 'local' ? Object.keys(changes).filter(isQueueKey) : [];
    if (!keys.length) return;
    for (const k of keys) (queueLoaded ? queueStore : queueChanged)[k] = changes[k].newValue;
    if (!queueLoaded) return;
    readQueue();
    queueFinished();
    refreshLangs();
  });
  // The card's bar and time left move on by themselves while it's open: every
  // 2 s while a model reads a whole file (that bar runs on time), else every 30 s.
  let etaTicks = 0;
  setInterval(() => {
    etaTicks++;
    if (!langsEl || !langsEl.classList.contains('on') || document.hidden) return;
    const reading = queueJobs.some((j) => j && j.status === 'running' && j.phase === 'notes') || [...translations.values()].some((l) => { const st = aiState.get(l); return st && st.reading; });
    const busy = reading || improving.size || queueJobs.some((j) => j && j.status === 'running');
    if (reading || (busy && etaTicks % 15 === 0)) refreshLangs();
  }, 2000);
  // The newest job for this page in `lang`, with lines matching what's on screen.
  function queueJobFor(lang) {
    if (!cues.length || !lang) return null;
    let page = '';
    try { page = pageOfSubs(); } catch (e) { return null; }
    const base = baseOf();
    const total = base.cues ? base.cues.length : 0;
    for (let i = queueJobs.length - 1; i >= 0; i--) {
      const j = queueJobs[i];
      if (j && j.lang === lang && j.page && Array.isArray(j.lines) && j.lines.length === total
        && SubSettings.pageOf(j.page) === page) return j;
    }
    return null;
  }
  // While the model fixes a transcript (phase "clean"), how far that got.
  const queueDone = (j) => (j.status === 'done' ? j.lines.length
    : ((j.status === 'running' && j.phase === 'clean' ? j.cleanChunks : j.chunks) || []).reduce((n, i) => n + Math.min(AI_CHUNK, j.lines.length - i), 0));
  // The queue's lines as a translation of what's on screen (with its AI state).
  function applyQueued(lang, j) {
    const base = baseOf();
    const old = translations.get(lang);
    if (!old || !base.cues || j.lines.length !== base.cues.length) return false;
    const list = base.cues.map((c, i) => ({ start: c.start, end: c.end, text: (j.out && j.out[i]) || c.text }));
    if (j.model) {
      const chunks = new Set();
      for (let i = 0; i < list.length; i += AI_CHUNK) chunks.add(i);
      aiState.set(list, { model: j.model, done: list.length, total: list.length, chunks, running: false, error: '', stopped: false,
        ms: 0, kept: Date.now() });
    }
    queueApplied.add(j.id);
    swapTranslation(lang, list, old);
    return true;
  }
  // These lines are already the queue's finished copy (after Play, or a reload).
  const showsQueued = (list, j) => !!list && list.length === j.lines.length
    && list.every((c, i) => c.text === ((j.out && j.out[i]) || j.lines[i].text));
  // A job for this video just finished: its lines go on screen, and the card shows it for a moment.
  function queueFinished() {
    for (const j of queueJobs) {
      if (!j || !j.id) continue;
      const before = queueSeen.get(j.id);
      queueSeen.set(j.id, j.status);
      if (j.status !== 'done' || !before || before === 'done' || queueApplied.has(j.id)) continue;
      if (queueJobFor(j.lang) !== j) continue;
      const cur = translations.get(j.lang);
      if (cur && aiState.has(cur) && aiState.get(cur).running) continue; // an Improve pass here owns these lines
      if (applyQueued(j.lang, j)) showLangs(6000);
    }
  }
  // "🇨🇿 Local AI 47 %", a bar, and "Translating · 300 / 640 lines" (or Waiting, Paused, Stopped, Done).
  function queueRow(lang, list, j) {
    const total = j.lines.length;
    const done = j.status === 'done';
    const n = queueDone(j);
    const share = Math.floor((n / total) * 100) / 100;
    const running = j.status === 'running' && !queuePaused;
    const prog = running && !j.retry ? SubSettings.jobProgress(j) : null;
    const row = el('div', 'ai' + (running ? ' running' : '') + (j.status === 'error' ? ' error' : '') + (done ? ' done' : ''));
    const head = el('div', 'ai-head');
    // A model job runs in steps: a split bar, the step under it, and the time at the top
    // instead of the share ("Translation starts in a moment" while it reads, then the time left).
    const steps = prog && prog.steps > 1 && j.plan.length === prog.steps;
    const when = steps && (prog.startsIn != null ? SubSettings.etaText({ startsIn: prog.startsIn }, t)
      : prog.left != null ? SubSettings.etaText({ left: prog.left }, t) : '');
    head.append(el('span', 'name', (SubSettings.flag(lang) + ' ' + shownModel(j.model || (done ? 'Google' : aiModel() || 'Google'))).trim()),
      done ? el('span', 'ai-check', '✓') : when ? el('span', 'pct when', when) : el('span', 'pct', new Intl.NumberFormat(SubI18n.lang, { style: 'percent' }).format(share)));
    const bar = steps ? stepBars(j, prog, n / total) : el('div', 'ai-bar');
    if (!steps) {
      const fill = el('span');
      // Reading the whole file: the bar runs on how long it took this model last time.
      fill.style.width = (done ? 100 : (prog && prog.reading != null ? prog.reading : share) * 100) + '%';
      bar.append(fill);
    }
    const lines = n + ' / ' + t('{n} lines', { n: total });
    const note = steps ? stepLine(j, prog, n + ' / ' + total) : done ? t('Done') + ' · ' + t('{n} lines', { n: total })
      : j.status === 'error' ? t('Stopped') + ': ' + j.error
        : j.status === 'running' && !queuePaused ? (prog && prog.steps > 1 ? t('Step {n} of {total}', { n: prog.step, total: prog.steps }) + ' · ' : '')
          + (j.phase === 'clean' ? t('Fixing the transcript') + ' · ' + lines
            : j.phase === 'notes' ? t('Reading all the lines first') + ' · ' + t('{n} lines', { n: total }) : t('Translating') + ' · ' + lines)
          : (queueStartAt ? t('Starts at {time}', { time: new Intl.DateTimeFormat(SubI18n.dates, { timeStyle: 'short' }).format(queueStartAt) }) : queuePaused ? t('Paused') : t('Waiting')) + (n ? ' · ' + lines : '');
    const foot = el('div', 'ai-foot');
    foot.append(steps ? note : el('div', 'ai-note', note));
    const acts = el('div', 'ai-acts');
    if (done && !queueApplied.has(j.id)) {
      const show = el('button', 'ai-act', t('Show'));
      show.addEventListener('click', (e) => {
        e.stopPropagation();
        applyQueued(lang, j);
        showLangs();
      });
      acts.append(show);
    }
    if (j.status === 'error' && aiReady()) {
      const b = el('button', 'ai-act', t('Improve'));
      b.title = t('Rewrites the lines with {model}, starting where the video is now.', { model: shownModel(aiModel()) });
      b.addEventListener('click', (e) => { e.stopPropagation(); improve(lang, baseOf(), list, false); showLangs(); });
      acts.append(b);
    }
    if (!done || !queueApplied.has(j.id)) {
      const open = el('button', 'ai-act', t('Open the queue') + ' ↗');
      open.addEventListener('click', (e) => { e.stopPropagation(); send({ type: 'open-queue' }); });
      acts.append(open);
    }
    if (acts.childNodes.length) { foot.classList.add('stack'); foot.append(acts); }
    row.append(head, bar, foot);
    const eta = !steps && SubSettings.etaText(prog, t);
    if (eta) row.append(el('div', 'ai-eta', eta));
    return row;
  }
  // A model pass's steps over the video (queue job or Improve): how wide each part of the bar is (not their
  // real length: reading would be a sliver), its name, and why it's there.
  const STEPS = {
    clean: { w: 2, name: 'Fixing the transcript', why: 'Long subtitles take a while: the model first fixes misheard words in every line, then reads them all and translates them 30 at a time.' },
    notes: { w: 2, name: 'Reading all the lines first', why: 'Long subtitles take a while: the model first reads all the lines, so names and forms of address stay the same, and then translates them 30 at a time.' },
    translate: { w: 3, name: 'Translating', why: '' },
    improve: { w: 3, name: 'Improving', why: '' }, // Improve over the video: Google's lines stay until each is done
  };
  // ▬▬ ▬▬▬▬: the steps done are full, the one running fills up, the rest are empty.
  function stepBars(j, prog, part) {
    const box = el('div', 'ai-steps');
    j.plan.forEach((p, i) => {
      const s = el('span', 'w' + STEPS[p].w + (i === prog.step - 1 ? ' now' : ''));
      const fill = el('i');
      // Reading runs on how long it took this model last time; the others on lines done.
      const at = i < prog.step - 1 ? 1 : i > prog.step - 1 ? 0 : p === 'notes' ? prog.reading || 0 : part;
      fill.style.width = Math.floor(at * 100) + '%';
      s.append(fill);
      box.append(s);
    });
    return box;
  }
  // "Translating · 128 / 460" on the left, "2/3" on the right.
  function stepLine(j, prog, lines) {
    const p = j.plan[prog.step - 1];
    const line = el('div', 'ai-note ai-step');
    const left = el('span');
    const name = el('b', '', t(STEPS[p].name));
    if (STEPS[p].why) left.title = t(STEPS[p].why);
    left.append(name, p === 'notes' ? '' : ' · ' + lines);
    line.append(left, el('span', 'of', prog.step + '/' + prog.steps));
    return line;
  }

  const langsUp = () => !!langsEl && (langsEl.classList.contains('on') || dotEl.classList.contains('on'));
  function hideLangs() {
    cardOpen = false;
    if (langsEl) { langsEl.classList.remove('on'); dotEl.classList.remove('on'); }
  }
  function showLangs(ms) {
    if (!langsEl) return;
    if (!langsEl.classList.contains('on') && langMenu && langMenu.drawn) langMenu = null; // the card went away with it open
    if (overVideo === 'off' || !fillLangs()) { hideLangs(); return; }
    const was = langsUp();
    langsEl.classList.toggle('on', overVideo === 'card' || cardOpen);
    langsEl.classList.toggle('from-dot', overVideo === 'button');
    dotEl.classList.toggle('on', overVideo === 'button');
    drawDot();
    keepLangs(ms);
    placeLangs();
    updateAsk();
    placeRate();
    placeModel();
    if (!was) controlsSoon();
  }
  // Keeps the card up a while longer, without building it again.
  function keepLangs(ms) {
    clearTimeout(langsTimer);
    const hideLater = (wait) => {
      langsTimer = setTimeout(() => (overDrag || [langsEl, dotEl, askEl, shareEl, rateEl].some(hovered) || (askHold && askEl.classList.contains('on')) ? hideLater(askHold ? 500 : 2500) : hideLangs()), wait);
    };
    hideLater(ms || 2500);
  }
  // New progress while the card is open (it stays as long as it would anyway).
  function refreshLangs() {
    if (!langsUp()) return;
    if (!fillLangs()) return hideLangs();
    drawDot();
    placeLangs();
  }
  // The flag of the language on screen; faint when all are switched off.
  function drawDot() {
    if (overVideo !== 'button') return;
    const code = cues.length ? (original ? file.translatedTo : origLang) : prefs.translateTo;
    const flag = SubSettings.flag(code || '');
    dotEl.firstChild.textContent = flag || String(code || 'CC').slice(0, 2).toUpperCase();
    const working = improving.size > 0 || !!fetching || !!translating;
    for (const [name, on] of Object.entries({ letters: !flag, none: cues.length && !visible && !(dualVisible && secondCues()), working, done: !working && dotNews === 'done', error: !working && dotNews === 'error' })) dotEl.classList.toggle(name, !!on);
    dotEl.setAttribute('aria-expanded', String(cardOpen));
  }

  // ---------- where the card sits, clear of the player's own buttons ----------

  // The player's buttons and sliders, in the overlay's own pixels. They keep their place while faded
  // out; the ones a player adds only when the mouse moves are found a moment later (controlsSoon).
  const CONTROL_KINDS = 'button, a[href], input, progress, select, [role=button], [role=slider], [role=switch], [tabindex="0"]';
  const MENUS = '[role=menu], [role=listbox], [role=dialog]';
  // In a menu or dialog of the player's, not the dialog a site opened the whole player in.
  const inMenu = (n) => { const m = n.closest(MENUS); return !!m && !containsDeep(m, video); };
  function measureControls() {
    const b = host.getBoundingClientRect(), list = [];
    const walk = (root) => {
      for (const n of root.querySelectorAll(CONTROL_KINDS)) {
        const r = n.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
        // Not what is laid over the whole picture to catch clicks, nor a link only screen readers see.
        if (r.width < 8 || r.height < 3 || r.height > 90 || (r.width > b.width * 0.45 && r.height > 40)) continue;
        if (x < b.left || x > b.right || y < b.top || y > b.bottom || inMenu(n)) continue;
        list.push({ l: r.left - b.left, t: r.top - b.top, r: r.right - b.left, b: r.bottom - b.top });
      }
      for (const n of root.querySelectorAll('*')) if (n.shadowRoot) walk(n.shadowRoot);
    };
    const root = playerRoot();
    walk(root === video ? document : root);
    const same = JSON.stringify(list) === JSON.stringify(controls.list);
    controls = { key: controlsKey(), list };
    return !same;
  }
  const controlsKey = () => host.clientWidth + 'x' + host.clientHeight + (document.fullscreenElement ? 'f' : '');
  function controlsNow() {
    if (controls.key !== controlsKey()) measureControls();
    return controls.list;
  }
  // The player's bar came up with the same mouse move: looked at again once it's there.
  function controlsSoon() {
    clearTimeout(controlsTimer);
    controlsTimer = setTimeout(() => {
      // Never from under the mouse.
      if (!host || !video || !langsUp() || overDrag || hovered(langsEl) || hovered(dotEl)) return;
      if (!measureControls()) return;
      position(true);
      placeLangs(true);
    }, 350);
  }
  // How far down the buttons above a card of this width reach, in the left or right corner.
  function topClear(left, w) {
    const W = host.clientWidth, H = host.clientHeight, x = left ? CARD_GAP : W - w - CARD_GAP;
    // Netflix's "Report a problem" flag (30 to 74 px from the top) and Disney+'s buttons come later than we look.
    return controlsNow().reduce((y, c) => (c.b < H * 0.35 && c.r > x - 8 && c.l < x + w + 8 ? Math.max(y, Math.round(c.b) + 8) : y), onNetflix || onDisney ? 84 : CARD_GAP);
  }
  // How much of the bottom the player's bar takes: all of it, as its times and titles aren't buttons.
  function bottomClear() {
    const H = host.clientHeight;
    return controlsNow().reduce((h, c) => (c.t > H - 130 && c.t > H / 2 ? Math.max(h, Math.round(H - c.t) + 8) : h), video && video.controls ? 84 : 64);
  }
  function cardAt(spot, w, h) {
    const W = host.clientWidth, H = host.clientHeight, left = spot[1] === 'l';
    // On a narrow player also below our fullscreen button.
    const top = Math.max(topClear(left, w), host.hasAttribute('data-narrow') && w > DOT ? 56 : 0), low = H - bottomClear() - h;
    return { x: left ? CARD_GAP : W - w - CARD_GAP, y: spot[0] === 't' ? top : spot[0] === 'b' ? Math.max(CARD_GAP, low) : Math.max(top, Math.min((H - h) / 2, low)) };
  }
  // The small button joins the player's own in a top corner; elsewhere it keeps clear of them like the card.
  function dotAt(spot) {
    const W = host.clientWidth, left = spot[1] === 'l', p = cardAt(spot, DOT, DOT);
    if (spot[0] !== 't' || onNetflix || onDisney) return p;
    const row = controlsNow().filter((c) => c.t < 60 && c.b < 90 && (left ? c.r < W / 2 : c.l > W / 2));
    if (!row.length) return p;
    const x = left ? Math.max(...row.map((c) => c.r)) + 8 : Math.min(...row.map((c) => c.l)) - DOT - 8;
    if (Math.abs(x + DOT / 2 - W / 2) < 160) return p; // our fullscreen button is there
    return { x, y: Math.max(4, (row[0].t + row[0].b - DOT) / 2) };
  }
  // glide: it slides there from where it is.
  function placeLangs(glide) {
    if (!langsUp() || overDrag) return;
    const H = host.clientHeight, W = host.clientWidth, [v, side] = cardSpot;
    const put = (node, at, z) => {
      const from = glide && node.getBoundingClientRect();
      const st = node.style, px = (n) => Math.round(n / z) + 'px', r = node.getBoundingClientRect();
      // Held by its nearest edges, so it grows away from them.
      st.left = side === 'l' ? px(at.x) : 'auto';
      st.right = side === 'l' ? 'auto' : px(W - at.x - r.width);
      st.top = v === 'b' ? 'auto' : px(at.y);
      st.bottom = v === 'b' ? px(H - at.y - r.height) : 'auto';
      if (from) slideFrom(node, from);
    };
    const d = dotAt(cardSpot);
    if (dotEl.classList.contains('on')) put(dotEl, d, 1);
    if (!langsEl.classList.contains('on')) return;
    const z = host.hasAttribute('data-small') ? 0.9 : 1; // .langs has that zoom, its own px too
    langsEl.style.maxHeight = 'none';
    const r = langsEl.getBoundingClientRect();
    const at = cardAt(cardSpot, r.width, r.height);
    let room = v === 'b' ? H - bottomClear() - CARD_GAP : H - at.y - CARD_GAP;
    if (overVideo === 'button') {
      if (v === 't') at.y = Math.max(at.y, d.y + DOT + 8);
      else if (v === 'b') { at.y = d.y - 8 - r.height; room = d.y - 8 - CARD_GAP; }
      else at.x += (side === 'l' ? 1 : -1) * (DOT + 8);
    }
    langsEl.style.maxHeight = Math.round(Math.max(room, 170) / z) + 'px';
    const tall = r.height - langsEl.getBoundingClientRect().height;
    if (tall > 0 && v === 'b') at.y += tall;
    put(langsEl, at, z);
  }
  function slideFrom(node, from) {
    const to = node.getBoundingClientRect(), x = from.left - to.left, y = from.top - to.top;
    if ((!x && !y) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    node.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.25, 1, .5, 1)' });
  }
  // A menu of the player open where our card is (its settings, its languages): the card steps aside.
  function menuUnder(node) {
    const b = node.getBoundingClientRect();
    if (!b.width) return false;
    for (const x of [b.left + 4, (b.left + b.right) / 2, b.right - 4]) for (const y of [b.top + 4, (b.top + b.bottom) / 2, b.bottom - 4]) {
      if (document.elementsFromPoint(x, y).some((e) => e !== host && inMenu(e) && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))) return true;
    }
    return false;
  }
  // The one-time cards: under the language card in the top right corner. With it lower on that
  // side, where they would meet, they go to the left.
  function stackCard(node, others) {
    const left = cardSpot === 'mr' || cardSpot === 'br';
    node.style.left = left ? '12px' : '';
    node.style.right = left ? 'auto' : '';
    const top = host.getBoundingClientRect().top;
    let y = topClear(left, 300);
    if (cardSpot === 'tr') {
      if (overVideo === 'button') y = Math.max(y, dotAt('tr').y + DOT + 8);
      others = [langsEl, ...others];
    }
    for (const e of others) if (e && e.classList.contains('on') && getComputedStyle(e).display !== 'none') y = Math.max(y, e.getBoundingClientRect().bottom - top + 8);
    node.style.top = Math.round(y) + 'px';
  }

  // here: changed in the popup or another tab, so nothing to save. It shows for a moment, to see where it is.
  function setOver(mode, spot, here) {
    overVideo = mode;
    cardSpot = CARD_SPOTS.includes(spot) ? spot : 'tr';
    langMenu = null;
    hideLangs();
    if (!here) chrome.storage.local.set({ overVideo, cardSpot }).catch(unlessOrphaned);
    if (mode === 'off') {
      for (const e of [askEl, shareEl, rateEl, modelEl]) if (e) e.classList.remove('on');
      if (foundCard && !foundCard.busy) hideFound();
    } else if (langsEl && video && !document.hidden) { position(true); showLangs(4000); }
  }

  // Drag and snap from Stage (stage-ui.js draggable), as for the no-subtitles card: a quick flick counts
  // where it was heading. Under 5 px it's still a click on the switch under the mouse.
  function dragOver(e) {
    const node = e.currentTarget, isDot = node === dotEl;
    if (e.button !== 0 || (!isDot && overVideo !== 'card') || e.target.closest('input, .lang-list')) return;
    const r = node.getBoundingClientRect(), hb = host.getBoundingClientRect();
    const start = { x: r.left - hb.left, y: r.top - hb.top };
    const at = (spot) => (isDot ? dotAt(spot) : cardAt(spot, r.width, r.height));
    const z = !isDot && host.hasAttribute('data-small') ? 0.9 : 1;
    const nearest = (p) => CARD_SPOTS.reduce((m, k) => { const far = (q) => { const o = at(q); return Math.hypot(o.x - p.x, o.y - p.y); }; return far(k) < far(m) ? k : m; }, cardSpot);
    const trail = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }];
    let layer = null, marks = {}, bins = [], pos = start, near = '';
    const begin = () => {
      overDrag = true;
      try { node.setPointerCapture(e.pointerId); } catch (err) { /* let go meanwhile */ }
      if (isDot && cardOpen) { cardOpen = false; langsEl.classList.remove('on'); }
      for (const c of [askEl, shareEl]) c.classList.remove('on');
      node.classList.add('dragging');
      layer = el('div', 'spots');
      for (const k of CARD_SPOTS) {
        const m = marks[k] = el('div', 'spot' + (isDot ? ' round' : '')), p = at(k);
        Object.assign(m.style, { left: p.x + 'px', top: p.y + 'px', width: r.width + 'px', height: r.height + 'px' });
        layer.append(m);
      }
      const box = el('div', 'bins');
      box.style.bottom = bottomClear() + 16 + 'px';
      const other = el('div', '', t(isDot ? 'Make it a card' : 'Make it small')), off = el('div', 'off', t('Hide'));
      other.dataset.to = isDot ? 'card' : 'button';
      off.dataset.to = 'off';
      bins = [other, off];
      box.append(...bins);
      layer.append(box);
      shadow.append(layer);
      picEl.style.opacity = 0; // the subtitles are where the two places come up
    };
    const move = (ev) => {
      if (!layer) {
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return;
        begin();
      }
      ev.preventDefault();
      pos = { x: start.x + ev.clientX - e.clientX, y: start.y + ev.clientY - e.clientY };
      node.style.transform = `translate(${(pos.x - start.x) / z}px, ${(pos.y - start.y) / z}px)`;
      trail.push({ x: ev.clientX, y: ev.clientY, t: ev.timeStamp });
      if (trail.length > 6) trail.shift();
      const bin = bins.find((n) => { const q = n.getBoundingClientRect(); return ev.clientX > q.left - 4 && ev.clientX < q.right + 4 && ev.clientY > q.top - 12 && ev.clientY < q.bottom + 12; });
      near = bin ? bin.dataset.to : nearest(pos);
      for (const n of bins) n.classList.toggle('near', n === bin);
      for (const k of CARD_SPOTS) marks[k].classList.toggle('near', k === near);
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move, true);
      for (const type of ['pointerup', 'pointercancel']) window.removeEventListener(type, up, true);
      if (!layer) return;
      // The click that follows belongs to the drag.
      const swallow = (c) => { c.stopPropagation(); c.preventDefault(); };
      node.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => node.removeEventListener('click', swallow, true), 0);
      const from = node.getBoundingClientRect();
      layer.remove();
      picEl.style.opacity = '';
      node.classList.remove('dragging');
      node.style.transform = '';
      overDrag = false;
      if (ev.type === 'pointerup' && bins.some((n) => n.dataset.to === near)) {
        const was = overVideo;
        setOver(near, cardSpot);
        if (near === 'off') hiddenNote(was);
        return;
      }
      if (ev.type === 'pointerup') {
        const a = trail[0], b = trail[trail.length - 1];
        const flick = trail.length < 2 || ev.timeStamp - b.t > 90 ? 0 : 180 / Math.max(1, b.t - a.t); // stopped before letting go: no flick
        cardSpot = nearest({ x: pos.x + (b.x - a.x) * flick, y: pos.y + (b.y - a.y) * flick });
        chrome.storage.local.set({ cardSpot }).catch(unlessOrphaned);
      }
      placeLangs();
      slideFrom(node, from);
      keepLangs();
      updateAsk();
      placeRate();
      placeModel();
    };
    window.addEventListener('pointermove', move, true);
    for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, up, true);
  }
  // "Hidden…" with Undo, gone after 7 seconds.
  function hiddenNote(was) {
    const note = el('div', 'hint hidden-note on');
    const undo = button('', t('Undo'), () => { note.remove(); setOver(was, cardSpot); });
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick']) note.addEventListener(type, (e) => e.stopPropagation());
    note.append(el('span', '', t('Hidden. It’s under the extension’s icon now.')), undo);
    shadow.append(note);
    setTimeout(() => note.remove(), 7000);
  }
  // The card opened from the small button closes on a click elsewhere.
  window.addEventListener('pointerdown', (e) => {
    if (cardOpen && e.target !== host && !e.composedPath().includes(host)) { cardOpen = false; langsEl.classList.remove('on'); drawDot(); updateAsk(); }
  }, true);
  function enableMouse(on) {
    document[on ? 'addEventListener' : 'removeEventListener']('mousemove', onMouseMove, { passive: true, capture: true });
  }

  // When paused, the loop is off, so follow layout changes from these events.
  window.addEventListener('resize', () => cues.length && position(true));
  // YouTube's miniplayer comes and goes with a page change; a paused video
  // the same size in both would otherwise keep the overlay on (or off).
  document.addEventListener('yt-navigate-finish', () => setTimeout(() => position(true), 400));
  window.addEventListener('scroll', () => cues.length && position(false), { capture: true, passive: true });

  // ---------- keyboard ----------

  function isTyping(e) {
    const t = e.composedPath ? e.composedPath()[0] : e.target;
    if (!t || !t.tagName) return false;
    // Our own report form, inside the closed shadow root: the event only shows the host.
    if (t === host && shadow && shadow.activeElement && /^(TEXTAREA|INPUT)$/.test(shadow.activeElement.tagName)) return true;
    if (t.isContentEditable) return true;
    if (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
    if (t.tagName === 'INPUT') return !/^(button|checkbox|radio|range|submit|reset|color|file|image)$/i.test(t.type);
    return false;
  }

  // Physical keys (event.code), so Option on a Mac doesn't change the match.
  const ACTIONS = {
    toggle: { kind: 'toggle' },
    captions: { kind: 'toggle', soft: true },
    main: { kind: 'toggle-one', second: false },
    second: { kind: 'toggle-one', second: true },
    earlier: { kind: 'offset', delta: -100 },
    later: { kind: 'offset', delta: 100 },
    earlierMore: { kind: 'offset', delta: -1000 },
    laterMore: { kind: 'offset', delta: 1000 },
    syncReset: { kind: 'offset-reset' },
    up: { kind: 'move', delta: 10 },
    down: { kind: 'move', delta: -10 },
    bigger: { kind: 'size', delta: 2 },
    smaller: { kind: 'size', delta: -2 },
    fullscreen: { kind: 'fullscreen' },
    repeat: { kind: 'repeat' },
  };
  function actionFor(e) {
    return ACTIONS[SubSettings.shortcutFor(shortcuts, SubSettings.keyOf(e))] || null;
  }
  const fsKeyText = () => SubSettings.keyText(shortcuts.fullscreen, /Mac/.test(navigator.platform));
  // The key shown on the fullscreen button follows the shortcut (none when it's switched off).
  function refreshFsKey() {
    if (!fsKeyEl) return;
    // Esc always leaves fullscreen, whatever the shortcut is.
    if (fsBtn.classList.contains('exit')) { fsKeyEl.hidden = false; fsKeyEl.textContent = 'Esc'; return; }
    fsKeyEl.hidden = !shortcuts.fullscreen;
    if (shortcuts.fullscreen) fsKeyEl.textContent = fsKeyText();
  }

  window.addEventListener('keydown', (e) => {
    const action = actionFor(e);
    if (e.repeat && action && action.kind === 'fullscreen') return;
    // In our own fullscreen a plain F leaves it, as in any player. Without this the
    // site's own F handler stacks its fullscreen on top of ours.
    if (!action && e.code === 'KeyF' && ownFullscreen && document.fullscreenElement === ownFullscreen.container
        && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !isTyping(e)) {
      document.exitFullscreen().catch(() => {});
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (!action || isTyping(e)) return;
    if (action.soft) return captionsKey(e, action);
    if (cues.length) runAction(action);
    else if (tabHasSubs) send({ type: 'forward-key', action });
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);

  // C for subtitles, as in most players. The key always goes to the site too, and ours
  // follow a moment later, unless the site used it for something else: it took the key,
  // went to another page, or put the cursor in a field. If what it did was switch its own
  // captions (which stay hidden under ours), ours switch as well.
  // On YouTube the CC button does this (ccWatch), so here only videos without a working one
  // (or another key you picked instead of C).
  let ytCcWorks = () => false;
  // When the address last changed. The site may see the key, and act on it, before we do.
  let movedAt = 0;
  if (window.navigation) navigation.addEventListener('currententrychange', (e) => { if (e.from && e.from.url !== location.href) movedAt = performance.now(); });
  function captionsKey(e, action) {
    if (!e.isTrusted || e.repeat || !(cues.length || tabHasSubs) || (e.code === 'KeyC' && ytCcWorks())) return;
    const tracks = video && video.textTracks;
    let switched = false;
    const onSwitch = () => { switched = true; };
    if (tracks) tracks.addEventListener('change', onSwitch);
    setTimeout(() => {
      if (tracks) tracks.removeEventListener('change', onSwitch);
      // Nobody was typing at the press (isTyping above), so a field with the cursor in it is new.
      if (movedAt >= e.timeStamp || isTyping({ target: document.activeElement })) return;
      if (e.defaultPrevented && !switched) return;
      if (cues.length) runAction(action);
      else send({ type: 'forward-key', action });
    }, 80);
  }

  function fmtOffset(ms) {
    return (ms > 0 ? '+' : ms < 0 ? '−' : '') + (Math.abs(ms) / 1000).toFixed(1) + ' s';
  }

  async function runAction(a) {
    if (a.kind === 'offset' || a.kind === 'offset-reset') {
      // Update locally first so fast repeated presses add up before the save lands.
      setOffset(a.kind === 'offset' ? settings.offset + a.delta : 0);
      rememberSoon();
      toast(t('Sync: {offset}', { offset: fmtOffset(settings.offset) }));
      render(true);
    } else if (a.kind === 'toggle') {
      if (a.soft && !(video && area(video))) return; // the video is no longer on the page
      // Anything showing -> all off; all off -> back to the languages that were on.
      const on = !(visible || (dualVisible && dualOn()));
      if (on) showAll(); else hideAll();
      lastKey = '';
      position(true);
      render(true);
      if (langsUp()) showLangs();
      toast(t(on ? 'Subtitles on' : 'Subtitles off'));
    } else if (a.kind === 'toggle-one') {
      // Just the main or just the second subtitles, like their switch over the video.
      if (a.second && !secondLanguage()) return toast(t('No second subtitles. Turn them on in the popup.'));
      const on = flipLang(a.second);
      if (langsUp()) showLangs();
      const labels = langLabels();
      toast(t(on ? '{lang}: on' : '{lang}: off', { lang: a.second ? labels.second : labels.main }));
    } else if (a.kind === 'move') {
      if (settings.place === 'middle') return toast(t('Position: middle'));
      // At the top the distance counts down from the top edge, so "up" makes it smaller.
      const delta = settings.place === 'top' ? -a.delta : a.delta;
      settings.bottom = SubSettings.clamp('bottom', settings.bottom + delta);
      SubSettings.save({ bottom: settings.bottom });
      position(true);
      toast(t('Position: {n} px', { n: settings.bottom }));
    } else if (a.kind === 'size') {
      // Saved like the Size slider in the popup; your presets stay as they are.
      settings.size = SubSettings.clamp('size', settings.size + a.delta);
      SubSettings.save({ size: settings.size });
      refreshStyle();
      toast(t('Size: {n} px', { n: settings.size }));
    } else if (a.kind === 'fullscreen') {
      toggleFullscreen();
    } else if (a.kind === 'repeat') {
      repeatLine();
    }
  }

  // Jumps back to the start of the line on screen and plays it again. Within
  // the first moment of a line (or between lines) it repeats the one before,
  // the line you just heard.
  function repeatLine() {
    if (!video) return;
    const now = timeOf(video) * 1000 - settings.offset;
    const shows = (c) => !settings.hideSounds || !!SubLib.cleanCaption(c.text);
    let i = lastStart(now, cues);
    if (i >= 0 && cues[i].end > now && now - cues[i].start < 800) i--;
    while (i >= 0 && !shows(cues[i])) i--;
    if (i < 0) return toast(t('No line to repeat'));
    jumpTo(video, Math.max(0, (cues[i].start + settings.offset + 1) / 1000));
    if (video.paused) video.play().catch(() => {});
    toast('\u21ba ' + t('Repeat'), 800);
  }

  // ---------- click to copy ----------

  function lineText(c) {
    const text = settings.hideSounds ? SubLib.cleanCaption(c.text) : c.text;
    return SubLib.toRuns(text).map((r) => r.text).join('').replace(/\s*\n\s*/g, ' ').trim();
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      // Player frames from another site may not get the clipboard API: the old way still works on a click.
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.documentElement.append(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e2) { /* blocked */ }
      ta.remove();
      return ok;
    }
  }

  // ---------- drag and drop ----------

  function videoAt(x, y) {
    return findVideos().find((v) => {
      const r = v.getBoundingClientRect();
      return r.width > 50 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
  }

  let dropVideo = null;
  document.addEventListener('dragover', (e) => {
    if (off || !e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    const v = videoAt(e.clientX, e.clientY);
    if (!v) return hideDrop();
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    if (dropVideo !== v) {
      dropVideo = v;
      if (video !== v) { if (!cues.length) attach(v); }
      ensureHost();
      dropEl.classList.add('on');
      position(true);
    }
  }, true);
  document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) hideDrop(); }, true);
  function hideDrop() {
    dropVideo = null;
    if (dropEl) dropEl.classList.remove('on');
  }

  document.addEventListener('drop', async (e) => {
    if (!dropVideo) return;
    const v = dropVideo;
    hideDrop();
    e.preventDefault();
    e.stopPropagation();
    const f = e.dataTransfer.files[0];
    if (!f || !SubLib.SUB_FILE.test(f.name)) return toast(t('Subtitle files only: {formats}', { formats: SubLib.SUB_FORMATS }));
    const bytes = new Uint8Array(await f.arrayBuffer());
    pinned = v;
    const res = loadBytes(f.name, SubLib.bytesToBase64(bytes), 'auto', v);
    if (!res.ok) toast(res.error);
  }, true);

  // ---------- "Subtitles found" card ----------

  // Subtitle files the page just loaded (seen by the background worker),
  // offered with one-click buttons right on the video.
  // The card waits until you actually watch something: a video playing with
  // sound. Feeds like Reddit preload and autoplay muted previews, whose
  // subtitle tracks would otherwise pop up while you only scroll. Files seen
  // more than a minute before that are dropped (they belong to other posts),
  // unless you turn the sound on for the video that was playing when they came
  // (Facebook starts every video muted and loads its subtitles right away).
  const found = [];
  const waiting = []; // { item, t, video }
  let foundTimer = 0;
  const WAIT_MS = 60000;
  const SETTLE_MS = 5000; // a small preview may start a moment before the main video

  // With sound, or muted when you said you're deaf or hard of hearing: many
  // watch with the sound off, and their subtitles must not wait for it.
  // Anyone else's muted video counts only when it's the main thing on the page (mainMuted).
  const audible = (v) => (!v.muted && v.volume > 0) || !!settings.forDeaf;
  // Muted, but clearly what you're watching: a long video over at least a third
  // of the page (a film on Oneplay, which remembers that you muted it; bilibili.tv starts every
  // episode muted, on 36 to 57 % of the page depending on the window). Videos that
  // start muted by themselves in feeds, previews and trailers are small, short or
  // looped. Not in frames: a small player fills its whole frame too.
  // Or a wide one (Apple's developer talks: always
  // 929 px, so on a big screen far from half of it; videos in feeds are narrower).
  const MUTED_MIN = 300; // seconds long at least
  const MUTED_WIDE = 800; // px
  // And only when it's the page's one video: with more of them (a feed, a wall of clips),
  // playing or not, turning subtitles on is left to you. Tiny ones don't count.
  const onlyVideo = (v) => !findVideos().some((o) => o !== v && area(o) >= 200 * 120);
  const mainMuted = (v) => window === window.top && !smallPlayer(v)
    // The video YouTube's address names, however short.
    && ((!!addressVideo() && !!v.closest('#movie_player, #shorts-player'))
      || (!v.loop && onlyVideo(v) && Number.isFinite(lengthOf(v)) && lengthOf(v) >= MUTED_MIN
        && (area(v) >= window.innerWidth * window.innerHeight / 3 || v.getBoundingClientRect().width >= MUTED_WIDE)));
  // Reddit starts every video muted, and many watch them so. In a feed only the one you clicked
  // in (play, CC, full screen…) counts, not each that plays while you scroll; on a post's own
  // page its video does right away.
  let redditTouched = null;
  const redditChosen = (v) => onReddit && (v === redditTouched || (location.pathname.includes('/comments/') && v === pickVideo()));
  const watched = () => {
    const playing = findVideos().filter((v) => isPlaying(v) && area(v) > 0);
    return playing.find(audible) || playing.find(mainMuted) || playing.find(redditChosen);
  };

  const shownIds = new Set(); // found files already offered or used here, so retries don't repeat them
  let offered = null; // the newest of them: its button stays over the video (fillLangs)
  let waitTimer = 0;

  // asked: you turned YouTube's CC on for it (askForCaptions), so it comes
  // again even if it was offered before, and doesn't wait for sound.
  function showFound(item, asked) {
    if (off) return true; // "shown" so nobody keeps retrying
    if (!findVideos().length) return false;
    if (redditFile(item.file)) {
      redditFound.set(redditFile(item.file), item);
      if (notRedditOf(item.file, watched())) return true; // for a post you haven't got to yet (redditTurn)
    }
    if (shownIds.has(item.id) && !asked) return true;
    const w = waiting.find((x) => x.item.id === item.id);
    if (w) w.asked = w.asked || !!asked;
    else waiting.push({ item, t: Date.now(), asked: !!asked });
    flushFound();
    // Not watching yet (the player still starting, muted, buffering): check every
    // second too, in case the "playing" event already passed.
    if (waiting.length && !waitTimer) {
      waitTimer = setInterval(() => {
        flushFound();
        if (!waiting.length || waiting.every((w) => Date.now() - w.t > WAIT_MS)) { clearInterval(waitTimer); waitTimer = 0; }
      }, 1000);
    }
    return true;
  }

  // Some players (Laracasts) download every language at once. The newest file
  // used to win, so the translation jumped from one language to another. Files in
  // different languages that came within a few seconds of each other: the one in
  // your language wins, then English, then the first. Otherwise the newer one, as
  // when you pick another language in the player.
  const TOGETHER_MS = 3000;
  let lastAuto = null; // the file automatic mode took last
  let autoBusy = false; // it is being loaded and translated now
  // The file on its way from the site, for the card over the video: some come in
  // hundreds of pieces (Apple's), and nothing said why the video had no subtitles yet.
  let fetching = null; // { id, to, pct }
  function betterFile(item, than) {
    const a = (item.lang || '').toLowerCase(), b = (than.lang || '').toLowerCase();
    if (item.yt || !a || !b || a === b || Math.abs((item.t || 0) - (than.t || 0)) > TOGETHER_MS) return true;
    const rank = (l) => (SubLib.langMatch(l, prefs.translateTo) ? 2 : SubLib.langMatch(l, 'en') ? 1 : 0);
    return rank(a) > rank(b);
  }

  // Reddit loads captions of posts further down ahead of time. Each file waits here for its own
  // video, and once you watch another one, that one's take over.
  const redditFound = new Map(); // video id -> found file
  let redditNow = '';
  function redditTurn() {
    if (off || !prefsLoaded || liveOn) return;
    const v = watched(), id = redditOf(v);
    if (!id) return;
    if (cues.length && notRedditOf(nameOfSubs(), v)) { clearSubs(); offered = null; }
    if (video !== v && (!cues.length || redditFile(nameOfSubs()) === id)) attach(v);
    const item = redditFound.get(id);
    if (id === redditNow || !item || autoBusy) return;
    redditNow = id; // once each time you come to it: taken off by you, they stay off
    if (!cues.length && offered !== item) showFound(item, true);
  }
  if (onReddit) setInterval(redditTurn, 1000);

  function flushFound() {
    if (!waiting.length) return;
    // Automatic mode decides below: not before we know whether it's on.
    if (!prefsLoaded) { prefsReady.then(flushFound); return; }
    const biggest = pickVideo();
    if (biggest) {
      for (const w of waiting) {
        const age = Date.now() - w.t;
        // Also a paused video: subtitles turned on during a pause wait for it, however long the pause.
        if (age < SETTLE_MS || (isPlaying(biggest) && !w.video && age < WAIT_MS)) w.video = biggest;
      }
    }
    const v = watched() || (waiting.some((w) => w.asked) && biggest);
    if (!v) return;
    for (const w of waiting.splice(0)) if (!notRedditOf(w.item.file, v)) waiting.push(w); // the others: redditTurn
    if (!waiting.length) return;
    const fresh = waiting.splice(0).filter((w) => Date.now() - w.t < WAIT_MS || w.video === v);
    if (!fresh.length) return;
    for (const w of fresh) shownIds.add(w.item.id);
    if (!video || !area(video)) follow(v);
    ensureHost();
    offered = fresh[fresh.length - 1].item;
    enableMouse(true);
    startWatch(); // the card and its button follow the player when an ad ends
    for (const w of fresh) if (!found.some((f) => f.id === w.item.id)) found.unshift(w.item);
    // Automatic mode: the newest file goes straight onto the video, translated.
    // A file you loaded yourself is never replaced. The very captions already
    // on screen (brought back after a reload) aren't offered again: the card
    // would only cover the language switches for a while.
    const item = fresh.map((w) => w.item).reduce((a, b) => (betterFile(b, a) ? b : a));
    if (redditKeptOff(item.file)) return;
    if (showing(item)) { if (!(video && adsOn(video).length)) send({ type: 'find-ads', id: item.id }); return; }
    // Our own press made the player download its default captions: not news,
    // and they must not replace the ones on screen.
    if (item.yt && cues.length && Date.now() - ccPressedAt < 5000) return;
    if (prefs.autoTranslate || askedToTranslate()) {
      // Subtitles you put on yourself (or brought back) stay, and no card asks
      // about the new file: its button waits in the language panel (offered).
      // Languages are compared within one video only: in Reddit's feed the last file may be another post's.
      if ((!cues.length || autoLoaded) && (!lastAuto || redditFile(item.file) !== redditFile(lastAuto.file) || betterFile(item, lastAuto))) {
        lastAuto = item;
        autoBusy = true;
        const id = SubSettings.youTubeId(location.href);
        autoShow(item).finally(() => {
          autoBusy = false;
          if (cues.length && whenOpened.includes(id)) SubSettings.setWhenOpened(id, false).catch(() => {});
        });
      }
    } else { offerFound(item); offerSaved(item); }
    position(true);
  }

  // Automatic mode: subtitles the stream only lists (the player loads them once
  // you turn them on there) are put on by themselves too, as on YouTube
  // (autoCaptions), once a video: closed or switched off, they stay so. It has
  // to play with sound for a few seconds first: a file the player loads by
  // itself goes first. Ads, clips and small previews are left alone.
  const LISTED_MIN = 60; // seconds long at least
  const listedDone = new Set();
  let listedTimer = 0, listedSince = 0;
  let listedFor = { key: '', ticks: 0 };
  function watchListed() {
    listedSince = Date.now();
    if (!listedTimer) listedTimer = setInterval(checkListed, 1000);
  }
  // The same video again after an ad, or at a changed address.
  const listedKeys = (v) => [v.currentSrc, location.pathname + '|' + Math.round(lengthOf(v))];
  async function checkListed() {
    if (off || document.hidden || !prefsLoaded || !prefs.autoTranslate || !prefs.ytCaptions || restorePending || liveOn || autoBusy) return;
    const stop = () => { clearInterval(listedTimer); listedTimer = 0; };
    if (cues.length) {
      if (video) listedKeys(video).forEach((k) => listedDone.add(k));
      return;
    }
    const v = watched();
    if (!v) {
      if (Date.now() - listedSince > WAIT_MS && !findVideos().length) stop(); // a frame without the player
      return;
    }
    if (!(lengthOf(v) >= LISTED_MIN) || !Number.isFinite(lengthOf(v)) || (v.loop && v.muted) || area(v) < 300 * 160) return;
    const keys = listedKeys(v);
    if (keys.some((k) => listedDone.has(k))) return;
    if (listedFor.key !== keys[1]) listedFor = { key: keys[1], ticks: 0 };
    const n = ++listedFor.ticks;
    if (n * 1000 < SETTLE_MS || n % 5) return;
    const item = await send({ type: 'listed-track', dur: lengthOf(v), reddit: redditOf(v) });
    // Nothing fits this video: the list may still be on its way, so a few more tries.
    if (!item && n < 30) return;
    if (cues.length || autoBusy || !isPlaying(v)) return;
    keys.forEach((k) => listedDone.add(k));
    if (item && item.id) showFound(item, true);
  }

  // The subtitles on screen started from this file. YouTube's captions are
  // named by video and language, the way background.js names them.
  // Other sites' captions by the file's name on the page they were loaded on:
  // a reload brings them back before the player downloads them again.
  function showing(item) {
    const base = baseOf().file;
    if (!base) return false;
    if (item.yt) return base.name === ('youtube-' + item.yt + (item.lang ? '.' + item.lang : '')).replace(/[^\w.\-]+/g, '_');
    return !!item.file && pageOfSubs() === SubSettings.pageOf(location.href) && (base.name === item.file || base.name.startsWith(item.file + '.'));
  }

  // The last subtitles of the page a found file belongs to, or null. YouTube's
  // captions name their video: its address may already show the next one.
  async function savedFor(item) {
    try {
      if (!item.yt) return await memRecord();
      const key = 'mem:' + ytPage(item.yt);
      return (await chrome.storage.local.get(key))[key] || null;
    } catch (e) { return null; }
  }

  // Without automatic mode the card offers the file, and this video's
  // subtitles from last time are offered next to it. YouTube changes videos
  // without loading a page, so they weren't offered when it started.
  async function offerSaved(item) {
    if (!item.yt) return;
    const saved = await savedFor(item);
    if (!saved || cues.length) return;
    restorePending = null;
    if (hintEl) hintEl.classList.remove('on'); // "New video" would hide it
    offerRestore(saved);
  }

  // A site's own line at the start of a long video ("Bookmark & share…" on Kshow123):
  // not subtitles, and it kept the "no subtitles" card away.
  function onlyGreeting(b64) {
    const v = liveVideo() || video;
    if (!v || !(lengthOf(v) >= 300)) return false;
    const list = SubLib.parse(SubLib.decode(SubLib.base64ToBytes(b64), 'auto').text);
    return list.length > 0 && list.length <= 2 && list.every((c) => c.end <= 30000);
  }

  // False when it failed.
  // No card here: the toast at the top says "Translating…" and then
  // "Translated to …". Only a failure opens the card, with its buttons.
  // This page's translation from last time comes back instead, as it was
  // (with the AI's lines and your sync), rather than a new one from Google.
  async function autoShow(item) {
    const lang = SubSettings.languageName(prefs.translateTo);
    // Already in that language: shown as they are, nothing goes to Google.
    const from = (item.lang || '').toLowerCase();
    let sameLang = from === prefs.translateTo.toLowerCase() || from.split('-')[0] === prefs.translateTo;
    if (!sameLang && !item.asr) notice(t('Translating to {lang}…', { lang }), 15000);
    let message, mine = null;
    try {
      const saved = await savedFor(item);
      const job = fetching = { id: item.id, to: prefs.translateTo, pct: 0 };
      setTimeout(() => { if (fetching === job) showLangs(6000); }, 1000); // a quick one needs no bar
      const res = await chrome.runtime.sendMessage({ type: 'fetch-item', id: item.id })
        .finally(() => {
          if (fetching === job) { fetching = null; refreshLangs(); }
          if (foundCard && foundCard.busy) drawFound(); // "Translating…" from here on
        });
      // A reload brought this page's subtitles back meanwhile (checkRestore):
      // loading them again would only translate the second language twice.
      if (cues.length && !autoLoaded) return;
      if (!res || !res.ok) throw new Error(res ? res.error : t('Failed.'));
      let name = res.name, b64 = res.b64;
      if (!item.yt && onlyGreeting(b64)) {
        send({ type: 'not-subs', id: item.id });
        if (offered === item) offered = null;
        toastEl?.classList.remove('on');
        return;
      }
      // The language was only a guess from the address, and the lines are in another one (background.js checkGuess).
      if (res.lang && res.lang !== item.lang) {
        item.lang = res.lang;
        item.file = name;
        const was = sameLang;
        sameLang = SubLib.langMatch(res.lang, prefs.translateTo) > 0;
        if (was && !sameLang) notice(t('Translating to {lang}…', { lang }), 15000);
      }
      // Deaf or hard of hearing: the site's captions for the deaf (SDH: sound
      // labels, who is speaking) instead of the ones the player shows. In your
      // language as they are, else in another one (English first), translated.
      let sdhSite = '';
      if (settings.forDeaf && !item.yt) {
        const sdh = await chrome.runtime.sendMessage({ type: 'sdh-track', lang: prefs.translateTo }).catch(() => null);
        if (cues.length && !autoLoaded) return;
        if (sdh && sdh.ok) {
          name = sdh.name;
          b64 = SubLib.bytesToBase64(new TextEncoder().encode(sdh.text));
          sdhSite = sdh.site;
          sameLang = !!SubLib.langMatch(sdh.lang, prefs.translateTo);
          if (!sameLang) notice(t('Translating subtitles for the deaf (SDH) to {lang}…', { lang }), 15000);
        }
      }
      // Another site's file must be the one those subtitles started from.
      if (saved && saved.translatedTo === prefs.translateTo && (item.yt || (saved.original || saved).name === name)) {
        const back = restoreRecord(saved, liveVideo());
        if (back && back.ok) {
          autoLoaded = true;
          restorePending = null;
          const ai = saved.ai && saved.ai.model;
          notice(t('Subtitles from last time:') + ' ' + lang + (ai ? ' · ' + shownModel(ai) : ''), 4000);
          if (aiReady()) showLangs();
          return;
        }
      }
      let autoCaps = false; // only YouTube's automatic captions: say they may be wrong
      // YouTube's automatic captions (speech recognition) are often wrong, and
      // a translation of them worse. Captions written by people go first: in
      // your language as they are, else in another one, translated.
      if (item.asr) {
        const bytes64 = (text) => SubLib.bytesToBase64(new TextEncoder().encode(text));
        const own = await siteTrack(prefs.translateTo);
        const human = own || await siteTrack('*');
        if (cues.length && !autoLoaded) return;
        // With none, the automatic ones are used after all (translated if
        // needed): automatic mode never stops at a card asking you to do it.
        if (human) {
          name = human.name;
          b64 = bytes64(human.text);
          sameLang = !!own;
        } else autoCaps = true;
        if (!sameLang) notice(t('Translating to {lang}…', { lang }), 15000);
      }
      sdhFile = sdhSite ? name : '';
      // Some players (TED) hide the video for a moment while it starts: still the one these are for.
      const on = liveVideo() || (video && video.isConnected ? video : null);
      const r = loadBytes(name, b64, 'auto', on, autoCaps);
      if (!r.ok) throw new Error(r.error);
      mine = file;
      autoLoaded = siteFile = true;
      putOn = '';
      if (sdhSite && sameLang) {
        countOwn();
        notice(t('Subtitles for the deaf (SDH) from {site}: {lang}', { site: sdhSite, lang }), 4000);
        return;
      }
      const autoNote = () => notice(t('YouTube auto-captions: may have mistakes'), 2500);
      if (item.asr && sameLang) {
        if (autoCaps) autoNote();
        else notice(t('Subtitles from {site}: {lang}', { site: 'YouTube', lang }), 4000);
        countOwn();
      }
      if (sameLang) return;
      const done = await translate(prefs.translateTo);
      if (!done.ok) throw new Error(done.error);
      if (autoCaps) autoNote(); // in place of "Translated to …"
      return;
    } catch (e) {
      message = e.message;
    }
    // Replaced or taken off meanwhile: that isn't a failure, and what replaced them speaks for itself.
    if (mine && baseOf().file !== mine) return;
    // Nobody asked for these: no card about them if they couldn't even be read.
    if (item.listed && !cues.length) { toastEl?.classList.remove('on'); return; }
    showFoundCard(item, 'fail', message);
    return false;
  }

  // Media events don't bubble, so listen in the capture phase.
  document.addEventListener('playing', flushFound, true);
  // A real video (not a short clip or a tiny preview) started here: the background keeps the
  // website for the "why did you leave?" page (lib/goodbye.js). At most once a minute per page.
  // Recent video sites for the uninstall page (switched on 2026-11-12, in the privacy policy).
  const RECENT_SITES = true;
  // Also on "timeupdate": a video that autoplays has already fired "playing" before this script loads.
  let siteToldAt = 0;
  const onSitePlay = (event) => {
    const v = event.target;
    if (!(v instanceof HTMLVideoElement) || Date.now() - siteToldAt < 60000) return;
    if (!RECENT_SITES || v.paused || v.duration < 30 || area(v) < 200 * 120) return;
    siteToldAt = Date.now();
    // After the extension is reloaded or updated, this old copy of the script keeps running on
    // the open page, and sendMessage then throws right away (not a rejected promise, so .catch
    // can't see it). Stop listening for good in that case.
    try {
      chrome.runtime.sendMessage({ type: 'video-site' }).catch(() => {});
    } catch (e) {
      document.removeEventListener('playing', onSitePlay, true);
      document.removeEventListener('timeupdate', onSitePlay, true);
    }
  };
  document.addEventListener('playing', onSitePlay, true);
  document.addEventListener('timeupdate', onSitePlay, true);
  document.addEventListener('volumechange', flushFound, true);

  // The card (or its pill) over the video, in the top right corner.
  // Without automatic mode it asks whether to show the subtitles, and gets quieter:
  // the full card once, then only a pill, and once that is closed nothing by itself on
  // this site (the button that comes with the mouse stays, fillLangs). After the third
  // use it offers automatic mode, once. A failure always shows, in automatic mode too.
  const FOUND_ASK_AFTER = 3;
  let foundCard = null; // { item, look: 'full' | 'pill' | 'fail' | 'ask', error, busy, open, others }
  let foundMem = {};    // { seen, uses, asked, quiet: [sites] }, kept for all sites
  const foundMemReady = chrome.storage.local.get('foundCard').then((v) => { foundMem = v.foundCard || {}; }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.foundCard) foundMem = changes.foundCard.newValue || {};
  });
  function saveFoundMem(changes) {
    foundMem = Object.assign({}, foundMem, changes);
    chrome.storage.local.set({ foundCard: foundMem }).catch(() => {});
  }

  // What the button shows: your language, with the second one while dual subtitles are on.
  function foundLangs(item) {
    const second = !settings.dual ? '' : prefs.secondLang && prefs.secondLang !== 'orig' ? prefs.secondLang : item.lang;
    return [prefs.translateTo].concat(second && !sameLanguage(second, prefs.translateTo) ? [second] : []);
  }
  const foundLabel = (item) => t('Show {lang}', { lang: foundLangs(item).map(SubSettings.languageName).join(' + ') });

  async function offerFound(item) {
    await foundMemReady;
    if (overVideo === 'off') return; // offered in the popup, under Found on this page
    if (off || foundCard && foundCard.busy || (foundMem.quiet || []).includes(site)) return;
    showFoundCard(item, foundMem.seen ? 'pill' : 'full');
    if (!foundMem.seen) saveFoundMem({ seen: true });
  }

  function showFoundCard(item, look, error) {
    if (overVideo === 'off') { if (look === 'fail') toast(t('Didn’t work: {error}', { error }), 8000); return; }
    ensureHost();
    const card = foundCard = { item, look, error: error || '', others: [] };
    drawFound();
    keepFound(look === 'pill' ? 8000 : 20000);
    position(true);
    if (look === 'ask') return;
    // The other languages: files the player loaded, and those the site only lists.
    send({ type: 'site-langs' }).then((listed) => {
      if (foundCard !== card) return;
      const shown = foundLangs(item);
      const add = (o) => {
        if (o.lang ? shown.some((l) => sameLanguage(l, o.lang)) || card.others.some((x) => sameLanguage(x.lang, o.lang)) : card.others.some((x) => !x.lang)) return;
        card.others.push(o);
      };
      [item, ...found, ...(listed || []).map((lang) => ({ lang }))].forEach(add);
      if (card.others.length) drawFound();
    });
  }

  function drawFound() {
    const c = foundCard;
    if (!c || !foundEl) return;
    const pill = c.look === 'pill';
    const main = button('main', c.busy ? t('Translating…') : c.look === 'fail' ? t('Try again') : c.look === 'ask' ? t('Yes') : foundLabel(c.item), c.look === 'ask' ? foundAuto : useFromCard);
    main.disabled = !!c.busy;
    if (c.busy) { main.prepend(el('span', 'found-spin')); main.dataset.doing = t('Getting the subtitles…'); }
    const close = closeButton(() => {
      if (pill) saveFoundMem({ quiet: [site, ...(foundMem.quiet || []).filter((s) => s !== site)].slice(0, 100) });
      hideFound();
    });
    if (pill) {
      close.title = t('Don’t show here');
      close.setAttribute('aria-label', close.title);
      const more = button('x', '', () => { c.look = 'full'; drawFound(); keepFound(20000); });
      more.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h.01M8 8h.01M13 8h.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
      more.title = t('Subtitles found');
      more.setAttribute('aria-label', more.title);
      foundEl.replaceChildren(main, more, close);
    } else {
      const nodes = [close, el('strong', '', t(c.look === 'fail' ? 'Translation didn’t work' : c.look === 'ask' ? 'Do this automatically?' : 'Subtitles found'))];
      if (c.look === 'fail') nodes.push(el('p', 'bad', c.error));
      if (c.look === 'ask') nodes.push(el('p', '', t('Subtitles will then appear by themselves. You can turn this off in the extension.')));
      const links = el('div', 'found-links');
      if (c.look === 'ask') links.append(button('', t('No'), hideFound));
      else {
        const [only] = c.others;
        if (c.others.length === 1) { // one language: its own button, nothing to unfold
          links.append(button('', only.lang ? t('Show {lang}', { lang: SubSettings.languageName(only.lang) }) : t('Original'), () => showOther(only)));
        } else if (c.others.length) {
          const more = button('', t('{n} more languages', { n: c.others.length }), () => { c.open = !c.open; drawFound(); keepFound(20000); });
          more.setAttribute('aria-expanded', String(!!c.open));
          more.insertAdjacentHTML('beforeend', '<svg width="11" height="11" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>');
          links.append(more);
        }
        const save = button('', c.saved ? t('Saved to Downloads') : c.saving ? t('Download') + ' ' + percent(c.pct || 0) : t('Download'), saveFound);
        save.disabled = !!c.saving;
        if (c.saving) save.dataset.doing = t('Download');
        links.append(save);
      }
      nodes.push(main, links);
      if (c.open && c.others.length > 1 && c.look !== 'ask') {
        const list = el('div', 'found-list');
        for (const o of c.others) list.append(button('', o.lang ? cap(SubSettings.languageName(o.lang)) : t('Original'), () => showOther(o)));
        nodes.push(list);
      }
      foundEl.replaceChildren(...nodes);
    }
    foundEl.classList.toggle('pill', pill);
    foundEl.classList.add('on');
  }

  // Goes away after a while, but never under the mouse or while it works.
  function keepFound(ms) {
    clearTimeout(foundTimer);
    foundTimer = setTimeout(() => (foundCard && (foundCard.busy || foundCard.saving) || hovered(foundEl) || foundEl.matches(':focus-within') ? keepFound(2500) : hideFound()), ms);
  }

  // The same way as automatic mode: this page's subtitles from last time, the site's own
  // in your language, or a translation. A failure opens the card (autoShow).
  async function useFound(item) {
    autoLoaded = true; // you asked for these: they may replace what is on screen
    if (await autoShow(item) === false || !cues.length) return false;
    const uses = (foundMem.uses || 0) + 1;
    const ask = !prefs.autoTranslate && !foundMem.asked && uses >= FOUND_ASK_AFTER;
    if (!prefs.autoTranslate && !foundMem.asked) saveFoundMem(ask ? { uses, asked: true } : { uses });
    if (ask) showFoundCard(item, 'ask');
    return !ask;
  }
  async function useFromCard() {
    const card = foundCard;
    card.busy = true;
    drawFound();
    await useFound(card.item);
    card.busy = false;
    if (foundCard === card) hideFound(); // else the failure or the question took its place
  }
  function foundAuto() {
    SubSettings.saveTranslation({ autoTranslate: true });
    hideFound();
  }

  // Another language the site has, as it is.
  async function showOther(o) {
    const card = foundCard;
    try {
      let name, b64, asr = false;
      if (o.id) {
        const res = await chrome.runtime.sendMessage({ type: 'fetch-item', id: o.id });
        if (!res || !res.ok) throw new Error(res ? res.error : t('Failed.'));
        ({ name, b64, asr } = res);
      } else {
        const own = await siteTrack(o.lang);
        if (!own) throw new Error(t('Failed.'));
        name = own.name;
        b64 = SubLib.bytesToBase64(new TextEncoder().encode(own.text));
      }
      const r = loadBytes(name, b64, 'auto', liveVideo(), asr);
      if (!r.ok) throw new Error(r.error);
      if (foundCard === card) hideFound();
    } catch (e) {
      toast(t('Didn’t work: {error}', { error: e.message }), 5000);
    }
  }

  async function saveFound() {
    const card = foundCard;
    card.saving = true;
    card.pct = 0;
    drawFound();
    try {
      const res = await chrome.runtime.sendMessage({ type: 'convert-item', id: card.item.id, format: 'srt' });
      if (!res || !res.ok) throw new Error(res ? res.error : t('Failed.'));
      SubLib.saveText(res.text, res.filename);
      card.saved = true;
    } catch (e) {
      toast(t('Didn’t work: {error}', { error: e.message }), 5000);
    }
    card.saving = false;
    if (foundCard === card) drawFound();
  }

  function hideFound() {
    clearTimeout(foundTimer);
    foundCard = null;
    if (foundEl) foundEl.classList.remove('on');
    found.length = 0;
  }

  // ---------- popup / background messages ----------

  // Seconds of this video watched so far (the popup offers subtitles from the
  // audio only once a video has played a while and none were found).
  function playedFor(v) {
    let sec = 0;
    try { for (let i = 0; i < v.played.length; i++) sec += v.played.end(i) - v.played.start(i); } catch (e) { /* none */ }
    return Math.round(sec);
  }
  // A live stream: no end, or (HLS, YouTube, an endless file) a length that keeps growing.
  // Growing for a while and still at it: a normal video's length is only corrected at the start.
  const growing = new WeakMap(); // video -> { from, since, to, at }
  document.addEventListener('durationchange', (e) => {
    const v = e.target, d = v.duration, g = growing.get(v), now = Date.now();
    if (!Number.isFinite(d)) return;
    if (g && d >= g.to && d - g.to < 60) Object.assign(g, { to: d, at: now });
    else growing.set(v, { from: d, since: now, to: d, at: now });
  }, true);
  function isStream(v) {
    if (disneyClock || !v.duration) return false;
    const g = growing.get(v), yt = /(^|\.)youtube\.com$/.test(location.hostname) && youTubeInfo();
    return !!(yt && yt.live) || v.duration > 1e7 // also the huge numbers some players use for "no end"
      || (!!g && g.at - g.since > 8000 && g.to - g.from > 5 && (v.paused || Date.now() - g.at < 30000));
  }
  function videoList() {
    const current = video && cues.length ? video : pickVideo();
    return findVideos().map((v, index) => {
      const r = v.getBoundingClientRect();
      const tracks = [...v.textTracks].map((t, ti) => ({
        index: ti, label: t.label, language: t.language, kind: t.kind,
        count: t.cues ? t.cues.length : 0,
        preview: t.cues && t.cues.length ? String(t.cues[0].text || '').split('\n')[0] : '',
      })).filter((t) => t.count > 0);
      return {
        index, width: Math.round(r.width), height: Math.round(r.height), visible: area(v) > 0,
        playing: isPlaying(v), current: v === current, tracks, played: playedFor(v), stream: isStream(v),
      };
    }).filter((x) => x.visible || x.tracks.length);
  }

  // The episode or film name, for the found-subtitles cards. Players that
  // fill the system media controls know it best, then the page's share title,
  // then the tab title without a trailing " | Site name".
  function pageTitle() {
    let t = '';
    try { t = (navigator.mediaSession && navigator.mediaSession.metadata && navigator.mediaSession.metadata.title) || ''; } catch (e) { /* ignore */ }
    if (!t) {
      const og = document.querySelector('meta[property="og:title"], meta[name="twitter:title"]');
      t = (og && og.content) || document.title || '';
    }
    const host = location.hostname.replace(/[^a-z0-9]/gi, '').toLowerCase();
    const parts = t.split(/\s+[|\u2013\u2014\-\u00b7]\s+/);
    if (parts.length > 1) {
      const last = parts[parts.length - 1].replace(/[^a-z0-9]/gi, '').toLowerCase();
      if (last && host.includes(last)) parts.pop();
    }
    return parts.join(' \u00b7 ').replace(/\s+/g, ' ').trim().slice(0, 120);
  }

  // A small picture of what the video shows, for the popup, or null: protected films and
  // videos from another site can't be read. It stays in the browser.
  function videoPicture(v) {
    if (!v || v.readyState < 2 || !v.videoWidth || v.mediaKeys) return null;
    try {
      const c = document.createElement('canvas');
      c.width = 720;
      c.height = Math.round(720 * v.videoHeight / v.videoWidth);
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(v, 0, 0, c.width, c.height);
      // All dark (a fade, a protected film): nothing to see.
      const d = x.getImageData(0, 0, c.width, c.height).data;
      let sum = 0, n = 0;
      for (let i = 0; i < d.length; i += 4 * 97) { sum += d[i] + d[i + 1] + d[i + 2]; n += 3; }
      return sum / n < 16 ? null : c.toDataURL('image/jpeg', 0.75);
    } catch (e) { return null; }
  }

  function report() {
    return {
      title: pageTitle(),
      url: location.href,
      host: location.hostname,
      top: window === window.top,
      videos: videoList(),
      siteHidden: siteHiddenLog.slice(0, 4),
      siteVisible: siteSeen,
      loaded: cues.length ? {
        name: (original ? original.file : file).name, count: cues.length,
        encoding: (original ? original.file : file).encoding, usedEncoding: (original ? original.file : file).usedEncoding,
        translatedTo: original ? file.translatedTo : '',
        already: !original && alreadyIn && alreadyIn.list === cues ? alreadyIn.lang : '', // shown as they are, nothing to translate
        ai: original ? aiReport(cues) : null,
        on: anyOn(), lang: origLang, known: [...translations.keys()], // translations that come back at once
      } : null,
    };
  }

  // Cues from the video's own text tracks (method 1 of capture), as WebVTT text.
  function trackAsVtt(videoIndex, trackIndex) {
    const v = findVideos()[videoIndex];
    const t = v && v.textTracks[trackIndex];
    if (!t || !t.cues) return null;
    const list = [...t.cues].map((c) => ({ start: Math.round(c.startTime * 1000), end: Math.round(c.endTime * 1000), text: c.text || '' }));
    return SubLib.toVTT(list);
  }

  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (off && (msg.type === 'load' || msg.type === 'translate')) {
      reply({ ok: false, error: t('Subtitle Overlay is turned off on this site.') });
      return;
    }
    switch (msg.type) {
      case 'load': {
        const v = msg.videoIndex != null ? findVideos()[msg.videoIndex] : null;
        if (v) pinned = v;
        // A transcript with what was said beside it (the queue's Show on…): as after a reload.
        if (msg.record && msg.record.original) {
          const r = restoreRecord(Object.assign({}, msg.record, { offset: undefined }), v || pickVideo());
          if (r.ok) notice(t('Loaded {n} lines', { n: cues.length }));
          reply(r);
          return;
        }
        reply(loadBytes(msg.name, msg.b64, msg.encoding, v, msg.asr, msg.made));
        return;
      }
      case 'stream-ads': {
        const v = liveVideo();
        if (!v) return;
        adsInside = Object.assign({ v, src: v.currentSrc || v.src || '' }, msg.ads);
        kick();
        return;
      }
      case 'video-picture':
        reply({ src: videoPicture(findVideos()[msg.index]) });
        return;
      case 'set-encoding': {
        if (!file) return reply({ ok: false, error: t('Nothing loaded.') });
        const src = original ? original.file : file; // a new encoding starts again from the original
        reply(loadBytes(src.name, src.b64, msg.encoding, video, src.asr));
        return;
      }
      case 'use-font':
        // The popup waits for this to say "on the video".
        SubRender.ensureFont(document, msg.font)
          .then(() => { position(true); reply({ ok: true }); }, (e) => reply({ ok: false, error: e.message }));
        return true;
      case 'clear':
        clearSubs();
        forgetPage();
        reply({ ok: true });
        return;
      case 'translate':
        translate(msg.to).then(reply);
        return true;
      case 'relanguage':
        // The popup's language picker: answers when the new language is on the video.
        relanguage(msg.to).then(reply);
        return true;
      case 'translate-progress':
        if (translating && translating.to === msg.to && msg.done > translating.done) {
          translating.done = msg.done;
          refreshLangs();
        }
        return;
      case 'ai-wait': {
        // The AI asked to wait (too many requests): the card says so instead of standing still.
        const s = translations.has(msg.to) && aiState.get(translations.get(msg.to));
        if (s && s.running) { s.waiting = true; refreshLangs(); }
        return;
      }
      case 'item-progress':
        if (fetching && fetching.id === msg.id) { fetching.pct = msg.pct; refreshLangs(); }
        if (foundCard && foundCard.item.id === msg.id && (foundCard.busy || foundCard.saving)) {
          // Only the number changes: a card built again under the mouse would lose clicks.
          foundCard.pct = msg.pct;
          for (const b of foundEl.querySelectorAll('[data-doing]')) b.lastChild.data = b.dataset.doing + ' ' + percent(msg.pct);
        }
        return;
      case 'show-original':
        showOriginal();
        reply({ ok: true });
        return;
      case 'improve':
        // "Improve with …" in the popup: the translation on the video.
        if (!original) return reply({ ok: false, error: t('Nothing loaded.') });
        if (!aiReady()) return reply({ ok: false, error: t('Choose a model in the extension popup.') });
        if (nativeSite.has(cues)) return reply({ ok: false, error: t('Subtitles from {site}: {lang}', { site: nativeSite.get(cues), lang: SubSettings.languageName(file.translatedTo) }) });
        improve(file.translatedTo, baseOf(), cues, false);
        showLangs();
        reply({ ok: true });
        return;
      case 'stop-improve':
        if (original) stopImproving(file.translatedTo, cues);
        reply(true);
        return;
      case 'ai-live-check':
        // The queue tab: is this pass still going, and may it go now?
        if (msg.queueFirst != null) queueFirstUntil = msg.queueFirst ? Date.now() + QUEUE_FIRST_MS : 0;
        reply({ running: improving.has(msg.to) });
        return;
      case 'ai-live-stop':
        // × on this pass in the queue tab.
        if (translations.has(msg.to)) stopImproving(msg.to, translations.get(msg.to), true);
        reply({ ok: true });
        return;
      case 'export':
        reply(file ? { name: file.name, b64: file.b64, encoding: file.encoding } : null);
        return;
      case 'select-video': {
        const v = findVideos()[msg.index];
        if (!v) return reply({ ok: false });
        pinned = v;
        if (cues.length) attach(v);
        reply({ ok: true });
        return;
      }
      case 'track-vtt':
        reply({ text: trackAsVtt(msg.videoIndex, msg.trackIndex) });
        return;
      case 'run-action':
        if (cues.length) runAction(msg.action);
        return;
      case 'subs-found':
        // YouTube downloads its captions right after you turn CC on: those count as asked for.
        reply({ shown: showFound(msg.item, !!msg.item.yt && Date.now() - ccAskedAt < 10000) });
        return;
      case 'subs-listed':
        watchListed();
        reply(true);
        return;
      case 'page-changed':
        // Another episode without a new page: files found before belong to the previous one.
        waiting.length = 0;
        offered = null;
        hideFound();
        return;
      case 'tab-subs':
        tabHasSubs = msg.has;
        return;
      case 'live-on':
        tabHeard = true;
        if (!off && liveBegin(msg.mode, msg.inPage) && !msg.inPage) {
          notice(liveMode === 'transcribe' ? t('Making subtitles from the audio.\nYou won’t hear this tab. Use other tabs freely, just keep this one open.') : t('Live subtitles: listening…'), 10000);
        }
        return;
      case 'live-line':
        if (!off) liveLine(msg);
        return;
      case 'live-collect':
        // Transcribing is done: every line, for the queue.
        if (liveOn && liveMode === 'transcribe' && liveCues.length) {
          reply({ lines: readable(liveCues).map((c) => Object.assign({ start: c.start, end: c.end, text: c.text }, c.doubt ? { doubt: true } : {}, typeof c.speech === 'number' ? { speech: c.speech } : {})), title: liveFrom.title || document.title, page: liveFrom.page || location.href, short: liveShortOf(), dur: liveDurOf(), name: liveFrom.name, named: liveFrom.named });
        }
        return;
      case 'live-lang':
        if (!off && liveOn && liveMode === 'live') liveRelanguage(msg.to);
        return;
      case 'sample-progress':
      case 'sample-done':
      case 'sample-failed':
        trialNews(msg);
        return;
      case 'live-queued':
        if (noSubsUp && noSubsUp.step === 'whole') { noSubsStep('queue'); return; }
        notice(t('Done listening: {n} lines went to the translation queue.', { n: msg.lines }), 8000);
        return;
      case 'live-progress':
        if (off || !liveOn || (noSubsUp && noSubsUp.step === 'whole' && !msg.language)) return;
        if (msg.language) {
          notice(t('Live subtitles hear: {lang}', { lang: SubSettings.languageName(msg.language) }), 4000);
        } else if (msg.ready && liveMode === 'transcribe' && video && video.paused && !video.ended) {
          notice(t('Press Play on the video: the subtitles are made while it plays to the end.'), 15000);
        } else if (msg.ready) notice(t('Speech model ready. Lines come a few seconds after they are said.'), 5000);
        else notice(t('Downloading the speech model (once): {pct}% of {mb} MB', { pct: msg.pct, mb: msg.mb }), 60000);
        return;
      case 'live-off':
        if (!liveOn) return;
        liveEnd();
        notice(msg.error || t('Live subtitles stopped'), msg.error ? 8000 : 3000);
        return;
      case 'fetch-url':
        // Fallback download from inside the page, with the page's own cookies.
        // A server that allows every site ("*") must be asked without cookies,
        // or the browser blocks the answer (megaplay.buzz players on kotoplay.to):
        // a blocked request ends in a TypeError, so that one is tried again so.
        fetch(msg.url, { credentials: 'include' })
          .catch((e) => { if (e instanceof TypeError) return fetch(msg.url, { credentials: 'omit' }); throw e; })
          .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer(); })
          .then((buf) => reply({ ok: true, b64: SubLib.bytesToBase64(new Uint8Array(buf)) }))
          .catch((e) => reply({ ok: false, error: String(e.message || e) }));
        return true;
    }
  });

  // YouTube's CC button also switches our subtitles: off hides them, on shows
  // them again (like Alt + S). With none of ours on screen, turning it on asks
  // for subtitles. The button itself is only pressed for you when they are
  // YouTube's captions (or came by themselves in automatic mode).
  const fromYouTube = () => { const f = original ? original.file : file; return !!f && (/^youtube-/.test(f.name || '') || autoLoaded); };
  let ccAskedAt = 0;
  let ccPressedAt = 0; // when we last pressed YouTube's button for you (syncCcButton)
  // This video's captions go through the same steps as a new find: in
  // automatic mode the translation from last time or a new one from Google
  // (with Improve in the card), otherwise the card. Also when they were
  // offered before, and without waiting for sound. If the player hasn't
  // downloaded them yet, it does so now and 'subs-found' sees ccAskedAt.
  async function askForCaptions() {
    const id = SubSettings.youTubeId(location.href);
    if (!id) return;
    ccAskedAt = Date.now();
    const items = await send({ type: 'recent-found', all: true });
    const item = (items || []).find((i) => i.yt === id);
    if (item && !cues.length) showFound(item, true);
  }
  if (/(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname)) {
    let ccButton = null;
    // YouTube's player on other sites has buttons of its own.
    const onEmbed = location.pathname.startsWith('/embed/');
    const CC_BUTTON = '.ytp-subtitles-button' + (onEmbed ? ', .ytmClosedCaptioningButtonButton' : '');
    const CC_PLACES = CC_BUTTON + ', .ytp-settings-menu';
    let ytPlayer = null;
    const barWatch = new MutationObserver(liftForControls);
    // YouTube also flips the button by itself now and then (seen while
    // nothing was touched, around ads, and going fullscreen), so only your
    // own use of it switches ours: a press on it or on its settings menu, or
    // the C key. The press, not only the click: the button may switch first.
    let ccTouchedAt = 0;
    let ccPress = false; // that was a press on the button itself (or C), and it hasn't switched yet
    let ccHid = null; // shownBefore when the button hid ours: switching back on by itself soon after brings them back
    let ccHidAt = 0;
    const onCcTouch = (e) => {
      if (!e.isTrusted) return;
      const at = e.composedPath().filter((n) => n.matches && n.matches(CC_PLACES));
      if (!at.length) return;
      ccTouchedAt = Date.now();
      ccPress = at.some((n) => n.matches(CC_BUTTON));
    };
    document.addEventListener('pointerdown', onCcTouch, true);
    document.addEventListener('click', onCcTouch, true);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') onCcTouch(e);
      if (e.isTrusted && (e.code === 'KeyC' || /^c$/i.test(e.key)) && !e.altKey && !e.ctrlKey && !e.metaKey && !isTyping(e)) { ccTouchedAt = Date.now(); ccPress = true; }
    }, true);
    // YouTube keeps players it no longer shows in the page (a channel's trailer, before the
    // video you opened from there): the button is the one on the video, never just the first.
    function findCcButton() {
      const all = [...document.querySelectorAll(CC_BUTTON)];
      const p = all.length > 1 && video && area(video) && video.closest('.html5-video-player');
      return (p && all.find((b) => p.contains(b))) || all.find((b) => b.offsetParent && !smallPlayer(b)) || all[0];
    }
    ytCcWorks = () => !!ccButton && ccButton.isConnected && !!ccButton.offsetParent && ccButton.getAttribute('aria-disabled') !== 'true';
    const adPlays = () => { const p = ccButton.closest('.html5-video-player'); return !!p && p.classList.contains('ad-showing'); };
    let ccBefore = null; // the button's state before our press, while that press stands (null: it's your own)
    // You switched the button off while ours were still on their way (the player had
    // the captions, we hadn't shown them yet): the video id, so they arrive hidden.
    let ccOffEarly = '';
    const CC_MEMORY = 'yt-player-caption-persistence';
    let ccMemory = null; // what YouTube remembered before that press
    // Ours can show with the button off (brought back in automatic mode, or
    // captions the player loaded by itself). Press it for you, so one press
    // from you switches them off instead of a first press that seems to do
    // nothing. A press we made is taken back when ours go away, or YouTube's
    // own captions would appear. At most one try in 5 s: nothing fights
    // YouTube if it refuses or flips it back.
    function syncCcButton() {
      if (!ccButton || !ccButton.isConnected || ccButton.getAttribute('aria-disabled') === 'true' || !ccButton.offsetParent) return;
      const on = ccButton.getAttribute('aria-pressed') === 'true';
      if (ccOffEarly && ccOffEarly !== SubSettings.youTubeId(location.href)) ccOffEarly = '';
      if (ccOffEarly && cues.length && !on && fromYouTube()) {
        // They came after you switched the button off: hidden, and the button stays off.
        // Switching it on shows them, translated meanwhile.
        ccOffEarly = '';
        if (anyOn()) {
          hideAll();
          ccHid = shownBefore;
          lastKey = '';
          position(true);
          render(true);
          refreshLangs();
        }
        return;
      }
      const now = Date.now();
      if (now - ccTouchedAt < 1500 || now - ccPressedAt < 5000 || adPlays()) return;
      let want = on;
      if (off || !cues.length) want = ccBefore === null ? on : ccBefore;
      // The button follows ours: all of ours switched off over the video turns
      // it off too, or YouTube's own captions would show in their place.
      else if (fromYouTube()) want = anyOn();
      if (want === on) return;
      if (ccBefore === null) { ccBefore = on; readCcMemory(); }
      ccPressedAt = now;
      ccButton.click();
      keepCcMemory();
      // Back where you had it: your own state again.
      if (want === ccBefore) ccBefore = null;
    }
    // Automatic mode: YouTube sends captions only with its button on, and many
    // people never press it. Pressed for you, once a video, when the video is in
    // another language than yours. Nothing came: syncCcButton takes the press back.
    // Switched off by you (ccOffEarly): stays off on this video.
    let autoCcId = '';
    let startedLate = !!window.__subOverlayLate; // installed while this tab was already open (background.js)
    // Also in YouTube's player on other sites: there only with sound, as pages
    // play muted ones as decoration.
    function autoCaptions() {
      if (off || !prefsLoaded || cues.length || (location.pathname !== '/watch' && !onEmbed)) return;
      if (!(prefs.autoTranslate && prefs.ytCaptions) && !askedToTranslate()) return;
      const id = SubSettings.youTubeId(location.href);
      if (!id || id === autoCcId || id === ccOffEarly) return;
      if (!ccButton || !ccButton.isConnected || !ccButton.offsetParent) return;
      const on = ccButton.getAttribute('aria-pressed') === 'true';
      if (on && !startedLate) return;
      // Really playing, not an ad, and a moment in: subtitles from last time come back by themselves first.
      const player = ccButton.closest('.html5-video-player') || document.getElementById('movie_player');
      const v = player && player.querySelector('video');
      if (!v || v.paused || v.currentTime < 1 || player.classList.contains('ad-showing')) return;
      if (onEmbed && !audible(v)) return;
      const now = Date.now();
      if (now - ccTouchedAt < 1500 || now - ccPressedAt < 5000) return;
      let info = null;
      const got = (e) => { try { info = JSON.parse(e.detail); } catch (err) { /* no list */ } };
      document.addEventListener('subtitle-overlay-yt-tracks', got);
      document.dispatchEvent(new CustomEvent('subtitle-overlay-yt-tracks-ask'));
      document.removeEventListener('subtitle-overlay-yt-tracks', got);
      if (!info || info.v !== id) return; // the player still holds the previous video
      autoCcId = id;
      if (info.live || !info.tracks.length) return;
      // The automatic captions are in the language spoken. With none, the ones written by people tell.
      const spoken = info.tracks.filter((x) => x.asr);
      if (!settings.forDeaf && (spoken.length ? spoken : info.tracks).every((x) => SubLib.langMatch(x.lang, prefs.translateTo))) return;
      if (on) {
        // The player got its captions before we were here: off and on again, and it sends them once more.
        startedLate = false;
        ccPressedAt = now;
        const b = ccButton;
        b.click();
        setTimeout(() => { if (b.getAttribute('aria-pressed') !== 'true') b.click(); }, 700);
        return;
      }
      ccBefore = false;
      readCcMemory();
      ccPressedAt = now;
      ccButton.click();
      keepCcMemory();
    }
    // YouTube remembers the button's state for later videos: that stays your
    // own choice. It writes a moment after the press, once the captions have
    // loaded, so this repeats for as long as the press is ours.
    // (On another site the browser may not let YouTube's player keep anything.)
    function readCcMemory() {
      try { ccMemory = localStorage.getItem(CC_MEMORY); } catch (e) { ccMemory = null; }
    }
    function keepCcMemory() {
      try {
        if (ccMemory === null) localStorage.removeItem(CC_MEMORY);
        else localStorage.setItem(CC_MEMORY, ccMemory);
      } catch (e) { /* nothing is kept */ }
    }
    // Leaving right after our press, before the next round below.
    window.addEventListener('pagehide', () => { if (ccBefore !== null) keepCcMemory(); });
    const ccWatch = new MutationObserver((changes) => {
      if (changes[0].oldValue === ccButton.getAttribute('aria-pressed')) return; // written again, not switched
      const yours = Date.now() - ccTouchedAt < 1500;
      const press = yours && ccPress;
      ccPress = false;
      if (yours) ccBefore = null;
      if (off) return;
      const on = ccButton.getAttribute('aria-pressed') === 'true';
      if (!cues.length) {
        if (on) { ccOffEarly = ''; askForCaptions(); } else if (yours) ccOffEarly = SubSettings.youTubeId(location.href) || '';
        return;
      }
      // Your press always switches ours, also while the button said something else than what
      // shows (just after Alt + S, or with your own file): syncCcButton sets it right after.
      if (press ? !anyOn() : on && !anyOn() && fromYouTube()
        // Off and on again by itself: back as they were, unless you switched something meanwhile.
        && (yours || (ccHid && ccHid === shownBefore && Date.now() - ccHidAt < 3000))) showAll();
      else if (press || (!on && yours && anyOn() && fromYouTube())) { hideAll(); ccHid = shownBefore; ccHidAt = press ? Date.now() : Infinity; }
      else return;
      position(true);
      render(true);
      refreshLangs();
    });
    // The player (and its button) can be rebuilt when YouTube changes videos.
    setInterval(() => {
      const p = video && video.closest && video.closest('.html5-video-player');
      if (p && p !== ytPlayer) {
        barWatch.disconnect();
        ytPlayer = p;
        barWatch.observe(p, { attributes: true, attributeFilter: ['class'] });
        liftForControls();
      }
      const b = findCcButton();
      if (b && b !== ccButton) {
        ccWatch.disconnect();
        // Another player's button: our press on the old one is nothing to take back here.
        if (ccButton && ccButton.closest('.html5-video-player') !== b.closest('.html5-video-player')) ccBefore = null;
        ccButton = b;
        ccWatch.observe(b, { attributes: true, attributeOldValue: true, attributeFilter: ['aria-pressed'] });
      }
      const early = ytEarly.length && ytEarly.find((x) => x.v === addressVideo());
      if (early && !off && !(ccButton && ccButton.offsetParent && ccButton.getAttribute('aria-pressed') !== 'true')) {
        ytEarly = [];
        takeYtFile(early.detail);
      }
      autoCaptions();
      syncCcButton();
      if (ccBefore !== null) keepCcMemory();
    }, 1000);
  }

  // Reddit's CC button also switches our subtitles, like YouTube's. Its own captions stay
  // hidden under ours, so each press simply switches ours. With none of ours on
  // that video yet, a press asks for them.
  if (onReddit) {
    document.addEventListener('click', (e) => {
      if (!e.isTrusted || off) return;
      const path = e.composedPath();
      const v = findVideos().find((x) => area(x) && path.includes(playerOf(x)));
      if (!v) return;
      redditTouched = v; // from now on this one is being watched, also muted
      const b = path.find((n) => n.matches && n.matches(CC_KINDS));
      if (!b || !isCcButton(b) || !onPlayer(v, CC_KINDS).includes(b)) return;
      if (cues.length && v === video) return runAction({ kind: 'toggle', soft: true });
      // None of ours on this video yet: its captions are asked for, also when offered before.
      if (autoBusy) return;
      const id = redditOf(v), item = id ? redditFound.get(id) : [...redditFound.values()].pop();
      redditNow = '';
      offered = null;
      if (id) redditTurn();
      else if (item && !cues.length) showFound(item, true);
    }, true);
  }

  // Bilibili.tv and Oneplay: the bar shows and hides by a class on the player (see bilibiliBar, oneplayBar).
  if (onBilibili || onOneplay) {
    let display = null;
    const barWatch = new MutationObserver(liftForControls);
    setInterval(() => {
      const d = video && video.closest && (onOneplay ? video.closest('.ef-player')
        : video.closest('.player-mobile-box')?.querySelector('.player-mobile-display'));
      if (d && d !== display) {
        barWatch.disconnect();
        display = d;
        barWatch.observe(d, { attributes: true, attributeFilter: ['class'] });
        liftForControls();
      }
    }, 1000);
  }

  // YouTube: caption files copied from the player by youtube-hook.js.
  document.addEventListener('subtitle-overlay-yt', (e) => {
    if (!off && typeof e.detail === 'string') takeYtFile(e.detail);
  });
  // The last few of another video. The next video's can come before its address: taken once it shows
  // (the 1 s round above), unless the CC button is there and off (Shorts have none).
  var ytEarly = []; // var: that round may start before this line runs
  function takeYtFile(detail) {
    try {
      const { url, text, tracks } = JSON.parse(detail);
      // Captions of another video: an ad before this one, or a preview playing in a list of
      // videos (also while yours plays on in the miniplayer, where the address names none).
      const embed = location.pathname.startsWith('/embed/');
      const page = SubSettings.youTubeId(location.href) || (!embed && cues.length && SubSettings.youTubeId(pageOfSubs()));
      const v = new URL(url).searchParams.get('v');
      if (page && v !== page && (!embed || document.querySelector('.html5-video-player.ad-showing'))) {
        ytEarly = [...ytEarly, { v, detail }].slice(-3);
        return;
      }
      sendOrWarn({ type: 'yt-captions', url, text, tracks });
    } catch (err) { /* ignore */ }
  }
  document.dispatchEvent(new CustomEvent('subtitle-overlay-yt-ask'));

  // Netflix and Disney+: the controls come and go with the mouse: lift the subtitles above
  // them meanwhile. Checked at most once a frame, plus a late look once a fade-out has finished.
  let liftQueued = false, liftLate = 0;
  function queueLift() {
    if (liftQueued) return;
    liftQueued = true;
    requestAnimationFrame(() => { liftQueued = false; liftForControls(); });
    clearTimeout(liftLate);
    liftLate = setTimeout(liftForControls, 400);
  }

  // Disney+: the film's clock from disney-hook.js, and the controls (see disneyBar).
  if (onDisney) {
    document.addEventListener('subtitle-overlay-disney', (e) => {
      if (typeof e.detail !== 'string') return;
      try {
        const c = JSON.parse(e.detail);
        disneyClock = c && Number.isFinite(c.shift) && Number.isFinite(c.length) ? { shift: c.shift, length: c.length, held: c.held === true } : null;
      } catch (err) { return; }
      kick(); // also while paused: the line for the new moment
    });
    document.dispatchEvent(new CustomEvent('subtitle-overlay-disney-ask'));
    let controls = null;
    const barWatch = new MutationObserver(queueLift);
    setInterval(() => {
      if (off || !video) return;
      hideDisneySubs();
      const o = disneyPart('main-app-controls-overlay, controls-overlay');
      if (!o || o === controls) return;
      barWatch.disconnect();
      controls = o;
      barWatch.observe(o.shadowRoot, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
      queueLift();
    }, 1000);
  }

  // Netflix: subtitle files copied from the player by netflix-hook.js.
  if (onNetflix) {
    let nfRoot = null;
    const nfWatch = new MutationObserver(queueLift);
    setInterval(() => {
      const root = document.querySelector('.watch-video') || (video && video.parentElement);
      if (root && root !== nfRoot) {
        nfWatch.disconnect();
        nfRoot = root;
        nfWatch.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
        queueLift();
      }
    }, 1000);
    document.addEventListener('mousemove', queueLift, { passive: true });
    document.addEventListener('subtitle-overlay-page', (e) => {
      if (!off && typeof e.detail === 'string') send({ type: 'page-subtitles', text: e.detail });
    });
    document.dispatchEvent(new CustomEvent('subtitle-overlay-page-ask'));
    // The title's subtitle languages, for using Netflix's own ones in your language.
    document.addEventListener('subtitle-overlay-nf-tracks', (e) => {
      if (off || typeof e.detail !== 'string') return;
      try {
        const { movieId, tracks } = JSON.parse(e.detail);
        send({ type: 'nf-tracks', movieId, tracks });
      } catch (err) { /* ignore */ }
    });
    document.dispatchEvent(new CustomEvent('subtitle-overlay-nf-tracks-ask'));
    // The language you translate into, for netflix-hook.js: it asks Netflix for
    // those subtitles even where Netflix doesn't list them. Netflix's own codes
    // differ for a few languages. Turned off on Netflix: nothing is asked.
    const NF_LOCALE = { 'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant', tl: 'fil', no: 'nb' };
    const keepLocale = () => {
      try {
        if (off || !prefs.translateTo) localStorage.removeItem('subtitleOverlayLang');
        else localStorage.setItem('subtitleOverlayLang', NF_LOCALE[prefs.translateTo] || prefs.translateTo);
      } catch (err) { /* storage blocked: Netflix's own list only */ }
    };
    Promise.all([prefsReady, SubSettings.loadOffSites()]).then(([, list]) => {
      if (SubSettings.isOff(list, site)) off = true;
      keepLocale();
    });
    chrome.storage.onChanged.addListener((c, area) => {
      if (area === 'local' && (c.translateTo || c.offSites)) setTimeout(keepLocale, 0); // after the listener above updated prefs and off
    });
  }

  // Prime Video: the title's subtitle languages, listed by prime-hook.js, for
  // using Amazon's own ones in your language.
  document.addEventListener('subtitle-overlay-site-tracks', (e) => {
    if (off || typeof e.detail !== 'string') return;
    try {
      const { site, id, tracks } = JSON.parse(e.detail);
      send({ type: 'site-tracks', site, id, tracks });
    } catch (err) { /* ignore */ }
  });
  document.dispatchEvent(new CustomEvent('subtitle-overlay-site-tracks-ask'));

  window.__subOverlay = { report };
  // The interface text waits for its language file, so labels built below aren't left in English.
  Promise.all([SubSettings.loadOffSites(), uiReady]).then(([list]) => {
    off = SubSettings.isOff(list, site);
    if (off) return;
    checkRestore();
    // Subtitles the player loaded before this script started (a busy page can take
    // seconds to get here): offer them now instead of losing them.
    if (window === window.top || findVideos().length) {
      send({ type: 'recent-found' }).then((items) => { for (const item of items || []) showFound(item); });
    }
  });
})();

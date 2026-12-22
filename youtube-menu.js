// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// "Translate subtitles" in the ⋮ menu of a video anywhere on YouTube (Home,
// search, Watch later, notifications, the videos beside the one playing): its subtitles go to
// the translation queue without opening it.
// Only YouTube's own player can get them, so the video's page is loaded in a
// hidden frame that never plays (youtube-hook.js) and taken away again.
(function () {
  'use strict';
  if (window !== window.top || window.__subOverlayMenu) return;
  window.__subOverlayMenu = true;
  const { SubLib, SubSettings, SubI18n } = globalThis;
  const t = SubI18n.t;
  SubI18n.load(); // alone in a tab that was already open (background.js)
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const seen = (n) => !!n && n.getClientRects().length > 0;

  // ---------- the menu ----------

  const VIDEO_ROW = 'yt-lockup-view-model, ytd-playlist-video-renderer, ytd-playlist-panel-video-renderer, ytd-video-renderer, ytd-compact-video-renderer, ytd-grid-video-renderer, ytd-rich-grid-media, ytd-notification-renderer';
  // A playlist or a mix has such a row too, linking to its first video. In an
  // open playlist, and in the list beside the player, the rows are videos.
  const isVideo = (row, link) => location.pathname === '/playlist' || row.localName.startsWith('ytd-playlist-') || !new URL(link.href).searchParams.has('list');
  // YouTube has a newer and an older menu; each: the list, one item, its words.
  const MENUS = [
    ['ytd-popup-container yt-list-view-model', '.ytListItemViewModelLayoutWrapper', '.ytListItemViewModelTitle'],
    ['ytd-popup-container ytd-menu-popup-renderer #items', 'tp-yt-paper-item', 'yt-formatted-string'],
  ];
  const ICON = 'M5 4a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3V7a3 3 0 0 0-3-3H5Zm0 2h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1Zm1 5h4a1 1 0 1 1 0 2H6a1 1 0 1 1 0-2Zm7 0h5a1 1 0 1 1 0 2h-5a1 1 0 1 1 0-2Zm-7 3.5h7a1 1 0 1 1 0 2H6a1 1 0 1 1 0-2Zm10 0h2a1 1 0 1 1 0 2h-2a1 1 0 1 1 0-2Z';
  let ours = null; // our item, while a menu shows it
  let press = 0;

  document.addEventListener('click', async (e) => {
    if (!e.composedPath || e.composedPath().includes(ours)) return;
    const mine = ++press;
    // YouTube uses one menu for everything: ours must not stay in another one's.
    if (ours) { ours.remove(); ours = null; }
    if (!chrome.runtime || !chrome.runtime.id) return; // the extension was updated: the new copy of this file does it
    const button = e.target.closest && e.target.closest('button');
    const row = button && button.closest(VIDEO_ROW);
    const link = row && row.querySelector('a[href*="/watch?"]');
    const id = link && SubSettings.youTubeId(link.href);
    if (!id || !isVideo(row, link) || SubSettings.isOff(await SubSettings.loadOffSites(), SubSettings.siteOf(location.href))) return;
    for (let i = 0; i < 40 && mine === press; i++) {
      await wait(50);
      if (mine !== press) return;
      for (const [list, item, words] of MENUS) {
        const menu = [...document.querySelectorAll(list)].find(seen);
        const like = menu && [...menu.querySelectorAll(item)].find((n) => seen(n) && seen(n.querySelector(words)) && n.querySelector('svg'));
        if (like) return addItem(menu, like, like.querySelector(words), id);
      }
    }
  }, true);

  // Looks like the item it is measured from, whichever menu that is in.
  function addItem(menu, like, words, id) {
    const box = like.getBoundingClientRect(), icon = like.querySelector('svg').getBoundingClientRect(), text = words.getBoundingClientRect();
    const font = getComputedStyle(words);
    const rtl = text.left < icon.left;
    const before = rtl ? box.right - icon.right : icon.left - box.left;
    const gap = rtl ? icon.left - text.right : text.left - icon.right;
    ours = document.createElement('div');
    ours.setAttribute('role', 'menuitem');
    ours.tabIndex = 0;
    ours.title = 'Subtitle Overlay';
    ours.style.cssText = `display:flex;align-items:center;box-sizing:border-box;min-height:${box.height}px;gap:${Math.max(gap, 0)}px;`
      + `padding-inline:${Math.max(before, 0)}px;cursor:pointer;white-space:nowrap;color:${font.color};font:${font.font};letter-spacing:${font.letterSpacing}`;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = `width:${icon.width}px;height:${icon.height}px;flex:none;fill:${getComputedStyle(like.querySelector('svg')).fill}`;
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', ICON);
    path.setAttribute('fill-rule', 'evenodd');
    svg.append(path);
    const label = document.createElement('span');
    label.textContent = t('Translate subtitles');
    ours.append(svg, label);
    const lit = (on) => { ours && (ours.style.background = on ? 'color-mix(in srgb, currentColor 12%, transparent)' : ''); };
    for (const type of ['pointerenter', 'focus']) ours.addEventListener(type, () => lit(true));
    for (const type of ['pointerleave', 'blur']) ours.addEventListener(type, () => lit(false));
    const choose = (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
      add(id);
    };
    ours.addEventListener('click', choose);
    ours.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') choose(e); });
    menu.append(ours);
    makeRoom(menu);
  }

  // The menu was measured without our item: let it grow, and keep it on screen.
  function makeRoom(menu) {
    const drop = menu.closest('tp-yt-iron-dropdown');
    if (!drop) return;
    for (let n = menu; n && n !== drop; n = n.parentElement) {
      if (n.style.maxHeight) n.style.maxHeight = 'none';
      if (n.style.maxWidth) n.style.maxWidth = 'none';
    }
    const r = drop.getBoundingClientRect();
    if (r.bottom > innerHeight - 8) drop.style.top = Math.max(8, r.top - (r.bottom - innerHeight + 8)) + 'px';
    if (r.right > innerWidth - 8) drop.style.left = Math.max(8, r.left - (r.right - innerWidth + 8)) + 'px';
  }

  function closeMenu() {
    if (ours) { ours.remove(); ours = null; }
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true, cancelable: true }));
  }

  // ---------- the message in the corner ----------

  let toast = null, toastTimer = 0;
  function say(text, action, onClick) {
    if (!toast) {
      const host = document.createElement('div');
      host.id = 'subtitle-overlay-toast';
      host.style.cssText = 'all:initial;position:fixed;z-index:2300;left:24px;bottom:24px';
      const root = host.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = `div{display:flex;align-items:center;gap:20px;max-width:min(520px,calc(100vw - 48px));box-sizing:border-box;padding:14px 18px;border-radius:12px;
        background:#f1f1f1;color:#0f0f0f;font:400 14px/20px Roboto,Arial,sans-serif;box-shadow:0 4px 24px rgba(0,0,0,.3)}
        :host([light]) div{background:#0f0f0f;color:#f1f1f1}
        button{all:unset;flex:none;cursor:pointer;font-weight:500;color:#065fd4}:host([light]) button{color:#3ea6ff}
        button:hover{text-decoration:underline}button:focus-visible{outline:2px solid;outline-offset:3px;border-radius:4px}`;
      const box = document.createElement('div');
      box.setAttribute('role', 'status');
      root.append(style, box);
      toast = { host, box };
    }
    toast.host.toggleAttribute('light', !document.documentElement.hasAttribute('dark'));
    const words = document.createElement('span');
    words.textContent = text;
    toast.box.dir = SubI18n.rtl ? 'rtl' : 'ltr';
    toast.box.replaceChildren(words);
    if (action) {
      const b = document.createElement('button');
      b.textContent = action;
      b.addEventListener('click', () => { hush(); onClick(); });
      toast.box.append(b);
    }
    document.documentElement.append(toast.host);
    clearTimeout(toastTimer);
    return (ms) => { clearTimeout(toastTimer); toastTimer = setTimeout(hush, ms); };
  }
  function hush() { clearTimeout(toastTimer); if (toast) toast.host.remove(); }

  // ---------- one video after another ----------

  const waiting = new Set();
  let line = Promise.resolve();
  function add(id) {
    if (waiting.has(id)) return;
    waiting.add(id);
    say(t('Getting the subtitles…'));
    line = line.then(() => addNow(id)).catch(() => failed(id)).finally(() => waiting.delete(id));
  }
  const failed = (id) => say(t('Couldn’t get this video’s subtitles.'), t('Try again'), () => add(id))(12000);

  async function addNow(id) {
    say(t('Getting the subtitles…'));
    const page = 'https://www.youtube.com/watch?v=' + id;
    const { translateTo } = await SubSettings.loadTranslation();
    const got = await subtitlesOf(id, translateTo);
    if (got.none) {
      // The video opens, where the usual card offers to write them down from its
      // sound (content.js: also with automatic mode off, as it was asked for here).
      if (!SubSettings.audioOffered(translateTo)) return say(t('This video has no subtitles'))(6000);
      return say(t('This video has no subtitles'), t('Make them from the audio'), async () => {
        await chrome.storage.session.set({ ['audio-ask:' + page]: true }).catch(() => {});
        window.open(page, '_blank', 'noopener');
      })(12000);
    }
    if (got.have) return say(t('This video already has subtitles in {lang}.', { lang: SubSettings.languageName(translateTo) }))(6000);
    if (got.ad) {
      await SubSettings.setWhenOpened(id, true);
      return say(t('An ad comes before this video. The subtitles will be translated when you open it.'), t('Open the video'), () => window.open(page, '_blank', 'noopener'))(12000);
    }
    if (!got.lines) return failed(id);
    const res = await chrome.runtime.sendMessage({ type: 'add-to-queue', page, title: got.title, dur: got.dur, lines: got.lines, lang: translateTo,
      fileName: 'youtube-' + id + (got.lang ? '.' + got.lang : ''), show: true });
    if (!res || !res.ok) return failed(id);
    say(t('Added to the translation queue'), t('Open the queue'), () => chrome.runtime.sendMessage({ type: 'open-queue' }).catch(() => {}))(6000);
  }

  // ---------- getting them ----------

  // YouTube remembers whether captions were on for the next video you watch:
  // turning them on in the hidden frame must not change that.
  const CC_MEMORY = ['yt-player-caption-persistence', 'yt-player-caption-sticky-language'];

  async function subtitlesOf(id, to) {
    // A page in the background draws nothing, so the frame wouldn't finish: wait until you're back.
    while (document.hidden) await wait(500);
    const memory = CC_MEMORY.map((k) => localStorage.getItem(k));
    const keepMemory = () => CC_MEMORY.forEach((k, i) => { if (memory[i] === null) localStorage.removeItem(k); else localStorage.setItem(k, memory[i]); });
    const f = document.createElement('iframe');
    f.setAttribute('data-subtitle-overlay', '');
    f.setAttribute('aria-hidden', 'true');
    f.tabIndex = -1;
    f.style.cssText = 'position:fixed;left:0;top:0;width:1000px;height:600px;border:0;visibility:hidden;pointer-events:none;z-index:-1';
    f.src = '/watch?v=' + id;
    document.documentElement.append(f);
    try {
      let hiddenAt = false;
      let end = Date.now() + 15000;
      let doc = null, info = null, pick = null, adSince = 0, lines = null, bad = false;
      const onInfo = (e) => { try { info = JSON.parse(e.detail); } catch (err) { info = null; } };
      const onFile = (e) => {
        try {
          const { url, text } = JSON.parse(e.detail);
          const q = new URL(url).searchParams;
          if (!pick || q.get('v') !== id || q.get('lang') !== pick.lang || (q.get('kind') === 'asr') !== pick.asr || q.get('tlang')) return;
          const cues = SubLib.parseYouTube(text);
          // Asked too often, Google sends a "Sorry" page instead.
          if (cues && cues.length) lines = cues.map((c) => ({ start: c.start, end: c.end, text: c.text })); else bad = true;
        } catch (err) { /* another file */ }
      };
      while (Date.now() < end) {
        await wait(150);
        if (document.hidden) { hiddenAt = true; end += 150; continue; }
        const d = f.contentDocument;
        if (!d || !d.body || d.URL === 'about:blank') continue;
        if (d !== doc) {
          doc = d;
          doc.addEventListener('subtitle-overlay-yt-tracks', onInfo);
          doc.addEventListener('subtitle-overlay-yt', onFile);
        }
        info = null;
        doc.dispatchEvent(new CustomEvent('subtitle-overlay-yt-tracks-ask'));
        if (info && info.status && info.status !== 'OK') return {}; // private, age check, removed
        if (!info || info.v !== id) continue;
        if (info.live || !info.tracks.length) return { none: true };
        if (!pick) {
          // Already readable: spoken in your language, or someone translated it.
          if (info.tracks.some((x) => (!x.asr || x.lang === info.spoken) && SubLib.langMatch(x.lang, to))) return { have: true };
          // What is said, best written down by a person.
          const said = info.tracks.filter((x) => SubLib.langMatch(x.lang, info.spoken));
          pick = said.find((x) => !x.asr) || said[0] || info.tracks[0];
        }
        if (lines) return { lines, lang: pick.lang, title: info.title, dur: info.dur };
        if (bad) return {};
        // An ad comes first, and nothing plays here, so it stays: the video has to be opened.
        if (!info.ad) adSince = 0;
        else if (!adSince) adSince = Date.now();
        else if (Date.now() - adSince > 1500) return { ad: true };
        if (!info.ad) {
          doc.dispatchEvent(new CustomEvent('subtitle-overlay-yt-pick', { detail: JSON.stringify(pick) }));
          // The player may have loaded them before we picked, and won't load the same ones twice.
          doc.dispatchEvent(new CustomEvent('subtitle-overlay-yt-ask'));
        }
      }
      return hiddenAt ? subtitlesOf(id, to) : {};
    } finally {
      f.remove();
      keepMemory();
      setTimeout(keepMemory, 1000);
    }
  }
})();

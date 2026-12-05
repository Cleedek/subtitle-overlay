// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// The look of the extension's own pages (popup, translation queue, DevTools
// panel): dark, light, or the system's, and the accent colour (popup.css,
// data-accent; none = violet). Loaded in <head>, before the page
// shows. Kept in localStorage, not chrome.storage: it answers at once, so a
// light popup never opens dark for a moment first.
(function () {
  'use strict';
  const KEY = 'theme';
  const THEMES = ['light', 'dark', 'auto'];
  const ACCENT_KEY = 'accent';
  const ACCENTS = ['violet', 'blue', 'teal', 'pink', 'orange', 'yellow'];
  const systemLight = matchMedia('(prefers-color-scheme: light)');
  const read = () => {
    try { const v = localStorage.getItem(KEY); return THEMES.includes(v) ? v : 'dark'; } catch (e) { return 'dark'; }
  };
  let choice = read();
  const readAccent = () => {
    try { const v = localStorage.getItem(ACCENT_KEY); return ACCENTS.includes(v) ? v : 'violet'; } catch (e) { return 'violet'; }
  };
  let accent = readAccent();

  function apply() {
    const light = choice === 'light' || (choice === 'auto' && systemLight.matches);
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    if (accent === 'violet') delete document.documentElement.dataset.accent;
    else document.documentElement.dataset.accent = accent;
  }
  apply();
  systemLight.addEventListener('change', apply);
  // Changed in the popup: an open queue or DevTools panel follows.
  addEventListener('storage', (e) => {
    if (e.key === KEY) { choice = read(); apply(); }
    if (e.key === ACCENT_KEY) { accent = readAccent(); apply(); }
  });
  // All at once: without this, fields and buttons fade to the new colors after the rest.
  const switchNow = () => {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    apply();
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')));
  };

  globalThis.SubTheme = {
    get: () => choice,
    set(value) {
      choice = THEMES.includes(value) ? value : 'dark';
      try { localStorage.setItem(KEY, choice); } catch (e) { /* this page only */ }
      switchNow();
    },
    ACCENTS,
    getAccent: () => accent,
    // Also in chrome.storage, for the cards on the video (content.js), which cannot read this localStorage.
    setAccent(value) {
      accent = ACCENTS.includes(value) ? value : 'violet';
      try { localStorage.setItem(ACCENT_KEY, accent); } catch (e) { /* this page only */ }
      try { chrome.storage.local.set({ uiAccent: accent }); } catch (e) { /* no extension storage here */ }
      switchNow();
    },
  };
})();

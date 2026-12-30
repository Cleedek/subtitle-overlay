// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// "Language & appearance": a row in the footer list that opens its own screen, like
// "Support the creator". Same file in Subtitle Overlay, Edge Trim and Snap Translate.
// The row shows what is chosen ("Čeština · Dark"), leaving out "Same as browser".
//
// With a second row #langOpen (Subtitle Overlay) the screen is split in two: #prefsOpen
// shows the look (theme, accent color: .prefs-look), #langOpen the languages
// (.prefs-lang), each row with its own summary (#prefsNow, #langNow). A language row of
// its own, with the globe, is easier to find for someone lost in a language they do not read.
//
// On that screen the look is a segmented control and the languages are one list to
// scroll, with a search and the likely ones on top: flag, own name, the name in the
// current language under it, a check on the chosen one. The two hidden <select>s stay the source of truth: the
// popup fills them and listens to their "change", this file only draws them.
function setupPrefsView([langId, themeId, accentId]) {
  const $ = (id) => document.getElementById(id);
  const lang = $(langId);
  const theme = $(themeId);
  const accent = accentId ? $(accentId) : null;
  const split = !!$('langOpen');
  const selects = [lang, theme, accent].filter(Boolean);
  const i18n = window.SubI18n || window.TrimI18n || window.SnapI18n;
  const t = (en) => (i18n ? i18n.t(en) : en);
  const CHECK = '<svg class="lang-check" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  const chosen = (list) => list
    .filter((s) => s && s.selectedOptions[0] && (s === accent || (s.selectedIndex > 0 && !/^(auto|light dark)$/.test(s.value))))
    .map((s) => s.selectedOptions[0].text)
    .join(' · ');
  const summary = () => {
    if (!split) { $('prefsNow').textContent = chosen(selects); return; }
    $('prefsNow').textContent = chosen([theme, accent]);
    $('langNow').textContent = chosen([lang]);
  };

  // Picking an option = setting the select and telling the popup, as a dropdown would.
  const pick = (select, value) => {
    if (select.value === value) return;
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    render();
  };

  // "Polski" -> "Polish" when the popup is in English. Nothing when both are the same.
  const nameIn = (code) => {
    const own = i18n && i18n.langName && i18n.langName(code);
    if (own) return own;
    try {
      const ui = document.documentElement.lang || 'en';
      return new Intl.DisplayNames([ui], { type: 'language' }).of(code);
    } catch (e) { return ''; }
  };
  const browserLang = () => {
    try { return (chrome.i18n.getUILanguage() || '').split('-')[0]; } catch (e) { return ''; }
  };

  function renderTheme() {
    const seg = $('themeSeg');
    if (!seg || !theme) return;
    seg.replaceChildren(...[...theme.options].map((o) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(o.value === theme.value));
      b.textContent = o.text;
      b.addEventListener('click', () => pick(theme, o.value));
      return b;
    }));
    fitTheme();
  }

  // A long "Same as browser" (Greek) does not fit on one line: let all three wrap.
  // Measured again when the screen opens, since a hidden screen has no width.
  function fitTheme() {
    const seg = $('themeSeg');
    if (!seg) return;
    seg.classList.remove('wrap');
    if (seg.scrollWidth > seg.clientWidth + 1) seg.classList.add('wrap');
  }

  const plain = (text) => String(text || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const english = (code) => {
    try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code); } catch (e) { return ''; }
  };
  // Only Subtitle Overlay has its own table of flags. Elsewhere the language's most likely
  // country, except where that isn't the one Subtitle Overlay shows.
  const FLAG_OWN = { en: 'GB', pt: 'PT', ar: 'SA', ca: 'AD' };
  const flagOf = (code) => {
    if (window.SubSettings && SubSettings.flag) return SubSettings.flag(code);
    try {
      const country = FLAG_OWN[code] || new Intl.Locale(code).maximize().region || '';
      return country.replace(/[A-Z]/g, (c) => String.fromCodePoint(0x1f1a5 + c.charCodeAt(0)));
    } catch (e) { return ''; }
  };
  const GLOBE = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c4 4 4 8 0 12M8 2c-4 4-4 8 0 12"/></svg>';

  // The language you translate to (subtitles, or Snap Translate's), one of the suggested ones.
  let subsLang = '';
  try { chrome.storage.local.get(['translateTo', 'settings']).then((got) => { subsLang = got.translateTo || (got.settings && got.settings.target) || ''; if (subsLang) renderLang(); }, () => {}); } catch (e) { /* no storage here */ }

  // The search stays in place over the list while it scrolls.
  let find = null;
  function addFind() {
    const field = document.createElement('div');
    field.className = 'lang-find';
    field.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="7" cy="7" r="4.6"/><path d="m10.6 10.6 3.4 3.4"/></svg>';
    find = document.createElement('input');
    find.type = 'search';
    find.autocomplete = 'off';
    find.addEventListener('input', () => { renderLang(); window.scrollTo(0, 0); });
    find.addEventListener('keydown', (e) => {
      const first = $('langList').querySelector('.lang-row');
      if (e.key === 'Enter' && !e.isComposing && find.value.trim() && first) first.click();
      // Esc empties the search first, the next one closes the screen.
      if (e.key === 'Escape' && find.value) { e.preventDefault(); e.stopPropagation(); find.value = ''; renderLang(); }
    });
    field.append(find);
    $('langList').before(field);
  }

  function langRow(o) {
    const auto = o.value === 'auto';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lang-row';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(o.value === lang.value));
    const own = o.text;
    let sub = nameIn(auto ? (i18n && i18n.resolve ? i18n.resolve('auto') : browserLang()) : o.value);
    if (sub && sub.toLocaleLowerCase() === own.toLocaleLowerCase()) sub = '';
    const flag = document.createElement('span');
    flag.className = 'lang-flag';
    flag.setAttribute('aria-hidden', 'true');
    if (auto) flag.innerHTML = GLOBE; else flag.textContent = flagOf(o.value);
    const text = document.createElement('span');
    text.className = 'lang-text';
    const top = document.createElement('span');
    top.className = 'lang-own';
    top.textContent = own;
    if (!auto) top.lang = o.value;
    text.append(top);
    if (sub) {
      const under = document.createElement('span');
      under.className = 'lang-sub';
      under.textContent = sub;
      text.append(under);
    }
    b.append(flag, text);
    b.insertAdjacentHTML('beforeend', CHECK);
    b.addEventListener('click', () => {
      if (o.value === lang.value) return;
      // The popup reloads in the new language; come back to this screen, not the main one.
      try { sessionStorage.setItem('prefsOpen', '1'); } catch (e) { /* only a convenience */ }
      pick(lang, o.value);
    });
    return b;
  }

  // Suggested on top (the one in use, the browser's, the one you translate to,
  // English), then the rest A to Z by each language's own name (Latin first, then other
  // scripts), the same in all three extensions whatever order the popup used.
  // Design: mockups/interface-language-search.html, A.
  function renderLang() {
    const list = $('langList');
    if (!list || !lang) return;
    if (!find) addFind();
    find.placeholder = t('Search');
    find.setAttribute('aria-label', t('Search'));
    list.className = 'lang-lists';
    const abc = new Intl.Collator('en', { sensitivity: 'base' });
    const opts = [...lang.options].sort((a, b) => abc.compare(a.text, b.text));
    const group = (rows) => {
      const box = document.createElement('div');
      box.className = 'lang-list';
      box.append(...rows.map(langRow));
      return box;
    };
    const line = (cls, text) => {
      const p = document.createElement('p');
      p.className = cls;
      p.textContent = text;
      return p;
    };
    const q = plain(find.value.trim());
    if (q) {
      // Found by its own name, its name in the interface's language, in English, or by its code.
      const hits = opts.filter((o) => o.value !== 'auto' && [o.text, nameIn(o.value), english(o.value), o.value]
        .some((n) => plain(n).startsWith(q) || plain(n).split(/[\s(]+/).some((w) => w.startsWith(q))));
      list.replaceChildren(hits.length ? group(hits) : line('lang-none', t('No language found')));
      return;
    }
    const top = [...new Set([lang.value, 'auto', subsLang, 'en'])].map((c) => opts.find((o) => o.value === c)).filter(Boolean);
    list.replaceChildren(line('lang-sec', t('Suggested')), group(top), line('lang-sec', t('All languages')), group(opts.filter((o) => !top.includes(o))));
  }

  // Accent colors: a row of round swatches, the color of each in its option's data-swatch.
  function renderAccent() {
    const list = $('accentList');
    if (!list || !accent) return;
    list.replaceChildren(...[...accent.options].map((o) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'accent-opt';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(o.value === accent.value));
      const dot = document.createElement('span');
      dot.className = 'accent-dot';
      dot.style.background = o.dataset.swatch;
      const name = document.createElement('span');
      name.className = 'accent-name';
      name.textContent = o.text;
      b.append(dot, name);
      b.addEventListener('click', () => pick(accent, o.value));
      return b;
    }));
  }

  function render() {
    summary();
    renderTheme();
    renderAccent();
    renderLang();
  }

  // The options are added (and translated) by the popup after it loads.
  for (const s of selects) {
    s.addEventListener('change', render);
    new MutationObserver(render).observe(s, { childList: true, subtree: true, characterData: true });
  }
  render();

  let part = 'look';
  const show = (on, focus = true, which = part) => {
    part = which;
    if (split) {
      document.body.dataset.prefs = part;
      $('prefsTitle').textContent = $(part === 'lang' ? 'langOpen' : 'prefsOpen').querySelector('.foot-text').textContent;
    }
    document.body.classList.toggle('prefs', on);
    if (on && find) find.value = '';
    if (on) render(); // a value set from code (no "change") shows too
    window.scrollTo(0, 0);
    if (focus) (on ? (part === 'lang' && split && find) || $('prefsBack') : $(part === 'lang' && split ? 'langOpen' : 'prefsOpen')).focus();
  };
  $('prefsOpen').addEventListener('click', () => show(true, true, 'look'));
  if (split) $('langOpen').addEventListener('click', () => show(true, true, 'lang'));
  $('prefsBack').addEventListener('click', () => show(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('prefs')) { e.preventDefault(); show(false); }
  });

  try {
    if (sessionStorage.getItem('prefsOpen')) {
      sessionStorage.removeItem('prefsOpen');
      show(true, false, split ? 'lang' : 'look');
    }
  } catch (e) { /* only a convenience */ }
}

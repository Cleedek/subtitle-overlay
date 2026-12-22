// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// Interface language. The English text is the key: each file in lib/locales
// maps it to a translation, and anything without one stays in English.
// Only the language in use is loaded, because this runs in every page and frame.
// Shared by the popup, the content script and the background worker.
(function (root) {
  'use strict';

  // [code, name in its own language]; "auto" follows the browser.
  const LOCALES = [
    ['auto', ''], ['en', 'English'], ['id', 'Bahasa Indonesia'], ['ms', 'Bahasa Melayu'], ['az', 'Azərbaycanca'], ['bs', 'Bosanski'], ['ca', 'Català'], ['cs', 'Čeština'],
    ['da', 'Dansk'], ['de', 'Deutsch'], ['et', 'Eesti'], ['es', 'Español'], ['tl', 'Filipino'], ['fr', 'Français'],
    ['hr', 'Hrvatski'], ['it', 'Italiano'], ['lv', 'Latviešu'], ['lt', 'Lietuvių'], ['sw', 'Kiswahili'], ['hu', 'Magyar'], ['nl', 'Nederlands'], ['no', 'Norsk'], ['uz', 'Oʻzbekcha'],
    ['pl', 'Polski'], ['pt', 'Português'], ['ro', 'Română'], ['sk', 'Slovenčina'], ['sl', 'Slovenščina'], ['fi', 'Suomi'],
    ['sv', 'Svenska'], ['vi', 'Tiếng Việt'], ['tr', 'Türkçe'], ['el', 'Ελληνικά'], ['bg', 'Български'], ['kk', 'Қазақша'], ['mn', 'Монгол'], ['ru', 'Русский'], ['sr', 'Српски'], ['uk', 'Українська'],
    ['he', 'עברית'], ['ur', 'اردو'], ['ar', 'العربية'], ['fa', 'فارسی'], ['ne', 'नेपाली'], ['hi', 'हिन्दी'], ['mr', 'मराठी'], ['bn', 'বাংলা'], ['gu', 'ગુજરાતી'], ['ta', 'தமிழ்'], ['te', 'తెలుగు'], ['kn', 'ಕನ್ನಡ'], ['ml', 'മലയാളം'], ['am', 'አማርኛ'], ['th', 'ไทย'], ['my', 'မြန်မာ'], ['km', 'ខ្មែរ'], ['ja', '日本語'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文'], ['ko', '한국어'],
  ];
  // English needs only its singular and plural forms; everything else is its own key.
  const dicts = {
    en: {
      '{n} videos on this page': { one: '{n} video on this page', other: '{n} videos on this page' },
      '{n} videos on this page, playing': { one: '{n} video on this page, playing', other: '{n} videos on this page, playing' },
      '{n} lines': { one: '{n} line', other: '{n} lines' },
      '{n} pieces': { one: '{n} piece', other: '{n} pieces' },
      'Loaded {n} lines': { one: 'Loaded {n} line', other: 'Loaded {n} lines' },
      'Translating {n} lines to {lang}…': { one: 'Translating {n} line to {lang}…', other: 'Translating {n} lines to {lang}…' },
      'Saved to Downloads ({n} lines)': { one: 'Saved to Downloads ({n} line)', other: 'Saved to Downloads ({n} lines)' },
      'Showing {n} lines.': { one: 'Showing {n} line.', other: 'Showing {n} lines.' },
      'Showing {n} lines in {lang}.': { one: 'Showing {n} line in {lang}.', other: 'Showing {n} lines in {lang}.' },
      '{n} videos translated': { one: '{n} video translated', other: '{n} videos translated' },
      'That’s {count} translated lines. Nice!': { one: 'That’s {count} translated line. Nice!', other: 'That’s {count} translated lines. Nice!' },
      'Transcribing in the background: {time} · {n} lines': { one: 'Transcribing in the background: {time} · {n} line', other: 'Transcribing in the background: {time} · {n} lines' },
      'Done listening: {n} lines went to the translation queue.': { one: 'Done listening: {n} line went to the translation queue.', other: 'Done listening: {n} lines went to the translation queue.' },
      '{n} videos transcribed from the audio': { one: '{n} video transcribed from the audio', other: '{n} videos transcribed from the audio' },
      'That’s {time} of audio and {count} lines. Nice!': { one: 'That’s {time} of audio and {count} line. Nice!', other: 'That’s {time} of audio and {count} lines. Nice!' },
      'AI removed {n} lines as not said': { one: 'AI removed {n} line as not said', other: 'AI removed {n} lines as not said' },
      'Put back (done)': 'Put back', // the queue's ✓ label next to Undo; its own key so languages can say it's done
    },
  };
  const RTL = new Set(['ar', 'fa', 'he', 'ur']);
  // Chrome knows these only in part: dates come out as "1970 M01 1". The nearest one it writes well.
  const DATES = { uz: 'en', kk: 'en', az: 'en', bs: 'sr-Latn' };
  let lang = 'en';
  let wanted = 0; // the newest language request wins if two overlap

  // A browser language like "de-AT" or "zh-TW" -> one we have.
  function match(code) {
    const c = String(code || '').toLowerCase();
    if (c.startsWith('zh')) return /tw|hk|mo|hant/.test(c) ? 'zh-TW' : 'zh-CN';
    const base = c.split('-')[0];
    const alias = { nb: 'no', nn: 'no', fil: 'tl', prs: 'fa', iw: 'he' }[base] || base;
    return LOCALES.some((l) => l[0] === alias && alias !== 'auto') ? alias : 'en';
  }

  function resolve(choice) {
    return choice && choice !== 'auto' && LOCALES.some((l) => l[0] === choice)
      ? choice
      : match(notInChrome() || (root.chrome && chrome.i18n ? chrome.i18n.getUILanguage() : root.navigator && navigator.language));
  }

  // Chrome on a computer has no interface in these languages, so they can't come from the browser's own language.
  // Someone who put it first among the languages for websites gets it instead.
  function notInChrome() {
    const first = root.navigator && root.navigator.languages && root.navigator.languages[0];
    const m = /^(mn|ne|my|km|uz|kk|az|bs)(-|$)/i.exec(String(first || ''));
    return m ? m[1].toLowerCase() : '';
  }

  // Reads one language's file. Extension pages and the worker can do it directly.
  async function read(code) {
    if (code === 'en' || !LOCALES.some((l) => l[0] === code)) return null;
    const res = await fetch(chrome.runtime.getURL('lib/locales/' + code + '.json'));
    return res.json();
  }

  // Web pages can't read extension files, so the content script asks the worker.
  const inPage = () => !root.location || root.location.protocol !== 'chrome-extension:';

  // Switches language once its text is here. If it can't be loaded, English shows.
  async function setLang(choice) {
    const code = resolve(choice);
    const mine = ++wanted;
    if (code !== 'en' && !dicts[code]) {
      try {
        const dict = inPage() ? await chrome.runtime.sendMessage({ type: 'ui-strings', lang: code }) : await read(code);
        if (dict) dicts[code] = dict;
      } catch (e) { /* stays in English */ }
    }
    if (mine === wanted) lang = code;
    return lang;
  }

  async function load() {
    let uiLang;
    try { ({ uiLang } = await chrome.storage.local.get('uiLang')); } catch (e) { /* no storage here */ }
    return setLang(uiLang);
  }
  // Other parts of the extension follow a change made in the popup.
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.uiLang) setLang(changes.uiLang.newValue);
    });
  } catch (e) { /* no storage here */ }

  // vars fill {name} placeholders. A translation can be an object of plural
  // forms ({ one, few, many, other }), picked by vars.n.
  function t(en, vars) {
    let s = (dicts[lang] && dicts[lang][en]) || (dicts.en && dicts.en[en]) || en;
    if (typeof s === 'object') {
      const n = vars ? Number(vars.n) : 0;
      let form = 'other';
      try { form = new Intl.PluralRules(lang).select(n); } catch (e) { /* keep "other" */ }
      s = s[form] || s.other;
    }
    if (!vars) return s;
    // In right-to-left text a Latin name or number keeps its own direction (isolates).
    const [open, close] = RTL.has(lang) ? ['\u2068', '\u2069'] : ['', ''];
    return s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? open + vars[k] + close : m));
  }

  // A language's name where Chrome has none ("lang:cs" in the language's own file), else ''.
  const langName = (code) => (dicts[lang] && dicts[lang]['lang:' + code]) || '';

  // Translates a static page in place: every text node, plus the title,
  // placeholder and aria-label attributes.
  function translatePage(rootEl) {
    if (lang === 'en') return;
    const walker = rootEl.ownerDocument.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const key = n.nodeValue.trim().replace(/\s+/g, ' ');
      if (!key) continue;
      const tr = t(key);
      if (tr !== key) n.nodeValue = n.nodeValue.match(/^\s*/)[0] + tr + n.nodeValue.match(/\s*$/)[0];
    }
    for (const el of rootEl.querySelectorAll('[title], [placeholder], [aria-label]')) {
      for (const a of ['title', 'placeholder', 'aria-label']) {
        const v = el.getAttribute(a);
        if (v) el.setAttribute(a, t(v));
      }
    }
    rootEl.ownerDocument.documentElement.lang = lang;
    if (RTL.has(lang)) rootEl.ownerDocument.documentElement.dir = 'rtl';
  }

  root.SubI18n = { LOCALES, resolve, read, load, setLang, t, langName, translatePage, get dates() { return DATES[lang] || lang; }, get lang() { return lang; }, get rtl() { return RTL.has(lang); } };
})(globalThis);

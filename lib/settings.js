// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// Style and sync settings: defaults, presets and storage helpers.
// Shared by the popup and the content script.
(function (root) {
  'use strict';

  const DEFAULTS = {
    place: 'bottom',         // bottom | middle | top of the video
    bottom: 56,              // px from that edge (bottom or top; unused in the middle)
    size: 48,                // px, for a 1080 px tall player when scaling is on
    scale: true,             // scale size/spacing with the player height
    font: 'g:Vend Sans',     // sans | serif | mono | g:<Google font name>
    weight: 600,             // 400 | 600 | 700
    color: '#ffffff',
    outline: true,
    outlineWidth: 1.5,
    outlineColor: '#000000',
    outlineOpacity: 50,      // %
    shadow: false,
    shadowBlur: 1,
    shadowSpread: 1,         // px the letters grow before the blur, like Figma's spread
    shadowX: 1,              // px, negative = left
    shadowY: 2,              // px, negative = up
    shadowColor: '#000000',
    shadowOpacity: 50,       // %
    box: false,
    boxColor: '#000000',
    boxOpacity: 50,          // %
    boxPaddingX: 2,          // px left and right of the text
    boxPaddingY: 1,          // px above and below
    boxBlur: 0,              // px, blurs the video behind the box
    maxWidth: 80,            // % of the video width
    offset: 0,               // ms; positive = subtitles appear later
    offsetKeep: false,       // the next video keeps the offset too, else it starts from 0
    onPause: 'keep',         // keep | hide
    hideSounds: true,        // drop [Music], (LAUGHS), ♪ and ">>" from the lines
    forDeaf: false,          // deaf or hard of hearing: the site's captions for the deaf (SDH) first, sound labels kept
    holdLines: false,        // a short line stays on screen until it can be read (never over the next one)
    clickCopy: true,         // click a line on the video to copy its text
    statusNotices: true,     // the short messages while subtitles load and translate ("Translating…", "Translated to…")
    dual: false,             // with a translation on, also show the original at the other edge
    dualLayout: 'apart',     // apart: at the other edge (watching together) | stacked: right by the main ones (learning)
    dualDistance: 40,        // px from that edge, for the original (apart)
    dualAbove: true,         // stacked: the second subtitles above the main ones, else below
    dualScale: 80,           // stacked: text size of the second ones, % of the main size
    dualGap: 6,              // stacked: px between the two
    dualFont: '',            // the second ones' font, as font; '' = the same as the main ones
    dualColor: '',           // the second ones' text colour; '' = the same as the main ones
    dualOpacity: 100,        // %, the whole second layer (text, outline, shadow, box) at once
    dualWeight: '',          // '' = the same as the main ones, else '400' | '600' | '700'
    dualOutline: '',         // '' = the same as the main ones, 'on' or 'off' (on uses the main outline's settings)
    dualShadow: '',          // the same for the drop shadow
    dualBox: '',             // and for the background box
  };

  // Presets only touch the look, never position, size or sync.
  const PRESETS = {
    clean: { color: '#ffffff', weight: 600, outline: true, outlineWidth: 2, outlineColor: '#000000', outlineOpacity: 100, shadow: true, shadowBlur: 4, shadowSpread: 0, shadowX: 2, shadowY: 2, shadowColor: '#000000', shadowOpacity: 80, box: false },
    boxed: { color: '#ffffff', weight: 600, outline: false, shadow: false, box: true, boxColor: '#000000', boxOpacity: 60, boxPaddingX: 8, boxPaddingY: 4 },
    contrast: { color: '#ffe600', weight: 700, outline: true, outlineWidth: 4, outlineColor: '#000000', outlineOpacity: 100, shadow: true, shadowBlur: 2, shadowSpread: 0, shadowX: 2, shadowY: 2, shadowColor: '#000000', shadowOpacity: 100, box: false },
  };

  const LIMITS = {
    bottom: [0, 300], size: [14, 96], outlineWidth: [0, 6], outlineOpacity: [0, 100], shadowBlur: [0, 40],
    shadowSpread: [0, 10], shadowX: [-10, 10], shadowY: [-10, 10], shadowOpacity: [0, 100], boxOpacity: [0, 100],
    boxPaddingX: [0, 24], boxPaddingY: [0, 24], boxBlur: [0, 20], dualDistance: [0, 300], dualScale: [50, 150], dualGap: [0, 60], dualOpacity: [20, 100], maxWidth: [40, 100], offset: [-60000, 60000],
  };

  function clamp(key, value) {
    const l = LIMITS[key];
    if (!l) return value;
    const n = Number(value);
    if (!Number.isFinite(n)) return DEFAULTS[key];
    const v = Math.min(l[1], Math.max(l[0], n));
    // Thin outlines get half steps (0.5, 1, 1.5); from 2 px on, whole pixels.
    if (key === 'outlineWidth' && v < 2) return Math.round(v * 2) / 2;
    return Math.round(v);
  }

  // One box padding, as saved before sides and top/bottom were apart: the
  // sides got it whole, top and bottom half of it.
  function splitPadding(p) {
    return { boxPaddingX: p, boxPaddingY: Math.round(p / 2) };
  }

  // Saved settings over the defaults. Shadows saved before spread and X/Y
  // existed had one offset for both directions.
  function withDefaults(saved) {
    const s = Object.assign({}, DEFAULTS, saved || {});
    if (saved && saved.shadowOffset != null && saved.shadowX == null) s.shadowX = s.shadowY = saved.shadowOffset;
    if (saved && saved.boxPadding != null && saved.boxPaddingX == null) Object.assign(s, splitPadding(saved.boxPadding));
    delete s.shadowOffset;
    delete s.boxPadding;
    return s;
  }

  async function load() {
    const { settings } = await chrome.storage.local.get('settings');
    return withDefaults(settings);
  }

  // Merges a partial change into the saved settings and returns the result.
  // One save at a time: two at once would both read the old settings, and the
  // second would write the first one's change back out.
  let saving = Promise.resolve();
  function save(patch) {
    const run = saving.then(async () => {
      const current = await load();
      const next = Object.assign(current, patch);
      for (const k of Object.keys(LIMITS)) next[k] = clamp(k, next[k]);
      await chrome.storage.local.set({ settings: next });
      return next;
    });
    saving = run.catch(() => {});
    return run;
  }

  // Your own presets keep the whole look (font, size, position too), never the sync
  // offset, whether second subtitles are on and how they sit, or the Behaviour tab.
  const NOT_LOOK = ['offset', 'offsetKeep', 'dual', 'dualLayout', 'onPause', 'hideSounds', 'forDeaf', 'holdLines', 'clickCopy', 'statusNotices'];
  const PRESET_KEYS = Object.keys(DEFAULTS).filter((k) => !NOT_LOOK.includes(k));

  // Back to the default look (the Style tab's reset); everything else stays.
  async function reset() {
    const settings = await load();
    for (const k of PRESET_KEYS) settings[k] = DEFAULTS[k];
    await chrome.storage.local.set({ settings });
    return settings;
  }

  async function loadPresets() {
    const { presets } = await chrome.storage.local.get('presets');
    if (!Array.isArray(presets)) return [];
    // Presets saved before also carried the Behaviour settings; only the look applies.
    return presets.map((p) => {
      const values = {};
      for (const k of PRESET_KEYS) if (p.values && k in p.values) values[k] = p.values[k];
      // Saved before spread and X/Y: the same shadow, now spelled out.
      if (p.values && p.values.shadowOffset != null && !('shadowX' in p.values)) {
        Object.assign(values, { shadowX: p.values.shadowOffset, shadowY: p.values.shadowOffset, shadowSpread: 0 });
      }
      if (p.values && p.values.boxPadding != null && !('boxPaddingX' in p.values)) Object.assign(values, splitPadding(p.values.boxPadding));
      return { name: p.name, values };
    });
  }

  // Same name = replace that preset where it stands (so Update keeps its place).
  async function savePreset(name, settings) {
    const values = {};
    for (const k of PRESET_KEYS) values[k] = settings[k];
    const list = await loadPresets();
    const i = list.findIndex((p) => p.name === name);
    if (i >= 0) list[i] = { name, values };
    else list.push({ name, values });
    await chrome.storage.local.set({ presets: list });
    return list;
  }

  async function deletePreset(name) {
    const list = (await loadPresets()).filter((p) => p.name !== name);
    await chrome.storage.local.set({ presets: list });
    return list;
  }

  // ---------- colours ----------

  // The colour popover's fixed swatches, light to dark: each reads well on
  // video as text, and the dark ones as an outline, shadow or box.
  const COLORS = [
    ['#ffffff', 'White'], ['#fff3d6', 'Cream'], ['#ffe600', 'Yellow'], ['#8ff0ff', 'Light cyan'],
    ['#a6f28c', 'Light green'], ['#9a9a9a', 'Gray'], ['#3a3a3a', 'Dark gray'], ['#000000', 'Black'],
  ];
  const RECENT_COLORS = 8;

  // Colours picked with the custom picker or typed as a code, newest first.
  // One list for every colour setting.
  async function loadRecentColors() {
    const { recentColors } = await chrome.storage.local.get('recentColors');
    return Array.isArray(recentColors) ? recentColors : [];
  }

  async function addRecentColor(hex) {
    const c = String(hex).toLowerCase();
    if (COLORS.some(([v]) => v === c)) return loadRecentColors();
    const list = [c, ...(await loadRecentColors()).filter((x) => x !== c)].slice(0, RECENT_COLORS);
    await chrome.storage.local.set({ recentColors: list });
    return list;
  }

  // ---------- translation ----------

  // Google Translate codes, in the order the language picker shows them.
  // need = the alphabet a font must have for the language (a letter code in
  // lib/google-fonts.json: e latin-ext, v vietnamese, c cyrillic, x cyrillic with
  // the extra letters Mongolian needs (ө ү), g greek,
  // h hebrew, a arabic, t thai, d devanagari, b bengali, u gujarati, l tamil, q telugu,
  // n kannada, m malayalam, y ethiopic (Amharic), r myanmar (Burmese), w khmer, j japanese, k korean,
  // S/T chinese simplified/traditional; '' = plain latin, every font has it).
  // sample = letters that show whether a font really has them.
  const LANGUAGES = [
    ['vi', 'Vietnamese', 'v', 'ư ế ộ'], ['cs', 'Czech', 'e', 'č ř ž'], ['en', 'English', '', 'Aa'],
    ['sk', 'Slovak', 'e', 'ľ ť ô'], ['de', 'German', '', 'ä ö ß'], ['fr', 'French', '', 'é ç œ'],
    ['es', 'Spanish', '', 'ñ á ¿'], ['it', 'Italian', '', 'à è ò'], ['pt', 'Portuguese', '', 'ã ç õ'],
    ['pl', 'Polish', 'e', 'ą ł ż'], ['hu', 'Hungarian', 'e', 'ő ű á'], ['uk', 'Ukrainian', 'c', 'ї є ґ'],
    ['ru', 'Russian', 'c', 'ж щ ы'], ['bg', 'Bulgarian', 'c', 'ъ щ ю'], ['sr', 'Serbian', 'c', 'ђ љ ћ'], ['mn', 'Mongolian', 'x', 'ө ү ж'],
    ['sl', 'Slovenian', 'e', 'č š ž'], ['lt', 'Lithuanian', 'e', 'ą ė ų'], ['lv', 'Latvian', 'e', 'ā ē ņ'], ['et', 'Estonian', 'e', 'õ ä ü'], ['ca', 'Catalan', '', 'à ç l·l'], ['nl', 'Dutch', '', 'é ë ü'], ['sv', 'Swedish', '', 'å ä ö'],
    ['da', 'Danish', '', 'æ ø å'], ['no', 'Norwegian', '', 'æ ø å'], ['fi', 'Finnish', '', 'ä ö å'],
    ['el', 'Greek', 'g', 'α β γ'], ['tr', 'Turkish', 'e', 'ğ ş ı'], ['ro', 'Romanian', 'e', 'ș ț ă'],
    ['hr', 'Croatian', 'e', 'č ć đ'], ['zh-CN', 'Chinese (Simplified)', 'S', '中文'], ['zh-TW', 'Chinese (Traditional)', 'T', '中文'],
    ['ja', 'Japanese', 'j', 'あ ア 字'], ['ko', 'Korean', 'k', '한 국'], ['th', 'Thai', 't', 'ภ า ษ'],
    ['id', 'Indonesian', '', 'Aa'], ['ms', 'Malay', '', 'Aa'], ['tl', 'Filipino', '', 'Ñ ñ'],
    ['hi', 'Hindi', 'd', 'हि दी'], ['bn', 'Bengali', 'b', 'বা ং লা'], ['ar', 'Arabic', 'a', 'ع ر ب'],
    ['fa', 'Persian', 'a', 'ف ا ر'], ['he', 'Hebrew', 'h', 'ע ב ר'],
    ['mr', 'Marathi', 'd', 'म रा ठी'], ['gu', 'Gujarati', 'u', 'ગુ જ રા'], ['ta', 'Tamil', 'l', 'த மி ழ்'],
    ['te', 'Telugu', 'q', 'తె లు గు'], ['kn', 'Kannada', 'n', 'ಕ ನ್ನ ಡ'], ['ml', 'Malayalam', 'm', 'മ ല യാ'],
    ['sw', 'Swahili', '', 'Aa'], ['am', 'Amharic', 'y', 'አ ማ ር'],
    ['ur', 'Urdu', 'a', 'ٹ ڈ ے'], ['ne', 'Nepali', 'd', 'ने पा ली'], ['my', 'Burmese', 'r', 'မြ န် မာ'], ['km', 'Khmer', 'w', 'ខ្មែ រ'],
    ['uz', 'Uzbek', '', 'Oʻ gʻ'], ['kk', 'Kazakh', 'x', 'қ ә ұ'], ['az', 'Azerbaijani', 'e', 'ə ş ğ'], ['bs', 'Bosnian', 'e', 'č ć đ'],
  ];
  const language = (code) => LANGUAGES.find((l) => l[0] === code) || [code, code, '', ''];
  // The Style tab's preview line in each language: a short pangram or phrase with that
  // language's own letters, so a font that lacks them shows at once.
  const PREVIEW = {
    vi: 'Tiếng Việt rất <i>đẹp</i>', cs: 'Příliš žluťoučký kůň <i>úpěl</i>', en: 'The quick brown fox <i>jumps</i>',
    sk: 'Kŕdeľ šťastných ďatľov <i>učí</i>', de: 'Zwölf Boxkämpfer jagen <i>Viktor</i>', fr: 'Voix ambiguë d’un cœur qui <i>préfère</i>',
    es: 'La cigüeña tocaba el <i>saxofón</i>', it: 'È già l’ora del <i>caffè</i>', pt: 'À noite, vovô Kowalsky <i>vê</i>',
    pl: 'Zażółć gęślą <i>jaźń</i>', hu: 'Árvíztűrő <i>tükörfúrógép</i>', uk: 'Щастям б’єш жук їх <i>глицю</i>', ru: 'Съешь ещё этих мягких <i>булок</i>', bg: 'Гледай филма на <i>своя език</i>',
    sr: 'Гледај филм на <i>свом језику</i>', mn: 'Киногоо <i>өөрийн хэлээр</i> үзээрэй', sl: 'Glej film v <i>svojem jeziku</i>', lt: 'Žiūrėk filmą <i>savo kalba</i>',
    lv: 'Skaties filmu <i>savā valodā</i>', et: 'Vaata filmi <i>oma keeles</i>', ca: 'Mira la pel·lícula en <i>la teva llengua</i>',
    nl: 'Een café vol <i>ideeën</i>', sv: 'Älgen går över <i>ån</i>', da: 'Blåbærgrød med <i>fløde</i>',
    no: 'Blåbærsyltetøy på <i>brødskiva</i>', fi: 'Hyvää yötä ja <i>kauniita unia</i>', el: 'Ξεσκεπάζω την <i>ψυχοφθόρα</i>',
    tr: 'Pijamalı hasta yağız <i>şoföre</i>', ro: 'Șapte țânțari în <i>grădină</i>', hr: 'Đače, uštedu plaćaj <i>žaljenjem</i>',
    'zh-CN': '简体中文<i>字幕</i>', 'zh-TW': '繁體中文<i>字幕</i>', ja: '日本語の<i>字幕</i>',
    ko: '한국어 <i>자막</i>', th: 'เป็นมนุษย์สุดประเสริฐ<i>เลิศคุณค่า</i>', id: 'Selamat <i>menonton</i>',
    ms: 'Selamat <i>menonton</i>', tl: 'Maligayang <i>panonood</i>', hi: 'हिंदी में <i>उपशीर्षक</i>', ar: 'شاهد الفيلم <i>بلغتك</i>',
    bn: 'নিজের ভাষায় <i>সাবটাইটেল</i>', fa: 'فیلم را به <i>زبان خودتان</i> ببینید',
    he: 'צפו בסרט <i>בשפה שלכם</i>',
    mr: 'चित्रपट पाहा <i>आपल्या भाषेत</i>', gu: 'ફિલ્મ જુઓ <i>તમારી ભાષામાં</i>', ta: 'படத்தை <i>உங்கள் மொழியில்</i> பாருங்கள்',
    te: 'సినిమాను <i>మీ భాషలో</i> చూడండి', kn: 'ಚಲನಚಿತ್ರವನ್ನು <i>ನಿಮ್ಮ ಭಾಷೆಯಲ್ಲಿ</i> ನೋಡಿ', ml: 'സിനിമ <i>നിങ്ങളുടെ ഭാഷയിൽ</i> കാണൂ',
    sw: 'Tazama filamu <i>kwa lugha yako</i>', am: 'ፊልሙን <i>በራስዎ ቋንቋ</i> ይመልከቱ',
    ur: 'فلم <i>اپنی زبان میں</i> دیکھیں', ne: 'चलचित्र <i>आफ्नै भाषामा</i> हेर्नुहोस्', my: 'ရုပ်ရှင်ကို <i>ကိုယ့်ဘာသာစကားနဲ့</i> ကြည့်ပါ',
    km: 'មើលភាពយន្ត <i>ជាភាសារបស់អ្នក</i>', uz: 'Filmni <i>oʻz tilingizda</i> koʻring', kk: 'Фильмді <i>өз тіліңізде</i> көріңіз',
    az: 'Filmə <i>öz dilində</i> bax', bs: 'Gledaj film na <i>svom jeziku</i>',
  };
  const previewText = (code) => PREVIEW[code] || PREVIEW.en;
  // Google Fonts alphabet ("subset") names for the letter codes above.
  const SUBSETS = { e: 'latin-ext', v: 'vietnamese', c: 'cyrillic', x: 'cyrillic,cyrillic-ext', g: 'greek', h: 'hebrew', a: 'arabic', t: 'thai',
    d: 'devanagari', b: 'bengali', u: 'gujarati', l: 'tamil', q: 'telugu', n: 'kannada', m: 'malayalam', y: 'ethiopic', r: 'myanmar', w: 'khmer', j: 'japanese', k: 'korean', S: 'chinese-simplified', T: 'chinese-traditional' };
  // In the interface language when the browser knows it ("vietnamština" in Czech), else English.
  const languageName = (code) => {
    const ui = root.SubI18n ? root.SubI18n.lang : 'en';
    const own = root.SubI18n && root.SubI18n.langName(code);
    if (own) return own;
    try {
      // Chinese by script (simplified/traditional), not by country.
      // Google's "tl" is named Filipino, the national language, not Tagalog.
      const name = new Intl.DisplayNames([ui], { type: 'language' }).of({ 'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant', tl: 'fil' }[code] || code);
      if (name && name !== code) return name;
    } catch (e) { /* older browser */ }
    return (LANGUAGES.find((l) => l[0] === code) || [code, code])[1];
  };

  // A flag for a language code, to tell languages apart at a glance. A flag is a
  // country, not a language, so this picks the country most people link with it
  // (English = UK, Portuguese = Portugal). A region in the code wins: pt-BR = Brazil.
  // Also takes the 3-letter and odd codes subtitle file names use (cze, eng, ger).
  const FLAG_COUNTRY = {
    vi: 'VN', cs: 'CZ', en: 'GB', sk: 'SK', de: 'DE', fr: 'FR', es: 'ES', it: 'IT', pt: 'PT', pl: 'PL',
    hu: 'HU', uk: 'UA', ru: 'RU', bg: 'BG', sr: 'RS', mn: 'MN', sl: 'SI', lt: 'LT', lv: 'LV', et: 'EE', ca: 'AD', nl: 'NL', sv: 'SE', da: 'DK', no: 'NO', nb: 'NO', fi: 'FI', el: 'GR',
    tr: 'TR', ro: 'RO', hr: 'HR', zh: 'CN', 'zh-tw': 'TW', 'zh-hant': 'TW', ja: 'JP', ko: 'KR', th: 'TH',
    id: 'ID', ms: 'MY', tl: 'PH', fil: 'PH', hi: 'IN', bn: 'BD', ar: 'SA', fa: 'IR', he: 'IL', iw: 'IL',
    mr: 'IN', gu: 'IN', ta: 'IN', te: 'IN', kn: 'IN', ml: 'IN', sw: 'TZ', am: 'ET',
    ur: 'PK', ne: 'NP', my: 'MM', km: 'KH', uz: 'UZ', kk: 'KZ', az: 'AZ', bs: 'BA',
    urd: 'PK', nep: 'NP', npi: 'NP', mya: 'MM', bur: 'MM', khm: 'KH', uzb: 'UZ', uzn: 'UZ', kaz: 'KZ', aze: 'AZ', azj: 'AZ', bos: 'BA',
    mar: 'IN', guj: 'IN', tam: 'IN', tel: 'IN', kan: 'IN', mal: 'IN', swa: 'TZ', swh: 'TZ', amh: 'ET',
    cz: 'CZ', cze: 'CZ', ces: 'CZ', slk: 'SK', slo: 'SK', eng: 'GB', vie: 'VN', deu: 'DE', ger: 'DE',
    ben: 'BD', per: 'IR', fas: 'IR', fra: 'FR', fre: 'FR', spa: 'ES', pol: 'PL', hun: 'HU', ita: 'IT', rus: 'RU', ukr: 'UA', bul: 'BG',
    srp: 'RS', mon: 'MN', slv: 'SI', lit: 'LT', lav: 'LV', est: 'EE', cat: 'AD', heb: 'IL',
  };
  function flag(code) {
    const c = String(code || '').toLowerCase();
    const region = /^[a-z]{2,3}[-_]([a-z]{2})$/.exec(c);
    const cc = FLAG_COUNTRY[c] || (region && region[1] !== 'cn' ? region[1].toUpperCase() : FLAG_COUNTRY[c.split(/[-_]/)[0]]);
    return cc ? String.fromCodePoint(...[...cc].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65)) : '';
  }

  // Translation choices live outside the style settings, so presets and
  // "Reset to defaults" never change them. Each is its own storage key.
  // secondLang: language of the second subtitles ('orig' = the untranslated file).
  // translator: 'google' only, or Google first and then a better AI pass:
  // 'gemini' (your own Google AI Studio key), 'claude' (your own Anthropic key),
  // 'openai' (your own OpenAI key) or 'local' (Ollama / LM Studio on this computer).
  // In the popup 'google' is the "Improve with AI" switch turned off; aiPick remembers
  // the AI that comes back when it is turned on again.
  // aiNotices: the short messages over the video when the AI pass starts and finishes.
  // aiSaveFile: a finished AI pass (and every file in the background queue) saves its .srt to Downloads.
  // fixLines: the Fix button after each translated line while the video is paused (content.js decorateFixes).
  // keepFor: how long it stays in the extension's "Saved subtitles" (batch.html):
  // 'off', days ('1', '7', '30', '90') or 'forever'.
  // shareFind: look for improved subtitles other people shared (on by default:
  // a lookup sends only the start of the subtitles' fingerprint). shareAuto: use
  // a shared copy at once instead of offering it. shareMine: send your own
  // finished improvements (off until you say yes in the card over the video).
  // ytCaptions: in automatic mode, subtitles are turned on for you: YouTube's captions (content.js
  // autoCaptions) and those other sites' streams list (checkListed). Named from when it was YouTube only.
  // audioImprove: for subtitles made from a video's sound, what the AI model
  // improves: 'both' (the transcript in its own language, then the translation),
  // 'translation' (Google's transcript is translated by the model) or
  // 'transcript' (the model fixes the transcript, Google translates it) or
  // 'none' (Google only). audioSecond: such subtitles show what was said, in
  // the video's language, as a second line under the translation.
  // audioNotify: a system notification when such subtitles are ready.
  // audioModel: which Whisper writes the speech down (AUDIO_MODELS below).
  const TRANSLATION = { translateTo: 'vi', autoTranslate: false, ytCaptions: true, secondLang: 'orig',
    translator: 'google', aiPick: 'local', geminiKey: '', geminiModel: '', claudeKey: '', claudeModel: '', openaiKey: '', openaiModel: '', localUrl: 'http://localhost:11434', localKey: '', localModel: '', aiNotices: true, aiSaveFile: false, fixLines: true, keepFor: 'forever',
    shareFind: true, shareAuto: false, shareMine: false, audioImprove: 'both', audioNotify: true, audioSecond: true, audioModel: 'balanced', localSize: 'best' };
  // The speech models to pick from in the popup, best first. enc / dec: how
  // much the two halves of the model are squeezed (fp16 = barely, q4f16 = a lot).
  // size: what downloads once. right: words out of 100 it got right on clear
  // Czech speech: 100 minus the word error rate on 150 sentences of the FLEURS
  // test set (one recording per sentence), run like offscreen.js does in Chrome
  // on WebGPU (M-series Mac), measured 2026-11-17: small 13.8 %, balanced
  // 11.7 %, best 10.8 %. best uses the q4f16 decoder: the fp16 one (1.8 GB in
  // one piece) fails to load in Chrome ("failed to allocate a buffer").
  // The popup shows it, so measure again when a model changes.
  const AUDIO_MODELS = {
    best: { id: 'onnx-community/whisper-large-v3-ONNX', enc: 'fp16', dec: 'q4f16', size: '1.9 GB', right: 89 },
    balanced: { id: 'onnx-community/whisper-large-v3-turbo', enc: 'fp16', dec: 'fp16', size: '1.6 GB', right: 88 },
    small: { id: 'onnx-community/whisper-large-v3-turbo', enc: 'q4f16', dec: 'q4f16', size: '560 MB', right: 86 },
  };
  // Languages to translate into where subtitles from the audio aren't offered: people who pick
  // them mostly watch videos in them, and Whisper gets most of their words wrong (word error
  // rate on the FLEURS test, large-v3-turbo Q8: te 63 %, gu 79 %, ml 99 %, am 146 %;
  // github.com/handy-computer/transcribe.cpp, docs/models/whisper-large-v3-turbo.md, 2026-12).
  // uz 103 %; by characters: km 95 %, my 122 %.
  // Those that stay: bs 15 %, kk 21 %, az 23 %, ur 23 %, ta 27 %, kn 33 %, sw 34 %, mr 36 %, ne 43 %.
  const NO_AUDIO = ['te', 'gu', 'ml', 'am', 'uz', 'km', 'my'];
  const audioOffered = (lang) => !NO_AUDIO.includes(lang);
  // The local translation models the popup offers to download (Ollama names),
  // tested with the extension's own request on real film subtitles
  // (~/model-watch/bench, 2026-11-27/28: 30 lines from English into each of our
  // languages, plus vi>cs; M4 Pro Mac, 24 GB). gb: what downloads; ram: memory
  // the computer needs, in GB; secs: about how long 30 lines took there.
  // Shown in the popup. gemma4 and qwen3.5 run on Ollama's MLX engine on Macs,
  // which Homebrew's Ollama builds without structured output ("structured output
  // is unavailable", ollama#18597); the ollama.com app has it. Tested there
  // (0.40.18). The plain "gemma4:e4b" tag pulls a 9.5 GB build on Macs, so the
  // exact q4_K_M tag (6.6 GB everywhere). qwen3.5:9b (~180 s, timeouts) did not
  // make it; ~/model-watch/reviewed.md. gemma4 needs thinking switched off
  // (background.js ollamaBody): with it on, the 12B never finished.
  // secs: all five measured together in December 2026 (round-2026-12).
  const LOCAL_MODELS = {
    'gemma4:12b-it-q4_K_M': { name: 'Gemma 4 12B', gb: 8.0, ram: 16, secs: 35 },
    'gemma3:12b': { name: 'Gemma 3 12B', gb: 8.1, ram: 16, secs: 61 }, // the pick until 1.4.3; people still have it
    'gemma4:e4b-it-q4_K_M': { name: 'Gemma 4 E4B', gb: 6.6, ram: 12, secs: 17 },
    'gemma3:4b': { name: 'Gemma 3 4B', gb: 3.3, ram: 8, secs: 32 },
    'gemma4:e2b-it-q4_K_M': { name: 'Gemma 4 E2B', gb: 4.6, ram: 8, secs: 10 },
  };
  // Where gemma4:12b translated measurably better than gemma3:12b (COMET, 60 lines a language,
  // 2026-12-31, feedback.cleedek.com/admin/models). In the other 19 there was no sure
  // difference, and it was worse in none: there only its speed is promised.
  const BETTER_THAN_GEMMA3 = ['am', 'ar', 'az', 'bg', 'bn', 'ca', 'cs', 'da', 'de', 'et', 'fa', 'fi', 'fr', 'gu', 'he', 'hi', 'hr', 'id', 'kk', 'km',
    'kn', 'ko', 'ml', 'mn', 'ms', 'my', 'ne', 'no', 'pl', 'sl', 'sv', 'sw', 'ta', 'te', 'th', 'tl', 'ur', 'uz', 'vi', 'zh-TW'];
  // The new model for someone who has the old pick: { from, to, better }, or null.
  function modelUpgrade(lang, model) {
    const best = localPicks(lang).best;
    if (model !== 'gemma3:12b' || !best || best.model === model) return null;
    return { from: model, to: best.model, better: BETTER_THAN_GEMMA3.includes(lang) };
  }
  // For each size, the model that did best for that language, and how well
  // (q: 5 = the best we tested, 4 = a few more small mistakes, 3 = more small
  // mistakes but the meaning holds). '*' covers every language not listed;
  // null = no model of that size translates it well enough yet ("not yet").
  // A new pick here shows people who have the old one a "New pick" card.
  // Smaller models were read line by line against gemma3:12b. English as a
  // target: tested 2026-12-08 from Japanese (Tears of Steel's own subtitles,
  // 60 lines) and Vietnamese (30): gemma4:e4b as good as 12b; gemma3:4b turned
  // "we have to chase our dreams" into "we won't" and garbled lines in all
  // three Japanese runs, so no Smallest (~/model-watch/reviewed.md).
  // gemma3:4b passes only where it has a q below: elsewhere it wrote nonsense,
  // other alphabets or languages, made-up names, or JSON pieces (vi).
  // gemma4:e4b fails in hu mn el lt lv et sl (wrong words, other alphabets) and
  // is weak in bg ro hr sk fi sr bn; ja wraps every line in 「」.
  // gemma3:12b is weak in Mongolian too (wrong words), but nothing beat it.
  // gemma4:e2b (2026-12-10, all 42 languages, ~5 GB in memory while running):
  // Smallest where it beat gemma3:4b or filled a "not yet": vi ar es it pt (4),
  // id ms fa (3). It fails in 21 languages (other alphabets inside words,
  // made-up words), cs and the other Slavic ones included.
  // That was whole translations. Correcting Google's lines, which is what the extension does
  // now, it beat gemma3:4b (2026-12-31, 340 film lines in each of the 21 languages that had 4b,
  // COMET against people's subtitles, ~/model-watch/bench/small-2026-12): surely better in da nl
  // hr th zh-CN zh-TW, no sure difference in 14, surely worse only in bg, which keeps 4b.
  // 4b left seven languages worse than Google alone and lost 904 corrections, e2b none and 1.
  const LOCAL_SIZES = ['best', 'balanced', 'small'];
  const pick = (bal, sm, small = 'gemma3:4b') => ({
    best: { model: 'gemma4:12b-it-q4_K_M', q: 5 },
    balanced: bal ? { model: 'gemma4:e4b-it-q4_K_M', q: bal } : null,
    small: sm ? { model: small, q: sm } : null,
  });
  const e2b = (bal, sm) => pick(bal, sm, 'gemma4:e2b-it-q4_K_M');
  const only12b = (q) => ({ best: q ? { model: 'gemma4:12b-it-q4_K_M', q } : null, balanced: null, small: null });
  const LOCAL_PICKS = {
    '*': pick(0, 0),
    mn: only12b(3),
    de: e2b(4, 4), fr: e2b(4, 4), sv: e2b(4, 4), da: e2b(4, 4), no: e2b(4, 4), ru: e2b(4, 4), 'zh-CN': e2b(4, 4), 'zh-TW': e2b(4, 4),
    cs: e2b(4, 3), es: e2b(4, 4), it: e2b(4, 4), pt: e2b(4, 4), nl: e2b(4, 3), uk: e2b(4, 3), tr: e2b(4, 3), ca: e2b(4, 3),
    ko: e2b(4, 3), hi: e2b(4, 3), th: e2b(4, 3),
    sk: e2b(0, 3), hr: e2b(0, 3), fi: e2b(0, 3), bg: pick(0, 3), ro: e2b(0, 3),
    vi: e2b(4, 4), ar: e2b(4, 4), id: e2b(4, 3), ms: e2b(4, 3), fa: e2b(4, 3),
    en: pick(4, 0), pl: pick(4, 0), tl: pick(4, 0), he: pick(4, 0),
    // 2026-12-22, gemma3:12b, 30 lines each (~/model-watch/bench/results-2026-12-new8*.json; read by Claude,
    // not by a native speaker): the meaning mostly holds in these, with more mistakes than elsewhere.
    mr: only12b(3), gu: only12b(3), ta: only12b(3), te: only12b(3),
    // Letters of other scripts inside words (kn am), key words wrong (sw: dams became flags), or one of
    // two runs broke off with nothing (ml): no local model yet.
    kn: only12b(0), ml: only12b(0), sw: only12b(0), am: only12b(0),
    // The same day, results-2026-12-new8b.json: the meaning mostly holds in these two.
    ur: only12b(3), bs: only12b(3),
    // Uzbek comes out in Cyrillic, Burmese with letters of other scripts, key words wrong in the rest.
    uz: only12b(0), my: only12b(0), km: only12b(0), ne: only12b(0), az: only12b(0), kk: only12b(0),
  };
  function localPicks(lang) {
    const own = LOCAL_PICKS[lang] || {};
    return Object.fromEntries(LOCAL_SIZES.map((s) => [s, s in own ? own[s] : LOCAL_PICKS['*'][s]]));
  }
  async function loadTranslation() {
    const got = await chrome.storage.local.get(Object.keys(TRANSLATION));
    const out = Object.assign({}, TRANSLATION);
    for (const k of Object.keys(TRANSLATION)) if (got[k] != null) out[k] = got[k];
    // A language dropped from the list falls back to the default.
    const known = (code) => LANGUAGES.some((l) => l[0] === code);
    if (!known(out.translateTo)) out.translateTo = TRANSLATION.translateTo;
    if (out.secondLang !== 'orig' && !known(out.secondLang)) out.secondLang = TRANSLATION.secondLang;
    // Saved before the popup stopped it: the same language twice showed only once.
    if (out.secondLang === out.translateTo) out.secondLang = 'orig';
    return out;
  }
  // The two languages are never the same: the main one changed to the second one swaps them.
  // Returns what was saved.
  async function saveTranslation(patch) {
    let recent = null;
    if (patch.translateTo || patch.secondLang) {
      const was = await loadTranslation();
      if (patch.translateTo) patch = Object.assign({ secondLang: was.secondLang === patch.translateTo ? was.translateTo : was.secondLang }, patch);
      const used = [patch.translateTo, patch.secondLang, was.translateTo].filter((l) => l && l !== 'orig');
      recent = { recentLangs: [...new Set(used.concat(await loadRecentLangs()))].slice(0, 4) };
    }
    await chrome.storage.local.set(Object.assign({}, patch, recent));
    return patch;
  }
  // The languages you picked lately, newest first: the short menu in the card over the video.
  async function loadRecentLangs() {
    const { recentLangs } = await chrome.storage.local.get('recentLangs');
    return (Array.isArray(recentLangs) ? recentLangs : []).filter((l) => LANGUAGES.some((x) => x[0] === l));
  }
  // In a picker of the second language the main one is greyed out and says why.
  // label: its name -> the name with the reason.
  function lockMain(select, main, label) {
    for (const o of select.options) {
      if (o.disabled) o.textContent = o.dataset.name;
      o.disabled = o.value === main;
      if (o.disabled) { o.dataset.name = o.textContent; o.textContent = label(o.textContent); }
    }
  }

  // The AI translators: where each keeps its key and its model.
  const AI = {
    gemini: { name: 'Gemini', key: 'geminiKey', model: 'geminiModel' },
    claude: { name: 'Claude', key: 'claudeKey', model: 'claudeModel' },
    openai: { name: 'OpenAI', key: 'openaiKey', model: 'openaiModel' },
    local: { name: 'Local model', key: '', model: 'localModel' },
  };
  // The saved model if it's still offered; otherwise Gemini's newest plain Flash,
  // Claude's newest Sonnet, OpenAI's newest Terra (its mid model, "natural
  // writing"; Luna if there's none), or the first local model.
  // Local: the pick for the chosen size and language if it's there, else
  // another model the popup offers, else the first one.
  function pickModel(translator, models, saved, lang, size) {
    if (models.includes(saved)) return saved;
    if (translator === 'local') {
      const pick = localPicks(lang || TRANSLATION.translateTo)[size || 'best'];
      const ours = (pick && models.includes(pick.model) && pick.model) || models.find((m) => LOCAL_MODELS[m]);
      if (ours) return ours;
    }
    const newest = (re, not) => models.filter((m) => re.test(m) && !(not && not.test(m))).sort().pop();
    // By version number, not by name: letters sort after numbers, and a name
    // without a version ("gemini-flash-latest") only wins when it's alone.
    const version = (m) => (/-(\d+(?:\.\d+)?)-/.exec(m) || [0, '0'])[1].split('.').map(Number);
    const newestFlash = () => models.filter((m) => /flash/.test(m) && !/lite|preview|exp|thinking/.test(m))
      .sort((a, b) => version(a)[0] - version(b)[0] || (version(a)[1] || 0) - (version(b)[1] || 0)).pop();
    return (translator === 'gemini' && newestFlash())
      || (translator === 'claude' && newest(/sonnet/))
      || (translator === 'openai' && (newest(/terra/) || newest(/luna/))) || models[0];
  }

  // ---------- saved subtitles ----------

  // Improved subtitles kept in the extension, one storage key each ("lib:" +
  // file + language), so the same file improved again replaces its copy.
  // { name, lang, model, t, until, page, title, srt }; until 0 = kept forever.
  // Each copy keeps the time it was saved with: a shorter choice later doesn't delete older ones.
  const KEEP_FOR = ['off', '1', '7', '30', '90', 'forever'];
  // item.src (optional): sourceKey() of the original lines. A second key
  // "src:" + src + "|" + language then points at the copy, so the same
  // subtitles get it back at once (findKept), whatever page or file name they come with.
  async function keepSubtitles(item, keepFor) {
    if (!keepFor || keepFor === 'off') return;
    const t = Date.now();
    const until = keepFor === 'forever' ? 0 : t + Number(keepFor) * 24 * 3600 * 1000;
    const key = 'lib:' + item.name + '|' + item.lang;
    const set = { [key]: Object.assign({ t, until }, item) };
    if (item.src) set['src:' + item.src + '|' + item.lang] = key;
    await chrome.storage.local.set(set);
    await pruneSaved();
  }
  // The saved copy of these original lines in a language, or null. The copy
  // must still be there and in time (a deleted one leaves its pointer behind,
  // which goes on the way) and come from the same lines.
  async function findKept(src, lang) {
    if (!src) return null;
    const ptr = 'src:' + src + '|' + lang;
    const key = (await chrome.storage.local.get(ptr))[ptr];
    if (!key) return null;
    const item = (await chrome.storage.local.get(key))[key];
    if (!item || item.src !== src || (item.until && item.until <= Date.now())) {
      await chrome.storage.local.remove(ptr);
      return null;
    }
    return Object.assign({ key }, item);
  }
  // A fingerprint of original subtitles: every line's timing and text
  // (SHA-256, hex). The same file gives the same key on any site or page;
  // another version of it (other timing, other lines) gives another one.
  async function sourceKey(cues) {
    if (!cues || !cues.length || !crypto.subtle) return '';
    const text = cues.map((c) => Math.round(c.start / 100) + '|' + Math.round(c.end / 100) + '|' + String(c.text).replace(/\s+/g, ' ').trim()).join('\n');
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Every saved copy, newest first; ones past their time are deleted on the way.
  async function loadSaved() {
    const all = await chrome.storage.local.get(null);
    const now = Date.now();
    const keys = Object.keys(all).filter((k) => k.startsWith('lib:'));
    const old = keys.filter((k) => all[k].until && all[k].until <= now);
    if (old.length) await chrome.storage.local.remove(old);
    return keys.filter((k) => !old.includes(k)).map((k) => Object.assign({ key: k }, all[k])).sort((a, b) => b.t - a.t);
  }
  const pruneSaved = () => loadSaved().then(() => {});
  const forgetSaved = (key) => chrome.storage.local.remove(key);

  // ---------- shared subtitles ----------

  // Where shared improved subtitles live (~/subtitle-share). shareUrl in storage
  // points elsewhere, for testing with a local copy of the server.
  const SHARE_URL = 'https://subs.cleedek.com';
  // Sharing with others (since 1.1.0). Off = no lookups, no uploads, no
  // settings, no card.
  const SHARING = true;
  // Reusing improved subtitles from Saved subtitles on this computer (the same
  // original lines get the saved copy instead of a new translation), since
  // 1.1.0. Off: nothing is looked up; copies are still saved with their
  // fingerprint, so they're found once it's on.
  const REUSE_SAVED = true;
  const PRIVACY_URL = 'https://cleedek.com/subtitle-overlay/privacy?utm_source=subtitle-overlay.privacy';
  // Only good models' work is shared: any paid one, or a local one with at
  // least 12 billion parameters by its name ("gemma3:12b", "qwen3-14b").
  function shareable(translator, model) {
    if (!AI[translator] || !model) return false;
    if (translator !== 'local') return true;
    const size = /(?:^|[^\d.])(\d+(?:\.\d+)?)b\b/i.exec(model);
    return !!size && Number(size[1]) >= 12;
  }
  // This install's random id for sharing (never shown, it's what deletes your
  // copies), made the first time it's needed.
  async function shareOwner() {
    const got = (await chrome.storage.local.get('shareOwner')).shareOwner;
    if (/^[0-9a-f]{32}$/.test(got || '')) return got;
    const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    await chrome.storage.local.set({ shareOwner: id });
    return id;
  }
  // "4F2A": what others see as "user #4F2A" (the server works it out the same way).
  async function shareTag(owner) {
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tag:' + owner));
    return [...new Uint8Array(hash)].slice(0, 2).map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  // ---------- pages ----------

  // The YouTube video an address shows (a watch page, Shorts, an embed), or ''.
  function youTubeId(url) {
    try {
      const u = new URL(url);
      if (!/(^|\.)youtube(-nocookie)?\.com$/.test(u.hostname)) return '';
      const id = u.pathname === '/watch' ? u.searchParams.get('v') : (/^\/(?:shorts|embed|live)\/([\w-]+)/.exec(u.pathname) || [])[1];
      return /^[\w-]{11}$/.test(id || '') ? id : '';
    } catch (e) { return ''; }
  }
  // The address a page's last subtitles are remembered under (content.js, and
  // Play in the queue). A YouTube video is one page whatever else its address
  // holds: a start time, a playlist, a search it came from, the mobile site.
  // YouTube videos picked in the ⋮ menu that start with an ad: translated once
  // you open them (youtube-menu.js adds one, content.js takes it out again).
  const loadWhenOpened = async () => (await chrome.storage.local.get('whenOpened')).whenOpened || [];
  async function setWhenOpened(id, on) {
    const others = (await loadWhenOpened()).filter((x) => x !== id);
    await chrome.storage.local.set({ whenOpened: on ? [...others, id].slice(-100) : others });
  }
  const pageOf = (url) => { const id = youTubeId(url); return id ? 'https://www.youtube.com/watch?v=' + id : url; };

  // ---------- sites where the extension is turned off ----------

  // A site is its host name without "www."; turning off example.com also covers
  // its subdomains (player.example.com). Stored as a list under "offSites".
  function siteOf(url) {
    try {
      const u = new URL(url);
      return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : '';
    } catch (e) { return ''; }
  }
  const isOff = (list, site) => !!site && (list || []).some((s) => site === s || site.endsWith('.' + s));
  async function loadOffSites() {
    const { offSites } = await chrome.storage.local.get('offSites');
    return Array.isArray(offSites) ? offSites : [];
  }
  async function setSiteOff(site, off) {
    const list = (await loadOffSites()).filter((s) => s !== site);
    if (off) list.push(site);
    list.sort();
    await chrome.storage.local.set({ offSites: list });
    return list;
  }

  // ---------- keyboard shortcuts ----------

  // Every shortcut can be changed in the popup: a physical key (event.code) plus modifiers.
  // Only the changed ones are stored, under "shortcuts" ({ id: key or null }); null means
  // switched off. The order here is the order in the popup.
  const alt = (code, shift = false) => ({ code, alt: true, shift, ctrl: false, meta: false });
  // Symbol keys sit in different places on different keyboards (on a Czech one "=" is
  // where a US keyboard has "-"). These defaults follow the printed symbol: the key that
  // types it on this keyboard, else the US place. Letters, digits and arrows don't move.
  const SYMBOL_OF = { BracketLeft: '[', BracketRight: ']', Equal: '=', Minus: '-' };
  const SHORTCUTS = [
    { id: 'toggle', name: 'Show / hide subtitles', key: alt('KeyS') },
    // The same with one key, as in most players. The site comes first (see captionsKey in content.js).
    { id: 'captions', name: 'Show / hide subtitles', key: { code: 'KeyC', alt: false, shift: false, ctrl: false, meta: false } },
    { id: 'main', name: 'Show / hide the main subtitles', key: alt('Digit1') },
    { id: 'second', name: 'Show / hide the second subtitles', key: alt('Digit2') },
    { id: 'earlier', name: 'Earlier by 0.1 s', key: alt('BracketLeft') },
    { id: 'later', name: 'Later by 0.1 s', key: alt('BracketRight') },
    { id: 'earlierMore', name: 'Earlier by 1 s', key: alt('BracketLeft', true) },
    { id: 'laterMore', name: 'Later by 1 s', key: alt('BracketRight', true) },
    { id: 'syncReset', name: 'Reset sync to 0', key: alt('Digit0') },
    { id: 'up', name: 'Move subtitles up', key: alt('ArrowUp') },
    { id: 'down', name: 'Move subtitles down', key: alt('ArrowDown') },
    { id: 'bigger', name: 'Bigger subtitles', key: alt('Equal') },
    { id: 'smaller', name: 'Smaller subtitles', key: alt('Minus') },
    { id: 'fullscreen', name: 'Fullscreen with subtitles', key: alt('KeyF') },
    { id: 'repeat', name: 'Repeat the current line', key: alt('KeyR') },
  ];
  // This keyboard's layout (physical code -> what the key types), once read.
  let layout = null;
  async function readLayout(fresh) {
    if (layout && !fresh) return layout;
    // Frames inside a page often can't read it, so the last layout read anywhere is
    // kept in storage and used there; with none at all it's US places and labels.
    const { keyLayout } = await chrome.storage.local.get('keyLayout');
    try {
      const map = await navigator.keyboard.getLayoutMap();
      layout = new Map(map);
      const plain = Object.fromEntries(layout);
      if (JSON.stringify(plain) !== JSON.stringify(keyLayout)) chrome.storage.local.set({ keyLayout: plain });
    } catch (e) {
      layout = new Map(Object.entries(keyLayout || {}));
    }
    return layout;
  }
  // The physical key that types this symbol, or '' if none does without Shift.
  function codeFor(symbol) {
    if (!layout) return '';
    for (const [code, ch] of layout) if (ch === symbol) return code;
    return '';
  }
  // Off a Mac, Chrome opens its own menu on Alt+F, and Windows switches the
  // keyboard language on Alt+Shift (people with two languages hit it by accident).
  // So there fullscreen is Alt+Enter and the 1 s steps are Alt with the comma
  // and period keys (the ones printed with < and > on most keyboards).
  const NOT_MAC_SHORTCUTS = { fullscreen: alt('Enter'), earlierMore: alt('Comma'), laterMore: alt('Period') };
  const onMac = () => /Mac/i.test((root.navigator && navigator.platform) || '');
  function defaultShortcuts() {
    const out = Object.fromEntries(SHORTCUTS.map((s) => [s.id, Object.assign({}, (!onMac() && NOT_MAC_SHORTCUTS[s.id]) || s.key)]));
    const taken = new Set(Object.values(out).filter((k) => !SYMBOL_OF[k.code]).map((k) => k.code));
    for (const k of Object.values(out)) {
      const code = SYMBOL_OF[k.code] && codeFor(SYMBOL_OF[k.code]);
      if (code && !taken.has(code)) k.code = code;
    }
    return out;
  }
  async function loadShortcuts(freshLayout) {
    await readLayout(freshLayout);
    const { shortcuts, toggleKey } = await chrome.storage.local.get(['shortcuts', 'toggleKey']);
    return withShortcuts(shortcuts, toggleKey);
  }
  // Defaults plus the stored changes. "toggleKey" is where 1.0.13 kept the one changeable shortcut.
  function withShortcuts(stored, toggleKey) {
    const out = defaultShortcuts();
    if (toggleKey && toggleKey.code && !(stored && 'toggle' in stored)) out.toggle = toggleKey;
    for (const [id, k] of Object.entries(stored || {})) if (id in out && (k === null || (k && k.code))) out[id] = k;
    // C came later than the others: someone who had already put another action on it keeps that.
    if (!(stored && 'captions' in stored) && SHORTCUTS.some((s) => s.id !== 'captions' && sameKey(out[s.id], out.captions))) out.captions = null;
    return out;
  }
  const keyOf = (e) => ({ code: e.code, alt: e.altKey, shift: e.shiftKey, ctrl: e.ctrlKey, meta: e.metaKey });
  const sameKey = (a, b) => !!a && !!b && a.code === b.code && !!a.alt === !!b.alt && !!a.shift === !!b.shift && !!a.ctrl === !!b.ctrl && !!a.meta === !!b.meta;
  // Which action a key press belongs to, or ''.
  function shortcutFor(map, k) {
    for (const s of SHORTCUTS) if (sameKey(map[s.id], k)) return s.id;
    return '';
  }
  const shortcutName = (id) => (SHORTCUTS.find((s) => s.id === id) || {}).name || '';
  // The keys of a shortcut as labels, the Mac way (symbols) or the Windows way.
  function keyParts(k, mac) {
    const parts = [];
    if (k.ctrl) parts.push(mac ? ['\u2303', 'Control'] : ['Ctrl']);
    if (k.alt) parts.push(mac ? ['\u2325', 'Option'] : ['Alt']);
    if (k.shift) parts.push(mac ? ['\u21e7', 'Shift'] : ['Shift']);
    if (k.meta) parts.push(mac ? ['\u2318', 'Command'] : ['Win']);
    parts.push([keyLabel(k.code)]);
    return parts;
  }
  // "⌥F" on a Mac, "Alt+F" elsewhere.
  const keyText = (k, mac) => keyParts(k, mac).map(([l]) => l).join(mac ? '' : '+');
  // The key's own label from its physical code ("KeyS" -> "S", "Digit4" -> "4").
  const KEY_LABELS = {
    Space: 'Space', Enter: 'Enter', Backspace: '⌫', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
    Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'",
    Comma: ',', Period: '.', Slash: '/', Backquote: '`', IntlBackslash: '§',
  };
  function keyLabel(code) {
    // The symbol this keyboard really prints on that key, when we know it. Digits keep
    // their digit: every keyboard prints it on the key (Czech ones type "+" there).
    const typed = layout && !/^(?:Digit|Numpad|Arrow)/.test(code) && layout.get(code);
    if (typed && typed.trim()) return typed.toUpperCase();
    const m = /^(?:Key|Digit|Numpad)(.+)$/.exec(code);
    return m ? m[1] : KEY_LABELS[code] || code;
  }

  // A short fingerprint of a page address, so counters keep no addresses (FNV-1a).
  function fingerprint(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193);
    return (h >>> 0).toString(36);
  }

  // The one-time "support the creator" card over the video (content.js) is due
  // after 100 translated videos and 3 weeks of use, or 30 videos improved by an AI
  // (someone who set up a model is a fan sooner). It shows on 3 videos at most.
  const SUPPORT_ASK = { videos: 100, days: 21, aiVideos: 30, pages: 3 };
  function supportAskDue(stats, installedAt, now) {
    const s = stats || {};
    const days = installedAt ? ((now || Date.now()) - installedAt) / 864e5 : 0;
    return ((s.videos || 0) >= SUPPORT_ASK.videos && days >= SUPPORT_ASK.days) || (s.aiVideos || 0) >= SUPPORT_ASK.aiVideos;
  }

  // A second card of the same kind after 12 videos written down from the audio
  // (2 minutes of speech or more each). Stored as supportAsk / supportAskAudio:
  // { pages, done, via, doneAt }, via = what ended it: 'support' | 'share' |
  // 'review' | 'github' | 'close' | 'auto' (its 3 videos went by). Never within
  // 30 days of the other one, and while one is under way the other waits.
  const SUPPORT_ASK_AUDIO = { videos: 12, minMs: 120000, pages: 3, gapDays: 30 };
  // Which card is due on a page, as { key, look } or null. main / audio: whether
  // this page shows what that card is about (a translation / subtitles from the audio).
  // look: 'full' if the other card never ended, else 'short' (only the tip part).
  // Someone who tipped never gets one again: a click on a card's tip link (via
  // 'support') or opening the popup's Support panel (tipped: when) counts, since
  // whether they paid nobody can know. Only the review card can still come.
  function supportAskPick(data, page, now) {
    const d = data || {}, s = d.stats || {};
    const recs = { supportAsk: d.supportAsk || {}, supportAskAudio: d.supportAskAudio || {} };
    if (d.tipped || recs.supportAsk.via === 'support' || recs.supportAskAudio.via === 'support') return null;
    const other = (key) => recs[key === 'supportAsk' ? 'supportAskAudio' : 'supportAsk'];
    const started = (r) => !r.done && !!(r.pages && r.pages.length);
    const rested = (r) => !r.done || !r.doneAt || ((now || Date.now()) - r.doneAt) / 864e5 >= SUPPORT_ASK_AUDIO.gapDays;
    const due = {
      supportAsk: page.main && supportAskDue(s, d.installedAt, now),
      supportAskAudio: page.audio && (s.audioVideos || 0) >= SUPPORT_ASK_AUDIO.videos,
    };
    const keys = Object.keys(due).filter((k) => due[k] && !recs[k].done && !started(other(k)) && rested(other(k)));
    if (!keys.length) return null;
    // Both: the one already under way, else the one after the audio (the newer feature).
    const key = keys.find((k) => started(recs[k])) || (keys.includes('supportAskAudio') ? 'supportAskAudio' : keys[0]);
    const o = other(key);
    return { key, look: !o.done ? 'full' : 'short' };
  }

  // The one-time "write a review" card over the video (content.js), stored as
  // rateAsk { pages, done, via, doneAt } and shared with the popup's rating card.
  // After 3 translated videos (or 1 improved by an AI), on a video that played
  // translated for 5 minutes with no "Report a problem" opened, in its last 10 %
  // or last 2 minutes, whichever comes first. Not within 7 days of a support card.
  const RATE_ASK = { videos: 3, aiVideos: 1, watchMs: 300000, endShare: 0.1, endMs: 120000, gapDays: 7, pages: 3 };
  // v: { translated, watchedMs, left (seconds to the end), duration (seconds, 0 if unknown), trouble }
  function rateAskDue(data, v, now) {
    const d = data || {}, s = d.stats || {}, r = d.rateAsk || {};
    if (r.done || !v.translated || v.trouble || !v.duration) return false;
    if ((s.videos || 0) < RATE_ASK.videos && (s.aiVideos || 0) < RATE_ASK.aiVideos) return false;
    if (v.watchedMs < RATE_ASK.watchMs) return false;
    if (v.left > Math.max(v.duration * RATE_ASK.endShare, RATE_ASK.endMs / 1000)) return false;
    const t = now || Date.now();
    return [d.supportAsk, d.supportAskAudio].every((a) => !a || !a.doneAt || (t - a.doneAt) / 864e5 >= RATE_ASK.gapDays);
  }

  // Cards that ask for something (support, a review, sharing, the other extension):
  // at most one a month, whichever it is, so nobody gets one card and then another
  // two days later. askLast { key, at }: the last one that came up. Within its first
  // day the same card may show again (on another video, the popup opened again);
  // after that every card waits until 30 days have passed. Each card's own rules
  // (once only, 3 videos at most) still apply on top. What's new, problems and the
  // "How to start" steps are not asks and don't count.
  const ASK_GAP = { days: 30, sameMs: 24 * 3600 * 1000 };
  // Before askLast existed: the newest card that ended stands in for it.
  function askLastOf(data) {
    const d = data || {};
    if (d.askLast && d.askLast.at) return d.askLast;
    const ended = ['supportAsk', 'supportAskAudio', 'rateAsk']
      .filter((k) => d[k] && d[k].doneAt)
      .map((k) => ({ key: k, at: d[k].doneAt }))
      .sort((a, b) => b.at - a.at);
    return ended[0] || null;
  }
  // data: storage with askLast (and supportAsk, supportAskAudio, rateAsk for the stand-in).
  function askAllowed(data, key, now) {
    const last = askLastOf(data);
    if (!last) return true;
    const t = now || Date.now();
    if (last.key === key && t - last.at < ASK_GAP.sameMs) return true;
    return (t - last.at) / 864e5 >= ASK_GAP.days;
  }
  // What askLast becomes when `key` shows now: unchanged while it is the same card's day.
  function askMark(last, key, now) {
    const t = now || Date.now();
    return last && last.key === key && last.at && t - last.at < ASK_GAP.sameMs ? last : { key, at: t };
  }

  // How far a queue job with a model is and how long it still takes, for the
  // queue page and the card over the video. job.plan lists its steps
  // ('clean' fixes a transcript, 'notes' reads the whole file once,
  // 'translate'), job.msPer is the measured time of one 30-line request,
  // job.notesMs what reading the whole file took this model last time.
  // No server says how far it got reading, so that bar runs on time (at most 95 %).
  const JOB_CHUNK = 30;
  // Lines the finished 30-line requests covered, so a finished file is 100 %.
  const jobLines = (job, chunks) => (chunks || []).reduce((n, i) => n + Math.min(JOB_CHUNK, job.lines.length - i), 0);
  function jobProgress(job, now) {
    const plan = Array.isArray(job.plan) ? job.plan : [];
    if (!job.phase || !plan.includes(job.phase)) return null;
    const t = now || Date.now();
    const chunks = Math.ceil(job.lines.length / JOB_CHUNK);
    const per = job.msPer || 0;
    const cleanLeft = job.phase === 'clean' ? Math.max(0, chunks - (job.cleanChunks || []).length) : 0;
    const notesMs = job.notesMs || 60000;
    const notesLeft = job.phase === 'notes' ? Math.max(0, notesMs - (t - (job.notesFrom || t)))
      : job.phase === 'clean' && plan.includes('notes') ? notesMs : 0;
    const transLeft = plan.includes('translate') ? Math.max(0, chunks - (job.chunks || []).length) : 0;
    const before = job.phase !== 'translate' && plan.includes('translate');
    return {
      step: plan.indexOf(job.phase) + 1,
      steps: plan.length,
      reading: job.phase === 'notes' ? Math.min(0.95, (t - (job.notesFrom || t)) / notesMs) : null,
      left: per ? (cleanLeft + transLeft) * per + notesLeft : null,
      startsIn: before && (per || !cleanLeft) ? cleanLeft * per + notesLeft : null,
    };
  }
  // "About 12 min left", "Translation starts in about 3 min": t is SubI18n.t.
  function etaText(p, t) {
    if (!p) return '';
    const min = (ms) => Math.ceil(ms / 60000);
    const parts = [];
    if (p.startsIn != null) parts.push(p.startsIn < 60000 ? t('Translation starts in a moment') : t('Translation starts in about {n} min', { n: min(p.startsIn) }));
    if (p.left != null) parts.push(p.left < 60000 ? t('Less than a minute left') : t('About {n} min left', { n: min(p.left) }));
    return parts.join(' · ');
  }

  root.SubSettings = {
    jobLines, jobProgress, etaText,
    DEFAULTS, PRESETS, LIMITS, PRESET_KEYS, clamp, withDefaults, load, save, reset, loadPresets, savePreset, deletePreset,
    COLORS, loadRecentColors, addRecentColor,
    LANGUAGES, language, previewText, SUBSETS, languageName, flag, TRANSLATION, loadTranslation, saveTranslation, loadRecentLangs, lockMain, AUDIO_MODELS, audioOffered, LOCAL_MODELS, LOCAL_SIZES, localPicks, AI, pickModel,
    KEEP_FOR, keepSubtitles, findKept, sourceKey, SHARE_URL, SHARING, REUSE_SAVED, PRIVACY_URL, shareable, shareOwner, shareTag, loadSaved, pruneSaved, forgetSaved,
    youTubeId, pageOf, loadWhenOpened, setWhenOpened, siteOf, isOff, loadOffSites, setSiteOff,
    fingerprint, SUPPORT_ASK, supportAskDue, SUPPORT_ASK_AUDIO, supportAskPick, modelUpgrade, RATE_ASK, rateAskDue, ASK_GAP, askAllowed, askMark,
    SHORTCUTS, readLayout, defaultShortcuts, loadShortcuts, withShortcuts, keyOf, sameKey, shortcutFor, shortcutName, keyParts, keyText, keyLabel,
  };
})(globalThis);

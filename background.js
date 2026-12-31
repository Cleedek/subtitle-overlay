// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// Background worker: watches network traffic for subtitle files the page
// loads (VTT, SRT, TTML, HLS subtitle playlists), counts them on the icon badge,
// and downloads/stitches them when the popup asks.
importScripts('lib/i18n.js', 'lib/subtitles.js', 'lib/settings.js', 'lib/goodbye.js', 'lib/whats-new.js');

// The "why did you leave?" page Chrome opens after the extension is removed (lib/goodbye.js).
setupGoodbye({ ext: 'subtitle-overlay', i18n: SubI18n });
// Saved subtitles past the time they were kept for go when the browser starts.
chrome.runtime.onStartup.addListener(() => { SubSettings.pruneSaved().catch(() => {}); });
// After an update, remember the version it came from, for the popup's "What's new" card (lib/whats-new.js).
chrome.runtime.onInstalled.addListener(rememberUpdate);
// A new install starts in automatic mode, translating into the browser's language.
// An update changes nothing: people who already use it keep what they have.
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === 'install') {
    // The welcome page reads the language, so it opens once that is saved.
    chrome.storage.local.set({ autoTranslate: true, translateTo: SubI18n.resolve('auto') })
      .catch(() => {})
      .then(() => chrome.tabs.create({ url: chrome.runtime.getURL('welcome.html') }))
      .catch(() => {});
  }
  // When it started being used, for the support card's 3 weeks. Someone who
  // already had it before this was counted starts from the update.
  chrome.storage.local.get('installedAt').then(({ installedAt }) => {
    if (!installedAt) chrome.storage.local.set({ installedAt: Date.now() });
  }).catch(() => {});
});
// Browsers add content scripts only to pages opened from now on. The tabs already open
// get them here: after an install often the very video it was installed for, after an
// update the ones whose old copy just stopped (content.js: retired).
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason !== 'install' && reason !== 'update') return;
  if (reason === 'install') {
    for (const tab of await chrome.tabs.query({ url: 'https://www.youtube.com/*', discarded: false })) {
      chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => { window.__subOverlayLate = true; } }).catch(() => {});
    }
  }
  for (const c of chrome.runtime.getManifest().content_scripts) {
    for (const tab of await chrome.tabs.query({ url: c.matches, discarded: false })) {
      chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: !!c.all_frames }, files: c.js, world: c.world || 'ISOLATED' }).catch(() => {});
    }
  }
});
const tr = SubI18n.t; // "t" is taken: it names a tab's captured state below
SubI18n.load();

// Let content scripts read the per-page "last loaded file" memory.
chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' }).catch(() => {});

// ---------- captured items per tab (kept in session storage, the worker may sleep) ----------

const tabs = new Map();    // tabId -> { items: [], seen: [] }
const loading = new Map(); // tabId -> Promise

function getTab(tabId) {
  if (tabs.has(tabId)) return Promise.resolve(tabs.get(tabId));
  if (!loading.has(tabId)) {
    loading.set(tabId, chrome.storage.session.get('cap:' + tabId).then((got) => {
      const t = got['cap:' + tabId] || { items: [], seen: [] };
      tabs.set(tabId, t);
      loading.delete(tabId);
      return t;
    }));
  }
  return loading.get(tabId);
}

function saveTab(tabId) {
  const t = tabs.get(tabId);
  if (t) chrome.storage.session.set({ ['cap:' + tabId]: t }).catch(() => {});
  updateBadge(tabId);
  chrome.runtime.sendMessage({ type: 'captured-changed', tabId }).catch(() => {});
}

function clearTab(tabId) {
  tabs.set(tabId, { items: [], seen: [] });
  saveTab(tabId);
}

// Single-page sites (Prima+) open the next episode without loading a new page,
// and every episode's file has the same name: a new address in the tab starts
// a fresh list too, or the popup and the card would offer the previous
// episode's file under the new episode's title. Only the path counts, so a
// site that notes the playing time in the address (?t=) keeps its files. And
// YouTube's video, or going back to one after another without captions would
// find its file already offered, and nothing would show.
async function checkPage(tabId, url) {
  const page = SubSettings.youTubeId(url) ? SubSettings.pageOf(url) : stripQuery(url || '');
  const t = await getTab(tabId);
  if (!page || t.page === page) return t;
  const moved = !!t.page;
  t.page = page;
  if (moved) {
    t.items = [];
    t.seen = [];
    t.audio = [];
    chrome.tabs.sendMessage(tabId, { type: 'page-changed' }).catch(() => {});
  }
  saveTab(tabId);
  return t;
}

// Segment pieces of an HLS playlist or DASH track are hidden: the track stands for them.
function visibleItems(t) {
  const prefixes = t.items.filter((i) => (i.kind === 'hls' || i.kind === 'dash') && i.segmentPrefix).map((i) => i.segmentPrefix);
  return t.items.filter((i) => i.kind === 'hls' || i.kind === 'dash' || !prefixes.some((p) => i.url.startsWith(p)));
}

function updateBadge(tabId) {
  const t = tabs.get(tabId);
  const n = t ? visibleItems(t).length : 0;
  chrome.action.setBadgeText({ tabId, text: n ? String(n) : '' }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ tabId, color: '#6d28d9' }).catch(() => {});
}

const stripQuery = (url) => url.split(/[?#]/)[0];

// YouTube's captions all come from one address (/api/timedtext); the video,
// language and kind are in the query, so they tell the files apart.
const YT_CAPTIONS = /^https:\/\/(www\.|m\.)?youtube(-nocookie)?\.com\/api\/timedtext\b/;
function ytInfo(url) {
  const q = new URL(url).searchParams;
  return { v: q.get('v') || '', lang: q.get('tlang') || q.get('lang') || '', asr: q.get('kind') === 'asr' };
}
function itemKey(url) {
  if (!YT_CAPTIONS.test(url)) return stripQuery(url);
  const y = ytInfo(url);
  return 'yt:' + y.v + ':' + y.lang + ':' + y.asr;
}

const guessLanguage = SubLib.guessLanguage;
// The language as the address hints at it: "It.Chapter.vtt" or a ".pl" site can hint wrong, so
// the lines themselves are checked once they're here (checkGuess). A file named only by its
// language ("captions/hr.vtt") is believed: close languages are easy to mix up in the text.
const guessed = (url) => {
  const lang = guessLanguage(url), name = stripQuery(url).split('/').pop().replace(/\.[^.]*$/, '').toLowerCase();
  return lang ? { lang, guess: name !== lang } : { lang };
};
// Chrome recognises the language on this computer. Unsure: the guess stays.
async function checkGuess(item, cues) {
  if (!item.guess || !item.lang || !cues.length) return;
  const step = Math.max(1, Math.floor(cues.length / 80));
  const sample = SubLib.noTags(cues.filter((c, i) => i % step === 0).slice(0, 80).map((c) => c.text).join('\n'));
  const r = await chrome.i18n.detectLanguage(sample).catch(() => null);
  const best = r && r.isReliable && r.languages && r.languages[0];
  if (!best || best.language === 'und' || best.percentage < 60) return;
  item.guess = false;
  if (!SubLib.langMatch(best.language, item.lang) && !SubLib.langMatch(item.lang, best.language)) item.lang = best.language;
}

const NETFLIX_PAGE = /^https:\/\/www\.netflix\.com\/(?:[a-z-]+\/)?watch\/(\d+)/;
// How the card over the video names a site whose address says less.
const SITE_NAMES = { 'play.hbomax.com': 'HBO Max', 'play.max.com': 'HBO Max', 'disneyplus.com': 'Disney+', 'apps.disneyplus.com': 'Disney+' };
const PRIME_PAGE = /^https:\/\/www\.(?:primevideo\.com|amazon\.[a-z.]+)\//;

async function addItem(tabId, item) {
  if (await tabIsOff(tabId)) return;
  // The address may change just before or after the file arrives: checked here too.
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  const t = tab ? await checkPage(tabId, tab.url) : await getTab(tabId);
  const key = itemKey(item.url);
  const existing = t.items.find((i) => itemKey(i.url) === key);
  // YouTube changes videos without loading a new page: drop the previous video's captions.
  if (item.yt) t.items = t.items.filter((i) => !i.yt || i.yt === item.yt);
  // The card on the video only offers subtitles the player really loaded, which
  // happens once you turn them on. Tracks merely listed in a streaming playlist
  // stay in the popup until then.
  const loaded = (i) => i.kind === 'file' || !!i.segments;
  // A piece of a DASH track arrived: the player turned that track on, so the
  // track is offered (the piece itself stays hidden, see visibleItems).
  if (item.kind === 'file') {
    const track = t.items.find((i) => i.kind === 'dash' && i.segmentPrefix && item.url.startsWith(i.segmentPrefix));
    if (track && !track.segments) { track.segments = track.pieces; track.loadedAt = Date.now(); offer(tabId, track.id); }
  }
  if (existing) {
    const wasLoaded = loaded(existing);
    // Keep the newest signed URL, fill in anything new we learned.
    existing.url = item.url;
    for (const k of ['lang', 'name', 'segmentPrefix', 'segments', 'tracks']) if (item[k] && !existing[k]) existing[k] = item[k];
    if (item.body) { existing.body = item.body; delete existing.details; }
    if (item.mpd) existing.mpd = item.mpd; // the newest signed manifest address
    if (!wasLoaded && loaded(existing)) { existing.loadedAt = Date.now(); offer(tabId, existing.id); }
  } else {
    item.id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    item.time = Date.now();
    t.items.unshift(item);
    // TED lists over 60 languages after the file its player loaded: that one must stay.
    if (t.items.length > 150) t.items.length = 150;
    if (loaded(item)) offer(tabId, item.id);
  }
  saveTab(tabId);
}

// Shows a "Subtitles found" card on the video. Waits a moment first, so the
// pieces of a streaming playlist are recognised as such and never offered.
// If the page isn't ready for it yet (right after a reload a busy site can
// take seconds before the page script runs), it tries again for a while; the
// page script also asks for recent finds when it starts ('recent-found').
function offer(tabId, id, attempt = 0) {
  setTimeout(async () => {
    const t = await getTab(tabId);
    const item = visibleItems(t).find((i) => i.id === id);
    if (!item) return;
    const msg = { type: 'subs-found', item: foundItem(item) };
    // The frame that loaded the file usually holds the player; otherwise try them all.
    let res = await chrome.tabs.sendMessage(tabId, msg, { frameId: item.frameId || 0 }).catch(() => null);
    if (!res || !res.shown) res = await chrome.tabs.sendMessage(tabId, msg).catch(() => null);
    if ((!res || !res.shown) && attempt < 15) offer(tabId, id, attempt + 1);
  }, attempt ? 1000 : 1500);
}

// The page script hears that the stream lists subtitles the player hasn't loaded:
// in automatic mode it asks for the best one ('listed-track') once the video plays.
// The frame that read the stream may still be starting, so it is told again until
// it answers; the others once, in case the player is in one of them.
function tellListed(tabId, frameId, attempt = 0) {
  setTimeout(async () => {
    const msg = { type: 'subs-listed' };
    if (!attempt) chrome.tabs.sendMessage(tabId, msg).catch(() => {});
    const heard = await chrome.tabs.sendMessage(tabId, msg, { frameId: frameId || 0 }).catch(() => null);
    if (!heard && attempt < 15) tellListed(tabId, frameId, attempt + 1);
  }, 1000);
}

// The track to show by itself out of those the playing video's stream lists, or
// null. `dur`: the video's length in seconds. It tells the video's own stream
// from an ad's or a trailer's, whose subtitles the tab may list too. In the
// language spoken, if the stream says which; else in yours, in English, or the
// first. { own: true } when yours is spoken (or may be: one of several sounds,
// and it isn't known which one plays), or when it's live: nothing to show.
// Deaf or hard of hearing: yours is shown too.
async function listedTrack(tabId, dur, reddit) {
  const t = await getTab(tabId);
  const items = visibleItems(t).filter((i) => !reddit || SubLib.redditId(i.url) === reddit);
  // The player loads its own: see offer(). One that came a while ago and still shows nothing didn't work.
  if (items.some((i) => (i.kind === 'file' || i.segments) && Date.now() - (i.loadedAt || i.time) < 10000)) return null;
  const to = (await SubSettings.loadTranslation()).translateTo;
  const { forDeaf } = await SubSettings.load();
  const sdh = forDeaf ? 0.5 : -0.5;
  const same = (a, b) => !!a && (SubLib.langMatch(a, b) || SubLib.langMatch(b, a)) > 0;
  const listed = items.filter((i) => i.from && !i.forced && !/forced/i.test(i.name || '')).reverse(); // as the stream lists them
  for (const from of [...new Set(listed.map((i) => i.from))].reverse()) { // the newest stream first
    const tracks = listed.filter((i) => i.from === from);
    const { audio, live, seconds } = tracks[0].sound;
    const played = audio.filter((a) => a.url && t.seen.includes(a.url)).sort((a, b) => t.seen.indexOf(b.url) - t.seen.indexOf(a.url)).slice(0, 1);
    const main = audio.filter((a) => a.main);
    const heard = played.length ? played : main.length ? main : audio;
    const spoken = heard.length && heard.every((a) => same(a.lang, heard[0].lang)) ? heard[0].lang.split('-')[0] : '';
    const score = (i) => (same(i.lang, spoken) ? 8 : same(i.lang, to) ? 6 : same(i.lang, 'en') ? 4 : 2) + (i.cc ? sdh : 0);
    const item = tracks.reduce((a, b) => (score(b) > score(a) ? b : a));
    let length = seconds, onAir = live;
    if (item.kind === 'hls') {
      const text = await fetchText(item.url, tabId, item.frameId).catch(() => '');
      if (!text.includes('#EXTINF')) continue;
      onAir = !/#EXT-X-ENDLIST|PLAYLIST-TYPE:VOD/.test(text);
      length = text.split('#EXTINF:').slice(1).reduce((sum, x) => sum + (parseFloat(x) || 0), 0);
    }
    // Subtitles may end a while before the video does.
    if (!onAir && !(length > dur * 0.8 - 15 && length < dur * 1.05 + 15)) continue;
    if (onAir || (!forDeaf && heard.some((a) => same(a.lang, to)))) return { own: true };
    return Object.assign(foundItem(item), { listed: true });
  }
  return null;
}

// yt: the YouTube video the captions belong to (content.js finds its translation from last time with it).
// file: the name it gets once loaded (content.js recognises subtitles already on screen by it).
// asr: YouTube's automatic captions (speech recognition), never put on the video by themselves.
const foundItem = (item) => ({ id: item.id, lang: item.lang || '', name: item.name || stripQuery(item.url).split('/').pop(), yt: item.yt || '', file: fileName(item), asr: !!item.asr, t: item.loadedAt || item.time || 0 });
const FOUND_FRESH_MS = 60000;

// ---------- the site's own subtitles in your language ----------

// Streaming sites often have subtitles in the language you want, just not the
// ones you turned on. The best fit among what this tab's player listed:
// Netflix's manifest, YouTube's caption list (only ones written by people),
// HLS playlists (Disney+ and others), DASH manifests (HBO Max and others) and
// Prime Video's list of subtitle files. Forced subtitles (only the foreign
// bits) and captions for the deaf come last or not at all, unless you said you
// are deaf or hard of hearing: then captions for the deaf (SDH, with [music]
// and who is speaking) come first.
// anySdh: only captions for the deaf, in any language: yours first, then
// English (the one they most often come in), then any other, for translating
// them when there are none in yours. The reply says their language and cc.
async function nativeTrack(tabId, pageUrl, lang, anySdh) {
  if (!lang || lang === 'orig') return { ok: false };
  const t = await getTab(tabId);
  const sdh = (await SubSettings.load()).forDeaf ? 1 : -1;
  // How well a track fits: the language first, then captions for the deaf
  // a step down (or up, with sdh 1). Another language never fits.
  const fit = anySdh
    ? (l, cc) => (!cc ? 0 : SubLib.langMatch(l, lang) ? 6 : SubLib.langMatch(l, 'en') ? 4 : 2)
    : (l, cc) => { const m = SubLib.langMatch(l, lang); return m ? m * 2 + (cc ? sdh : 0) : 0; };
  const best = (list, score) => list.map((x) => [x, score(x)]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])[0];
  let hitLang = '', hitCc = false; // of the track chosen, for the reply
  const pick = (hit, l, cc) => { if (hit) { hitLang = l; hitCc = !!cc; } return hit; };
  // A track called just "zh" can be in either Chinese: the text tells, and the other one is no fit.
  const fits = (cues, code) => anySdh || lang === '*' || SubLib.langMatch(SubLib.zhCode(code, cues.map((c) => c.text).join('\n')), lang) > 0;
  const finish = (cues, name, site) => (cues && cues.length && fits(cues, hitLang) ? { ok: true, text: SubLib.toVTT(cues), name, site, lang: hitLang, cc: hitCc } : { ok: false });

  const nf = NETFLIX_PAGE.exec(pageUrl || '');
  if (nf && t.netflix && t.netflix.length) {
    const m = t.netflix.find((x) => x.movieId === nf[1]) || t.netflix[0];
    const hit = best(m.tracks, (tr) => (tr.forced ? 0 : fit(tr.lang, tr.cc)));
    if (pick(hit, hit && hit[0].lang, hit && hit[0].cc)) {
      for (const url of hit[0].urls) {
        try {
          const text = SubLib.decode(await fetchBytes(url, tabId, 0), 'utf-8').text;
          return finish(SubLib.parse(text), 'netflix-' + m.movieId + '.' + hit[0].lang + '.vtt', 'Netflix');
        } catch (e) { /* the next address */ }
      }
    }
    return { ok: false };
  }

  // Prime Video: TTML files from the list the player got (prime-hook.js).
  if (PRIME_PAGE.test(pageUrl || '') && t.site && t.site.tracks.length) {
    const hit = best(t.site.tracks, (tr) => (tr.forced ? 0 : fit(tr.lang, tr.cc)));
    if (!pick(hit, hit && hit[0].lang, hit && hit[0].cc)) return { ok: false };
    for (const url of hit[0].urls) {
      try {
        const text = SubLib.decode(await fetchBytes(url, tabId, 0), 'utf-8').text;
        const name = ('primevideo-' + (t.site.id || 'title') + '.' + hit[0].lang).replace(/[^\w.\-]+/g, '_') + '.vtt';
        return finish(SubLib.parse(text), name, 'Prime Video');
      } catch (e) { /* the next address */ }
    }
    return { ok: false };
  }

  // YouTube: the player's own caption address with another language in it
  // (only the player can get a working address, see youtube-hook.js).
  // (YouTube doesn't say which captions are for the deaf.)
  const yt = !anySdh && t.items.find((i) => i.yt && i.tracks && !/[?&]tlang=/.test(i.url));
  if (yt) {
    // '*': any written by people, the language of the ones loaded first.
    const hit = best(yt.tracks, (tr) => (tr.asr ? 0 : lang === '*' ? (SubLib.langMatch(tr.lang, yt.lang) ? 2 : 1) : SubLib.langMatch(tr.lang, lang)));
    if (!pick(hit, hit && hit[0].lang)) return { ok: false };
    const u = new URL(yt.url);
    u.searchParams.set('lang', hit[0].lang);
    for (const k of ['kind', 'tlang', 'name', 'variant']) u.searchParams.delete(k);
    const text = SubLib.decode(await fetchBytes(u.href, tabId, yt.frameId), 'utf-8').text;
    const name = ('youtube-' + yt.yt + '.' + hit[0].lang).replace(/[^\w.\-]+/g, '_'); // named like fileName() names YouTube's
    return finish(SubLib.parseYouTube(text), name, 'YouTube');
  }

  // HLS and DASH (HBO Max) tracks the network watcher found; captions for the deaf come second (or first, see sdh).
  const hls = best(visibleItems(t).filter((i) => (i.kind === 'hls' || i.kind === 'dash') && !i.forced && i.lang),
    (i) => fit(i.lang, i.cc));
  if (pick(hls, hls && hls[0].lang, hls && hls[0].cc)) {
    const { cues } = await loadItem(tabId, hls[0]);
    const host = new URL(pageUrl || hls[0].url).hostname.replace(/^www\./, '');
    return finish(cues, fileName(hls[0]) + '.vtt', SITE_NAMES[host] || host);
  }
  return { ok: false };
}

// The languages of the site's own subtitles that nativeTrack can bring, as the site
// lists them: for "more languages" on the card over the video.
async function siteLangs(tabId, pageUrl) {
  const t = await getTab(tabId);
  const nf = NETFLIX_PAGE.exec(pageUrl || '');
  const yt = t.items.find((i) => i.yt && i.tracks && !/[?&]tlang=/.test(i.url));
  const list = nf && t.netflix && t.netflix.length ? (t.netflix.find((x) => x.movieId === nf[1]) || t.netflix[0]).tracks
    : PRIME_PAGE.test(pageUrl || '') && t.site ? t.site.tracks
      : yt ? yt.tracks.filter((x) => !x.asr)
        : visibleItems(t).filter((i) => i.kind === 'hls' || i.kind === 'dash').reverse();
  return [...new Set(list.filter((x) => x.lang && !x.forced).map((x) => x.lang))];
}

// ---------- translation queue ----------

// The queue page (batch.html) translates files one after another in its own
// tab, and only while that tab is open.
async function queueTab() {
  const open = await chrome.runtime.getContexts({ contextTypes: ['TAB'] });
  return open.find((c) => new URL(c.documentUrl).pathname === '/batch.html') || null;
}

// A tab's subtitles join the queue (batch.js takes them from storage), which
// remembers the page: its Play button brings you back there with the
// translation on the video. The queue tab opens behind this one if needed.
// source: the file's own name; YouTube's ("youtube-…") keep the CC button working after Play.
// short: a transcript that ended long before the video ("0:56 / 17:21"), shown after the title.
// show: nobody has the video open, so the translation waits on its page (batch.js).
async function addToQueue({ lines, lang, title, fileName, notify, spoken, audio, page, short, dur, show }, tabId) {
  if (!Array.isArray(lines) || !lines.length) throw new Error(tr('No subtitle lines found.'));
  const tab = await chrome.tabs.get(tabId);
  title = title || tab.title || '';
  // Sites like Prima name every episode's file the same: the episode names the translation.
  const name = (title.replace(/\s*:\s*/g, ' - ').replace(/[\\/*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()
    || String(fileName || 'subtitles').replace(SubLib.SUB_FILE, '')) + '.srt';
  if (short) title += ' (' + short + ')';
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  await chrome.storage.local.set({ ['queue:' + id]: { id, name, source: fileName || '', lang, lines, out: [], chunks: [],
    status: 'waiting', error: '', model: '', added: Date.now(), page: page || tab.url, title, ...(notify ? { notify: true } : {}), ...(spoken ? { spoken } : {}), ...(audio ? { audio: true } : {}), ...(dur > 0 ? { dur } : {}), ...(show ? { show: true } : {}) } });
  if (!(await queueTab())) await chrome.tabs.create({ url: chrome.runtime.getURL('batch.html'), active: false });
}

// review: a saved transcript's key, whose removed lines the page opens and scrolls to.
async function openQueue(review) {
  const c = await queueTab();
  const url = chrome.runtime.getURL('batch.html') + (review ? '#review=' + encodeURIComponent(review) : '');
  if (!c) return chrome.tabs.create({ url });
  // Only the address's #part changes: the page stays (and keeps running the queue).
  await chrome.tabs.update(c.tabId, review ? { active: true, url } : { active: true });
  await chrome.windows.update(c.windowId, { focused: true });
}

// ---------- network watching ----------

const VTT_URL = /\.(web)?vtt$/i;
const SRT_URL = /\.srt$/i;
const ASS_URL = /\.(ass|ssa)$/i; // Bilibili and anime sites
const M3U8_URL = /\.m3u8$/i;
const MPD_URL = /\.mpd$/i;
// Seek-bar preview pictures come as WebVTT too (Mux "storyboard.vtt", JW Player "thumbnails.vtt").
const PICTURES_URL = /(storyboard|thumbnails?|thumbs)[^/]*\.(web)?vtt$/i;
// So do chapter titles ("chapters.vtt", "chapters-en.vtt", "chapter.vtt"). Only a file name that
// starts with "chapters" counts, so "chapter-3.en.vtt" or "Book chapters.vtt" stay subtitles.
const CHAPTERS_URL = /\/chapter(s([-_.][^/]*)?)?\.(web)?vtt$/i;
// Bilibili's JSON subtitles (see SubLib.parseBilibili): bilibili.com keeps them on
// hdslb.com (".../bfs/subtitle/….json", AI ones ".../bfs/ai_subtitle/prod/…" without
// an ending), bilibili.tv on bstarstatic.com (".../ogv/subtitle/….json").
const BILI_SUB_URL = /^https:\/\/[^/]+\.(hdslb\.com|bstarstatic\.com)\/[^?#]*\/(ai_)?subtitles?\//i;

// Sites the user turned the extension off on: nothing is collected there.
let offSites = [];
SubSettings.loadOffSites().then((l) => { offSites = l; });
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.offSites) offSites = changes.offSites.newValue || [];
});
async function tabIsOff(tabId) {
  if (!offSites.length) return false;
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  return !!tab && SubSettings.isOff(offSites, SubSettings.siteOf(tab.url || tab.pendingUrl || ''));
}

chrome.webRequest.onCompleted.addListener((d) => {
  if (d.tabId < 0 || d.statusCode >= 400) return; // tabId -1 = our own fetches
  const path = stripQuery(d.url);
  const header = (d.responseHeaders || []).find((h) => h.name.toLowerCase() === 'content-type');
  const ctype = header ? String(header.value).toLowerCase() : '';
  if (YT_CAPTIONS.test(d.url)) {
    // Handled by youtube-hook.js: a second download of these comes back empty.
  } else if (PICTURES_URL.test(path) || CHAPTERS_URL.test(path)) {
    // Not subtitles: see PICTURES_URL and CHAPTERS_URL.
  } else if (VTT_URL.test(path) || ctype.includes('text/vtt') || SRT_URL.test(path) || ctype.includes('x-subrip') || ASS_URL.test(path) || /x-(ssa|ass)\b/.test(ctype)) {
    addItem(d.tabId, { kind: 'file', url: d.url, frameId: d.frameId, ...guessed(d.url) });
  } else if (BILI_SUB_URL.test(d.url) && !/image|video|audio/.test(ctype)) {
    addItem(d.tabId, { kind: 'file', url: d.url, frameId: d.frameId, ...guessed(d.url) });
  } else if (M3U8_URL.test(path) || ctype.includes('mpegurl')) {
    inspectPlaylist(d.tabId, d.frameId, d.url);
  } else if (MPD_URL.test(path) || ctype.includes('dash+xml')) {
    inspectManifest(d.tabId, d.frameId, d.url);
  } else {
    const ttml = SubLib.ttmlHint(d.url, ctype);
    if (ttml === 'sure') addItem(d.tabId, { kind: 'file', url: d.url, frameId: d.frameId, ...guessed(d.url) });
    else if (ttml === 'check') inspectXml(d.tabId, d.frameId, d.url);
  }
}, { urls: ['<all_urls>'], types: ['xmlhttprequest', 'media', 'other'] }, ['responseHeaders']);

// A new page in the tab starts a fresh list.
chrome.webRequest.onBeforeRequest.addListener((d) => {
  if (d.tabId < 0) return;
  clearTab(d.tabId);
  dropFrames(d.tabId);
  dropOldSeconds();
}, { urls: ['<all_urls>'], types: ['main_frame'] });

// A new address without a new page (history.pushState): see checkPage.
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.url) checkPage(tabId, change.url);
});

// The second language of dual subtitles is saved with a page (content.js) for
// a day after it was last saved. Checked at most once an hour, on the next page
// opened; a page that comes back after that doesn't use it either way.
const SECOND_KEEP = 24 * 3600 * 1000;
async function dropOldSeconds() {
  try {
    const { secondsCheckedAt } = await chrome.storage.session.get('secondsCheckedAt');
    if (Date.now() - (secondsCheckedAt || 0) < 3600 * 1000) return;
    await chrome.storage.session.set({ secondsCheckedAt: Date.now() });
    const all = await chrome.storage.local.get(null);
    const old = {};
    for (const [k, r] of Object.entries(all)) {
      if (k.startsWith('mem:') && r && r.second && !(Date.now() - r.second.t < SECOND_KEEP)) { delete r.second; old[k] = r; }
    }
    if (Object.keys(old).length) await chrome.storage.local.set(old);
  } catch (e) { /* next page tries again */ }
}

chrome.tabs.onRemoved.addListener((tabId) => {
  tabs.delete(tabId);
  chrome.storage.session.remove('cap:' + tabId).catch(() => {});
  dropFrames(tabId);
});

// ---------- HLS playlists ----------

const { parseAttrs, segmentUrls } = SubLib;

async function inspectPlaylist(tabId, frameId, url) {
  if (await tabIsOff(tabId)) return;
  const t = await getTab(tabId);
  const key = stripQuery(url);
  if (t.seen.includes(key)) return;
  t.seen.push(key);
  if (t.seen.length > 300) t.seen.splice(0, 100);
  let text;
  try {
    text = await fetchText(url, tabId, frameId);
  } catch (e) { return; }
  if (!text.startsWith('#EXTM3U')) return;
  // Master playlist: lists the subtitle tracks even before they are switched on.
  const listed = SubLib.subtitleTracks(text, url);
  const sound = SubLib.soundInfo(text, url);
  if (sound.audio.length) t.audio = spokenLangs(sound);
  for (const track of listed) addItem(tabId, Object.assign({ kind: 'hls', frameId, from: key, sound }, track));
  if (listed.length) tellListed(tabId, frameId);
  // Media playlist whose pieces are WebVTT files.
  if (text.includes('#EXTINF')) {
    const segs = segmentUrls(text, url);
    if (segs.length && segs.every((s) => VTT_URL.test(stripQuery(s)))) {
      const first = stripQuery(segs[0]);
      addItem(tabId, {
        kind: 'hls', url, frameId, ...guessed(url), segments: segs.length,
        segmentPrefix: first.slice(0, first.lastIndexOf('/') + 1),
      });
    }
  }
}

// ---------- DASH manifests ----------

// HBO Max and other DASH players: the manifest lists every subtitle language.
// Each one becomes an item whose address points at the manifest (`mpd`) plus
// its own name, so the list keeps them apart; loadItem reads the manifest again.
async function inspectManifest(tabId, frameId, url) {
  if (await tabIsOff(tabId)) return;
  const t = await getTab(tabId);
  const key = stripQuery(url);
  if (t.seen.includes(key)) return;
  t.seen.push(key);
  if (t.seen.length > 300) t.seen.splice(0, 100);
  let text;
  try {
    text = await fetchText(url, tabId, frameId);
  } catch (e) { return; }
  const listed = SubLib.dashTracks(text, url);
  const sound = SubLib.soundInfo(text, url);
  t.audio = spokenLangs(sound);
  if (listed.length) tellListed(tabId, frameId);
  for (const track of listed) {
    const item = { kind: 'dash', url: dashItemUrl(url, track), mpd: url, track: track.key, frameId, from: key, sound,
      lang: track.lang, name: track.name, forced: track.forced, cc: track.cc };
    if (track.parts) {
      // What all its pieces' addresses start with ("…/t/vi/" or "…/sub-vi-00").
      item.segmentPrefix = samePrefix(stripQuery(track.parts[0]), stripQuery(track.parts[1] || track.parts[0]));
      item.pieces = track.parts.length;
    }
    addItem(tabId, item);
  }
}
// The languages a stream's sound comes in, or [] when any of them isn't named.
function spokenLangs({ audio }) {
  return audio.every((a) => a.lang) ? [...new Set(audio.map((a) => a.lang))] : [];
}
function samePrefix(a, b) {
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return a.slice(0, n);
}
const dashItemUrl = (mpd, tr) => stripQuery(mpd).replace(/\.mpd$/i, '') + '/subtitles-' + (tr.lang || 'x') + '-' + tr.key.replace(/[^\w.-]+/g, '_');

async function loadDash(tabId, item, onProgress) {
  const text = await fetchText(item.mpd, tabId, item.frameId);
  const track = SubLib.dashTracks(text, item.mpd).find((x) => x.key === item.track);
  if (!track) throw new Error(tr('No subtitle track in this playlist.'));
  if (track.file) {
    const cues = SubLib.parse(SubLib.decode(await fetchBytes(track.file, tabId, item.frameId), 'auto').text);
    return { bytes: new TextEncoder().encode(SubLib.toVTT(cues)), cues };
  }
  const texts = await mapLimit(track.parts, PIECES_AT_ONCE, (s) => fetchText(s, tabId, item.frameId, 'low'), onProgress);
  const cues = SubLib.stitchSegments(texts);
  if (!cues.length) throw new Error(tr('The pieces are not plain WebVTT text.'));
  return { bytes: new TextEncoder().encode(SubLib.toVTT(cues)), cues };
}

// XML with a subtitle word in its address: it only counts if it really is TTML.
async function inspectXml(tabId, frameId, url) {
  if (await tabIsOff(tabId)) return;
  const t = await getTab(tabId);
  const key = stripQuery(url);
  if (t.seen.includes(key)) return;
  t.seen.push(key);
  if (t.seen.length > 300) t.seen.splice(0, 100);
  let text;
  try {
    text = SubLib.decode(await fetchBytes(url, tabId, frameId), 'auto').text;
  } catch (e) { return; }
  const cues = SubLib.parseTTML(text);
  if (cues && cues.length) addItem(tabId, { kind: 'file', url, frameId, ...(guessLanguage(url) ? guessed(url) : { lang: SubLib.headerLanguage(text) }) });
}

// ---------- downloading ----------

// Download from the worker first; if the site refuses (cookies, CORS),
// ask the content script in the frame that loaded it to fetch from inside the page.
// priority 'low': pieces of a long track, so that everything else asked of the same server
// (the popup's list of languages) goes before the hundreds still waiting.
async function fetchBytes(url, tabId, frameId, priority = 'auto') {
  try {
    const r = await fetch(url, { credentials: 'include', priority });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const bytes = new Uint8Array(await r.arrayBuffer());
    // Some sites (YouTube) answer an outside request with an empty file.
    if (!bytes.length) throw new Error(tr('Empty file'));
    return bytes;
  } catch (e) {
    const res = await chrome.tabs.sendMessage(tabId, { type: 'fetch-url', url }, { frameId: frameId || 0 }).catch(() => null);
    if (res && res.ok) return SubLib.base64ToBytes(res.b64);
    throw new Error(tr('Could not download: {error}', { error: res && res.error ? res.error : e.message }));
  }
}

async function fetchText(url, tabId, frameId, priority) {
  return SubLib.decode(await fetchBytes(url, tabId, frameId, priority), 'utf-8').text;
}

// Small text files, and a long video has hundreds (Apple's: one for every 6 seconds).
const PIECES_AT_ONCE = 16;
async function mapLimit(list, limit, fn, onProgress) {
  const out = new Array(list.length);
  let next = 0, done = 0;
  async function worker() {
    while (next < list.length) {
      const i = next++;
      out[i] = await fn(list[i], i);
      if (onProgress) onProgress(++done, list.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  return out;
}

// Hundreds of pieces can take most of a minute (Apple's server hands out six at a
// time). So the video, a download and the popup asking for the same track share one
// load, and the last few finished ones are kept.
const LOADS_KEPT = 3;
const loads = new Map(); // item id -> { answer, heard: the onProgress of everyone waiting }
function loadItem(tabId, item, onProgress) {
  if (item.kind !== 'hls' && item.kind !== 'dash') return readItem(tabId, item);
  let load = loads.get(item.id);
  if (!load) {
    load = { heard: new Set() };
    loads.set(item.id, load);
    load.answer = readItem(tabId, item, (done, total) => load.heard.forEach((f) => f(done, total)));
    load.answer.then((r) => {
      load.whole = !!r.whole;
      if (!load.whole) loads.delete(item.id); // a live stream's list grows: read again next time
      const kept = [...loads].filter(([, l]) => l.whole);
      kept.slice(0, -LOADS_KEPT).forEach(([id]) => loads.delete(id));
    }, () => loads.delete(item.id));
  }
  if (onProgress) load.heard.add(onProgress);
  return load.answer.then(async (r) => {
    // Before the lines themselves get there.
    if (r.ads) await chrome.tabs.sendMessage(tabId, { type: 'stream-ads', ads: r.ads }).catch(() => {});
    return r;
  });
}

// Subtitles brought back from last time are on the video before the stream's own are read:
// its ads are looked up then. Only the playlist is read, unless it has cuts in it.
async function findAds(tabId, id) {
  const item = (await getTab(tabId)).items.find((i) => i.id === id);
  if (!item || item.kind !== 'hls') return;
  if (/^#EXT-X-DISCONTINUITY\s*$/m.test(await fetchText(item.url, tabId, item.frameId))) await loadItem(tabId, item);
}

// Tells whoever asked for a track (a page or the popup) how much of it is here, in whole percents.
function tellProgress(msg, sender) {
  let last = 0;
  return (done, total) => {
    const pct = Math.floor(done / total * 100);
    if (pct === last || done === total) return; // all of it: the answer itself follows
    last = pct;
    const news = { type: 'item-progress', id: msg.id, pct };
    (sender.tab && msg.tabId == null ? chrome.tabs.sendMessage(sender.tab.id, news, { frameId: sender.frameId || 0 }) : chrome.runtime.sendMessage(news)).catch(() => {});
  };
}

// Returns { bytes, cues } for an item. HLS playlists are stitched into one file
// (whole: a finished one, nothing will be added to it).
async function readItem(tabId, item, onProgress) {
  if (item.kind === 'dash') return loadDash(tabId, item, onProgress);
  if (item.kind !== 'hls') {
    const bytes = item.body ? new TextEncoder().encode(item.body) : await fetchBytes(item.url, tabId, item.frameId);
    const text = SubLib.decode(bytes, 'auto').text;
    const cues = SubLib.parse(text);
    if (!item.lang) item.lang = SubLib.headerLanguage(text);
    await checkGuess(item, cues);
    // YouTube's own format and TTML become WebVTT, so everything after this sees a normal file.
    if (item.yt || SubLib.isTTML(text)) return { bytes: new TextEncoder().encode(SubLib.toVTT(cues)), cues };
    return { bytes, cues };
  }
  let url = item.url;
  let text = await fetchText(url, tabId, item.frameId);
  if (!text.includes('#EXTINF')) {
    // A master playlist slipped through: follow its first subtitle track.
    const line = text.split(/\r?\n/).find((l) => l.startsWith('#EXT-X-MEDIA:') && /TYPE=SUBTITLES/.test(l));
    if (!line) throw new Error(tr('No subtitle track in this playlist.'));
    url = new URL(parseAttrs(line.slice(13)).URI, url).href;
    text = await fetchText(url, tabId, item.frameId);
  }
  const segs = segmentUrls(text, url);
  if (!segs.length) throw new Error(tr('The subtitle playlist is empty.'));
  // Pieces the page itself has to download (fetchBytes) aren't new finds.
  if (!item.segmentPrefix) item.segmentPrefix = samePrefix(stripQuery(segs[0]), stripQuery(segs[segs.length - 1]));
  const texts = await mapLimit(segs, PIECES_AT_ONCE, (s) => fetchText(s, tabId, item.frameId, 'low'), onProgress);
  const whole = /#EXT-X-ENDLIST|PLAYLIST-TYPE:VOD/.test(text);
  const found = whole ? SubLib.streamAds(text, texts) : null;
  const cues = SubLib.stitchSegments(found ? texts.filter((x, i) => found.content[i]) : texts);
  if (!cues.length) throw new Error(tr('The pieces are not plain WebVTT text.'));
  await checkGuess(item, cues);
  // The lines keep the film's own time (saved and shared translations fit any ads): the page counts the ads.
  const ads = found ? { list: found.ads, total: found.total } : null;
  return { bytes: new TextEncoder().encode(SubLib.toVTT(cues)), cues, whole, ads };
}

function fileName(item) {
  if (item.yt) return ('youtube-' + item.yt + (item.lang ? '.' + item.lang : '')).replace(/[^\w.\-]+/g, '_');
  const reddit = SubLib.redditId(item.url); // its files have the same name for every video
  const base = (reddit ? 'reddit-' + reddit + '.' : '') + stripQuery(item.url).split('/').pop().replace(SubLib.SUB_FILE, '').replace(/\.(m3u8|json)$/i, '') || 'subtitles';
  return (base + (item.lang && !base.includes(item.lang) ? '.' + item.lang : '')).replace(/[^\w.\-]+/g, '_');
}

// Where "Translate" sends you after downloading. The file still has to be
// uploaded there by hand: one website can't hand a file to another.
const TRANSLATOR_URL = 'https://translate-subtitles.com/en';

// ---------- translation ----------

// Google Translate's free web endpoint (the one its own widgets use, no key).
// One `q` per subtitle line comes back as one result per line, so timing stays
// line for line. Lines go as HTML so <i>/<b> and line breaks survive.
const GOOGLE_URL = 'https://translate.googleapis.com/translate_a/t?client=gtx&format=html';
const BATCH_CHARS = 4000;

// ---------- shared improved subtitles ----------

async function shareBase() {
  const { shareUrl } = await chrome.storage.local.get('shareUrl');
  return (shareUrl || SubSettings.SHARE_URL).replace(/\/$/, '');
}
async function shareCall(path, body) {
  const owner = await SubSettings.shareOwner();
  const res = await fetch((await shareBase()) + path, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(Object.assign({ owner }, body)), signal: AbortSignal.timeout(15000) });
  const data = await res.json().catch(() => ({}));
  return res.ok ? data : Object.assign({ ok: false }, data);
}
// The newest shared copy of these original lines in `lang`, with its .srt, or
// null. Only the first 5 characters of the fingerprint leave the computer:
// the answer lists every copy starting with them, and the right one is picked here.
async function shareFind(src, lang) {
  const { shareFind: on } = await chrome.storage.local.get('shareFind');
  if (!SubSettings.SHARING || on === false || !/^[0-9a-f]{64}$/.test(src || '')) return null;
  const base = await shareBase();
  const q = new URLSearchParams({ p: src.slice(0, 5), lang });
  const found = await fetch(base + '/find?' + q, { signal: AbortSignal.timeout(4000) }).then((r) => (r.ok ? r.json() : null));
  const item = found && (found.items || []).find((i) => i.src === src);
  if (!item) return null;
  const got = await fetch(base + '/get?id=' + item.id, { signal: AbortSignal.timeout(8000) }).then((r) => (r.ok ? r.json() : null));
  return got && got.srt ? { item, srt: got.srt } : null;
}
// Your finished improvement, once you said yes to sharing.
async function shareSend(job) {
  const { shareMine } = await chrome.storage.local.get('shareMine');
  if (!SubSettings.SHARING || !shareMine || !job) return { ok: false, error: 'off' };
  const r = await shareCall('/share', { src: job.src, lang: job.lang, model: job.model, lines: job.lines, ms: job.ms, srt: job.srt });
  // A copy sent again with a line fixed by hand (content.js shareFix) replaces it: not one more.
  if (r && r.ok && !job.again) {
    const { shareCount } = await chrome.storage.local.get('shareCount');
    await chrome.storage.local.set({ shareCount: (shareCount || 0) + 1 });
  }
  return r;
}

// Why a translation or the AI failed, as a short code for the problem report (content.js failLabel):
// the message itself can quote the server, so it never goes out.
// said: the server's own words, for the popup and the queue; the card over the video shows only the plain part.
const fail = (code, message, said) => Object.assign(new Error(message + (said ? ' ' + said : '')), { fail: code, plain: message });
const failOf = (e) => e.fail || (e.unreachable ? 'unreachable' : e.name === 'TimeoutError' ? 'timeout'
  : e instanceof TypeError && /fetch|network/i.test(e.message) ? 'offline' : 'other');

async function translateBatch(lines, to, from = 'auto') {
  const body = new URLSearchParams();
  for (const l of lines) body.append('q', SubLib.unshout(l));
  let r;
  // Google now and then answers one request with a 502 or drops it, and the same text goes
  // through a moment later: asked up to three times, so one bad answer doesn't lose the whole video.
  for (const wait of [1000, 3000, 0]) {
    let err = null;
    // A request that never answers would leave the translation waiting forever.
    try { r = await fetch(GOOGLE_URL + '&sl=' + encodeURIComponent(from) + '&tl=' + encodeURIComponent(to), { method: 'POST', body, signal: AbortSignal.timeout(30000) }); }
    catch (e) { err = e; }
    if (wait && (err ? err.name !== 'TimeoutError' : r.status >= 500)) { await sleep(wait); continue; }
    if (err) throw fail(err.name === 'TimeoutError' ? 'timeout' : 'offline', tr('Can’t reach Google Translate. Check your internet connection.'));
    break;
  }
  if (r.status === 429) throw fail('limit', tr('Google Translate says "too many requests". Wait a few minutes and try again.'));
  if (r.status >= 500) throw fail('http-' + r.status, tr('Google Translate has a problem right now. Try again in a moment.'));
  if (!r.ok) throw fail('http-' + r.status, tr('Google Translate answered HTTP {status}.', { status: r.status }));
  const data = await r.json();
  if (!Array.isArray(data) || data.length !== lines.length) throw fail('no-lines', tr('Google Translate sent back something unexpected.'));
  // With sl=auto each result is [text, detected language]; a single line can come back bare.
  return data.map((d) => (Array.isArray(d) ? d : [d, '']));
}

// Google guesses the language of every line on its own, and a short one often wrong
// (Spanish "Once." stayed "Once." instead of "Eleven."). Short lines it took for
// another language than the rest are asked again with the file's language. Longer
// ones are left alone: there the guess is good, and they may really be in another one.
const SHORT_WORDS = 4;
async function redoShort(texts, pairs, to, lang, votes) {
  const known = Object.values(votes).reduce((a, b) => a + b, 0);
  // Too little text, or a file that mixes languages: no telling which one is right.
  if (!lang || known < 150 || votes[lang] < known / 2 || SubLib.langMatch(lang, to)) return;
  const again = [];
  pairs.forEach(([, l], i) => {
    const plain = texts[i].replace(/<[^>]*>/g, ' ').trim();
    if (l && l !== lang && /\p{L}/u.test(plain) && plain.split(/\s+/).length <= SHORT_WORDS) again.push(i);
  });
  for (let k = 0; k < again.length; k += 120) {
    const part = again.slice(k, k + 120);
    // Not worth failing the whole translation for: the first answer stays.
    const res = await translateBatch(part.map((i) => texts[i]), to, lang).catch(() => null);
    if (!res) return;
    part.forEach((i, j) => { if (res[j][0]) pairs[i] = [res[j][0], lang]; });
  }
}

// onProgress(done, total) after each batch, in lines: the card over the video shows how far it got.
async function translateTexts(texts, to, onProgress) {
  const batches = [];
  let cur = [], size = 0;
  for (const t of texts) {
    if (cur.length && (size + t.length > BATCH_CHARS || cur.length >= 120)) { batches.push(cur); cur = []; size = 0; }
    cur.push(t);
    size += t.length;
  }
  if (cur.length) batches.push(cur);
  // Two requests at a time: fast for a full film, gentle enough not to get blocked.
  const out = new Array(batches.length);
  let next = 0, done = 0;
  const worker = async () => {
    while (next < batches.length) {
      const i = next++;
      out[i] = await translateBatch(batches[i], to);
      done += batches[i].length;
      if (onProgress) onProgress(done, texts.length);
    }
  };
  await Promise.all([worker(), worker()]);
  // The language most of the text was detected as names the original (for the dual subtitles switch).
  const pairs = out.flat(), votes = {};
  // By length: the guess is good for long lines, and many short ones mustn't outvote them.
  pairs.forEach(([, lang], i) => { if (lang) votes[lang] = (votes[lang] || 0) + texts[i].length; });
  const detected = Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0] || '';
  await redoShort(texts, pairs, to, detected, votes);
  return { texts: pairs.map((p) => p[0]), detected };
}

// ---------- AI translation (Gemini, Claude, OpenAI or a local model) ----------

// OpenAI, Gemini, Ollama and LM Studio speak the OpenAI-style chat API (Gemini
// through Google's compatibility endpoint); Claude gets the same request turned
// into its own Messages API in aiChat. The page sends small chunks (Google's
// version is already on screen) and swaps in each one as it comes back.
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/openai';
const CLAUDE_BASE = 'https://api.anthropic.com/v1';
const OPENAI_BASE = 'https://api.openai.com/v1';

async function aiConfig() {
  const p = await SubSettings.loadTranslation();
  if (p.translator === 'gemini') {
    if (!p.geminiKey) throw fail('no-key', tr('Add your Gemini API key in the extension popup.'));
    return { kind: 'gemini', base: GEMINI_BASE, key: p.geminiKey, model: /omni/.test(p.geminiModel) ? '' : p.geminiModel }; // Omni makes video: an old default, not a choice
  }
  if (p.translator === 'claude') {
    if (!p.claudeKey) throw fail('no-key', tr('Add your Claude API key in the extension popup.'));
    return { kind: 'claude', base: CLAUDE_BASE, key: p.claudeKey, model: p.claudeModel };
  }
  if (p.translator === 'openai') {
    if (!p.openaiKey) throw fail('no-key', tr('Add your OpenAI API key in the extension popup.'));
    return { kind: 'openai', base: OPENAI_BASE, key: p.openaiKey, model: p.openaiModel };
  }
  if (p.translator === 'local') {
    // localKey: only for servers that ask for one (vLLM, LiteLLM, a shared server); Ollama and LM Studio ignore it.
    const cfg = { kind: 'local', base: String(p.localUrl || '').replace(/\/+$/, '').replace(/\/v1$/, '') + '/v1', key: p.localKey || '', model: p.localModel };
    await allowLocal(cfg.base);
    cfg.ollama = await isOllama(cfg.base);
    return cfg;
  }
  return null;
}

// Ollama turns away (403) every request that says it comes from an extension
// (the Origin header) unless OLLAMA_ORIGINS allows it. Our own requests to the
// local server go out without that header; requests from websites keep it.
async function allowLocal(base) {
  let origin;
  try { origin = new URL(base).origin; } catch (e) { return; }
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [1],
    addRules: [{
      id: 1,
      condition: { urlFilter: '|' + origin + '/', tabIds: [-1], resourceTypes: ['xmlhttprequest', 'other'] }, // -1: not from a tab, so from this worker
      action: { type: 'modifyHeaders', requestHeaders: [{ header: 'origin', operation: 'remove' }] },
    }],
  }).catch(() => { /* then OLLAMA_ORIGINS is the way, as the error says */ });
}

// Ollama gives every model only 4096 tokens of room unless the request asks
// for more, and its OpenAI-style address ignores that ask. A 30-line chunk to
// Vietnamese, with its answer, can need more: the answer stopped mid-way and
// the queue stopped with "did not send back the translated lines". So Ollama
// gets its own /api/chat with a bigger room (about 0.8 GB more for gemma3:12b).
const OLLAMA_CTX = 16384;
const ollamaAt = new Map(); // base -> true/false (false: LM Studio or another server), asked until something answers
async function isOllama(base) {
  if (!ollamaAt.has(base)) {
    let yes = false;
    try {
      const r = await fetch(base.replace(/\/v1$/, '') + '/api/version', { signal: AbortSignal.timeout(3000) });
      yes = r.ok && typeof (await r.json().catch(() => ({}))).version === 'string';
    } catch (e) { return false; } // nothing there yet: asked again next time, Ollama may start meanwhile
    ollamaAt.set(base, yes);
  }
  return ollamaAt.get(base);
}

// The OpenAI-style request as Ollama's /api/chat wants it.
function ollamaBody(body) {
  const out = { model: body.model, messages: body.messages, stream: true, options: { num_ctx: OLLAMA_CTX } };
  if (body.temperature != null) out.options.temperature = body.temperature;
  if (body.response_format) out.format = body.response_format.json_schema.schema;
  // Gemma 4 thinks first unless told not to; the 12B then never finishes (2026-11-28).
  if (/^gemma4\b/.test(body.model)) out.think = false;
  return out;
}

// What the server said went wrong: Google wraps it as [{ error: { message } }],
// local servers as { error: { message } } or { error: "..." }.
function serverSays(detail) {
  try {
    const j = JSON.parse(detail);
    const e = (Array.isArray(j) ? j[0] : j).error;
    return String((e && e.message) || e || '').slice(0, 200);
  } catch (err) { return ''; }
}

function aiHeaders(cfg) {
  const h = { 'Content-Type': 'application/json' };
  if (cfg.kind === 'claude') {
    // Anthropic turns away requests that carry an Origin (ours: the extension) without this.
    Object.assign(h, { 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' });
  } else if (cfg.key) h.Authorization = 'Bearer ' + cfg.key;
  return h;
}

const aiName = (cfg) => tr((SubSettings.AI[cfg.kind] || {}).name || '');
function aiError(cfg, e) {
  if (cfg.kind === 'local' && e instanceof TypeError) {
    const err = new Error(tr('Can’t reach the local model at {url}. Is Ollama or LM Studio running?', { url: cfg.base.replace(/\/v1$/, '') }));
    err.unreachable = true; // the address is what's wrong: the popup says it there
    return err;
  }
  if (e.name === 'TimeoutError') return fail('timeout', tr('The AI didn’t answer in time. Try again.'));
  if (e instanceof TypeError) return fail('offline', tr('Can’t reach {name}. Check your internet connection.', { name: aiName(cfg) }));
  return e;
}

// Nothing answers at the address set: maybe it's only a typo in the port, or the
// other app. Asks Ollama's and LM Studio's usual addresses; any answer at all
// (even a refusal) means the server is there. Returns { name, url } or null.
const LOCAL_SERVERS = [['Ollama', 11434], ['LM Studio', 1234]];
async function findLocal(base) {
  let set = null;
  try { set = new URL(base); } catch (e) { /* any address is new */ }
  for (const [name, port] of LOCAL_SERVERS) {
    if (set && /^(localhost|127\.0\.0\.1)$/.test(set.hostname) && +set.port === port) continue;
    const url = 'http://localhost:' + port;
    try {
      await fetch(url + '/v1/models', { signal: AbortSignal.timeout(1500) });
      return { name, url };
    } catch (e) { /* not this one */ }
  }
  return null;
}
// What a failed request tells the popup and the card over the video.
async function aiFailure(e) {
  if (!e.unreachable) return { ok: false, error: e.message, plain: e.plain, code: failOf(e) };
  const p = await SubSettings.loadTranslation();
  return { ok: false, error: e.message, code: failOf(e), unreachable: true, found: await findLocal(p.localUrl) };
}

async function aiModels(cfg) {
  let r;
  try {
    r = await fetch(cfg.base + '/models' + (cfg.kind === 'claude' ? '?limit=100' : ''), { headers: aiHeaders(cfg), signal: AbortSignal.timeout(15000) });
  } catch (e) { throw aiError(cfg, e); }
  if (r.status === 403 && cfg.kind === 'local' && cfg.ollama) throw new Error(tr('The local model refused the extension. Allow it in Ollama (OLLAMA_ORIGINS).'));
  if ((r.status === 401 || r.status === 403) && cfg.kind === 'local' && !cfg.key) throw new Error(tr('This server asks for an API key. Add it in the extension popup.'));
  if (r.status === 400 || r.status === 401 || r.status === 403) throw new Error(tr('The API key was not accepted.'));
  if (!r.ok) throw new Error(tr('The model server answered HTTP {status}.', { status: r.status }));
  const data = await r.json();
  return (data.data || []).map((m) => String(m.id).replace(/^models\//, ''))
    // Gemini and OpenAI also list image, speech and embedding models; only text chat ones can translate.
    .filter((id) => cfg.kind !== 'gemini' || (/^gemini|^gemma/.test(id) && !/image|tts|audio|live|embed|vision|video|omni|transcribe|robotics/.test(id)))
    // OpenAI: no dated copies of the same model, no Pro (Responses API only, and costly).
    .filter((id) => cfg.kind !== 'openai' || (/^gpt-/.test(id) && !/image|tts|audio|realtime|live|transcribe|whisper|search|codex|cyber|oss|instruct|-pro\b|\d{4}-\d\d-\d\d/.test(id)))
    .sort();
}

// The popup's setup guide: downloads a model into Ollama (its /api/pull), so
// nobody has to open Terminal. Progress goes to storage.session `localPull`
// ({ model, state: running|done|error, completed, total, error, at }), so a
// popup opened again later still sees it. Ollama keeps what it already has, so
// a stopped download continues where it was when started again.
// replace: the model this one takes the place of (the card over the video). It is
// deleted only once the new one has really translated something.
let pulling = null;
function pullModel(model, replace) {
  if (pulling) return pulling;
  pulling = (async () => {
    const save = (s) => chrome.storage.session.set({ localPull: Object.assign({ model, at: Date.now() }, replace ? { replace } : {}, s) });
    const parts = {}; // Ollama sends progress per layer: digest -> { total, completed }
    try {
      const p = await SubSettings.loadTranslation();
      const root = String(p.localUrl || '').replace(/\/+$/, '').replace(/\/v1$/, '');
      await allowLocal(root + '/v1');
      await save({ state: 'running', completed: 0, total: 0 });
      const had = (await localModelInfo()).models[model];
      let r;
      try {
        r = await fetch(root + '/api/pull', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, stream: true }) });
      } catch (e) { throw new Error(tr('Can’t reach the local model at {url}. Is Ollama or LM Studio running?', { url: root })); }
      if (!r.ok) throw new Error(serverSays(await r.text()) || tr('The model server answered HTTP {status}.', { status: r.status }));
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = '';
      let shown = 0;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        const lines = buf.split('\n');
        buf = lines.pop();
        for (const line of lines) {
          if (!line.trim()) continue;
          const j = JSON.parse(line);
          if (j.error) throw new Error(/no space left|not enough space/i.test(j.error) ? tr('There isn’t enough space on the disk. Free some and try again.') : String(j.error).slice(0, 200));
          if (j.digest && j.total) parts[j.digest] = { total: j.total, completed: j.completed || 0 };
        }
        // Twice a second is enough for a progress bar (and each save keeps the worker awake).
        if (Date.now() - shown > 500) {
          shown = Date.now();
          const all = Object.values(parts);
          await save({ state: 'running', total: all.reduce((s, x) => s + x.total, 0), completed: all.reduce((s, x) => s + x.completed, 0) });
        }
      }
      // Loading it for the first time can take a minute: said again and again, so nobody takes it for stopped.
      const checking = () => save({ state: 'running', checking: true, completed: 1, total: 1 });
      await checking();
      const beat = setInterval(checking, 5000);
      try { await tryModel(root + '/v1', model); }
      catch (e) {
        // This Ollama can't run it at all: gigabytes of no use, unless they were there before.
        if (e.unfit && !had) await removeModel(root, model).catch(() => {});
        throw e;
      } finally { clearInterval(beat); }
      if (replace) {
        const { localModel } = await SubSettings.loadTranslation();
        // Someone who chose another model meanwhile keeps that choice.
        if (localModel === replace) await SubSettings.saveTranslation({ localModel: model, localSize: 'best' });
        // Can't be deleted: the new one works all the same, the popup still offers it.
        const freed = (await localModelInfo()).models[replace] || 0;
        const gone = localModel === replace && await removeModel(root, replace).then(() => true, () => false);
        await save({ state: 'done', freed: gone ? freed : 0 });
        return;
      }
      // No model chosen (the old one was deleted first): this one is used from now on, also when the popup
      // was closed meanwhile. Otherwise the card over the video would have nothing to improve with.
      if (!(await SubSettings.loadTranslation()).localModel) await SubSettings.saveTranslation({ localModel: model });
      await save({ state: 'done' });
    } catch (e) {
      await save({ state: 'error', error: e.message });
    } finally {
      pulling = null;
    }
  })();
  return pulling;
}

// Two lines through the model the way the extension asks for real. A download that finished
// doesn't mean it works: Homebrew's Ollama can't run gemma4 in our format at all, and the
// person would lose the old model that did. Throws what to show.
async function tryModel(base, model) {
  const cfg = { kind: 'local', base, key: '', model, ollama: true };
  const fixed = await aiFix(cfg, 'Czech', ['Where are you going?', 'I will wait for you at home.'], ['Kam jdeš?', 'Počkám na tebe doma.'], [], new AbortController().signal, '');
  if (!fixed.answered) throw new Error(tr('The model did not send back the translated lines.'));
}
async function removeModel(root, model) {
  const r = await fetch(root + '/api/delete', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, name: model }), signal: AbortSignal.timeout(15000) });
  if (!r.ok && r.status !== 404) throw new Error(serverSays(await r.text()) || tr('The model server answered HTTP {status}.', { status: r.status }));
}

// The models this extension downloads can be deleted from the popup too.
// They live in Ollama: only the ones the popup offers (SubSettings.LOCAL_MODELS)
// are shown and deleted (other models in Ollama may be there for other apps).
// Answers { ollama, models: { name: bytes } } (empty when Ollama isn't running).
const localRoot = (p) => String(p.localUrl || '').replace(/\/+$/, '').replace(/\/v1$/, '');
async function localModelInfo() {
  const p = await SubSettings.loadTranslation();
  const root = localRoot(p);
  await allowLocal(root + '/v1');
  const out = { ollama: false, models: {} };
  if (!(await isOllama(root + '/v1'))) return out;
  out.ollama = true;
  try {
    const r = await fetch(root + '/api/tags', { signal: AbortSignal.timeout(3000) });
    for (const m of (r.ok && (await r.json()).models) || []) {
      const name = SubSettings.LOCAL_MODELS[m.name] ? m.name : SubSettings.LOCAL_MODELS[m.model] ? m.model : '';
      if (name) out.models[name] = m.size || 0;
    }
  } catch (e) { /* not running: nothing to show */ }
  return out;
}
async function deleteLocalModel(model) {
  if (!SubSettings.LOCAL_MODELS[model]) throw new Error(tr('Something went wrong.'));
  if (pulling) throw new Error(tr('Can’t delete it while it’s downloading.'));
  const p = await SubSettings.loadTranslation();
  const root = localRoot(p);
  await allowLocal(root + '/v1');
  let r;
  try {
    r = await fetch(root + '/api/delete', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, name: model }), signal: AbortSignal.timeout(15000) });
  } catch (e) { throw new Error(tr('Can’t reach the local model at {url}. Is Ollama or LM Studio running?', { url: root })); }
  if (!r.ok && r.status !== 404) throw new Error(serverSays(await r.text()) || tr('The model server answered HTTP {status}.', { status: r.status }));
  // Another of our models takes over if there is one, else the popup shows the guide again.
  if (p.localModel === model) {
    const left = Object.keys((await localModelInfo()).models);
    await SubSettings.saveTranslation({ localModel: SubSettings.pickModel('local', left, '', p.translateTo, p.localSize) || '' });
  }
  await chrome.storage.session.remove('localPull');
}
// When the local model was last asked to translate: after a month without it,
// the popup offers to delete Gemma 3 once. Written at most once an hour.
let localUsedAt = 0;
function noteLocalUse() {
  if (Date.now() - localUsedAt < 3600000) return;
  localUsedAt = Date.now();
  chrome.storage.local.set({ localUsedAt }).catch(() => {});
}

// The speech model: Transformers.js keeps its files in the browser's Cache
// Storage of this extension (offscreen.js). Bytes on disk, 0 when none.
const SPEECH_CACHE = 'transformers-cache';
async function speechModelBytes() {
  if (!(await caches.has(SPEECH_CACHE))) return 0;
  const cache = await caches.open(SPEECH_CACHE);
  let bytes = 0;
  for (const req of await cache.keys()) {
    const res = await cache.match(req);
    if (!res) continue;
    const len = +res.headers.get('content-length');
    bytes += len > 0 ? len : (await res.blob()).size;
  }
  return bytes;
}

// The speech model for subtitles started from the card over the video: the one picked in the
// popup if it's on this computer already, else the smallest (560 MB), so trying it stays quick.
async function cardSpeechModel() {
  const has = async (m) => {
    if (!(await caches.has(SPEECH_CACHE))) return false;
    const urls = (await (await caches.open(SPEECH_CACHE)).keys()).map((r) => r.url);
    return ['encoder_model_' + m.enc, 'decoder_model_merged_' + m.dec].every((f) => urls.some((u) => u.includes(`/${m.id}/resolve/main/onnx/${f}.onnx`)));
  };
  const prefs = await SubSettings.loadTranslation(), mine = SubSettings.AUDIO_MODELS[prefs.audioModel], small = SubSettings.AUDIO_MODELS.small;
  if (mine && await has(mine)) return { model: mine, here: true };
  return { model: small, here: await has(small) };
}

const englishName = (code) => {
  // Serbian has two alphabets and Google answers in Cyrillic: without being told, gemma4:12b
  // wrote 19 of 60 lines in Latin among the Cyrillic ones, with it none (2026-12-31).
  if (code === 'sr') code = 'sr-Cyrl';
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code); } catch (e) { return code; }
};

const AI_PROMPT = (lang, sheet) => [
  'You translate film and TV subtitles into ' + lang + '.',
  ...(sheet ? [
    'Notes on who is who, made earlier from the whole subtitle file (they can be incomplete, and the lines themselves win if they disagree):',
    '"""\n' + sheet + '\n"""',
    'Use the notes to work out who is probably speaking to whom, then pick gender, forms of address and name spellings that fit, the same way throughout.',
    'The notes are only for choosing words: never write into a line who is speaking or to whom.',
  ] : []),
  'You get JSON: "lines", numbered subtitle lines to translate, and sometimes "before", the lines just before them, for context only.',
  'Answer with JSON only: the same numbers, each with "src", that line copied exactly, and "tr", the translation of that one line.',
  'A line is often only part of a sentence that goes on in the next line: translate it as that part, so the lines read naturally one after another, and never move words to another number.',
  'Keep <i>, <b>, <u> tags and <br> line breaks where they belong.',
  'Give exactly one translation for each line: never a second version, no "(or: ...)", no notes or explanations.',
  'Write only in the usual script of ' + lang + ': never add a pronunciation or transliteration in Latin letters.',
  'Write natural, spoken ' + lang + ' that fits a subtitle: keep names, keep the tone (slang, swearing, formal or informal address) consistent with the context.',
  'Write names in their basic form: a name changed by the grammar of the source (Czech "Tomáši" or "Davide" when someone is spoken to) is "Tomáš", "David".',
  'Never add what the line does not say, such as a currency or unit. Slang for amounts is translated by its meaning (Czech "čtyři kila" about money is 400 000).',
  'A line or label in capitals such as "ZVON" or "ŠEPOT:" is a note about a sound or how someone speaks: translate it as such a note, in capitals.',
  'Text in brackets such as "[alarm blaring]", "(sighs)" or "♪", and a speaker\'s name before a colon such as "JOHN:" or "- Mia:", is for viewers who cannot hear: keep it, translated, in the same brackets and place. Never drop it or make it part of what is said.',
].join('\n');

// Fix mode, for local models: the model gets Google's translation of each line
// and sends back only the lines it changes. Measured on 2026-12-11 (bench/RESULTS.md,
// gemma3:12b into Czech, scored against official Czech subtitles): as good as or
// better than translating every line itself, never below Google alone (translating
// freely, the 12b model broke grammar and meaning often enough to score under
// Google on one episode), and no words moved to another line. Telling the model
// that most lines need fixing matters: without it, it changed only 7 of 30.
const FIX_PROMPT = (lang, sheet) => [
  'You check and fix machine translations of film and TV subtitles into ' + lang + '.',
  ...(sheet ? [
    'Notes on who is who, made earlier from the whole subtitle file (they can be incomplete, and the lines themselves win if they disagree):',
    '"""\n' + sheet + '\n"""',
    'Use the notes to work out who is probably speaking to whom, then check that gender, forms of address and name spellings fit, the same way throughout.',
    'The notes are only for choosing words: never write into a line who is speaking or to whom.',
  ] : []),
  'You get JSON: "lines", numbered subtitle lines, each with "src", the original, and "mt", a machine translation; sometimes "before", the original lines just before them, for context only.',
  'Machine translation of film dialogue is usually wrong or unnatural in many lines, often in half of them or more: read each "mt" against its "src" and fix every line a native speaker would not say like that.',
  'Typical faults: wrong meaning; a word for word idiom or slang; a word left in English; an infinitive or a noun where the original is a command or a verb (Czech "Relaxovat." for "Relax."); grammar broken because a sentence goes on across two lines; plural or formal "you" where one friend talks to another; wrong gender; stiff written language where people talk.',
  'Answer with JSON only: "fixes", a list with one entry for each line you change: "id", its number, "src", that line\'s original copied exactly, and "tr", the whole corrected line. Leave out every line that is fine: an empty list is a good answer when all are fine.',
  'Change only what is wrong; keep the rest of the line as it was. Never move words to another number.',
  'Keep <i>, <b>, <u> tags and <br> line breaks where they belong.',
  'Give exactly one version for each line: no "(or: ...)", no notes or explanations.',
  'Write natural, spoken ' + lang + ' that fits a subtitle: keep names, keep the tone (slang, swearing, formal or informal address) consistent with the context.',
  'Text in brackets such as "[alarm blaring]", "(sighs)" or "♪", and a speaker\'s name before a colon, is for viewers who cannot hear: keep it, translated, in the same brackets and place.',
].join('\n');

// Automatic captions (YouTube's speech recognition) in the language you read:
// nothing to translate, but they have no punctuation, cut sentences anywhere
// and mishear words. The model fixes that in the same language.
const CLEAN_PROMPT = (lang, audio, notes) => [
  'You fix automatic captions of a video: ' + lang + ' made by speech recognition, so they have little or no punctuation, wrong capital letters and some misheard words.',
  ...(audio ? [
    'These were written down from the sound alone, so some lines may not be speech at all: over music, noise or silence speech recognition makes up lines such as "Thanks for watching", "Subtitles by ...", a word repeated many times, or words that make no sense there.',
    'For a line that is clearly made up like that, answer "tr": "' + NOT_SAID + '". Use it only for such closing words, a word repeated many times, or a doubtful line (below). A line that makes no sense but could be real speech misheard is fixed as well as you can, never removed. When unsure, keep the line and fix it as usual.',
    'Sometimes you also get "doubtful": numbers of lines that were heard alone over a long stretch with almost no other words, typically music, an intro or an ending jingle. Such a line is made up when it is only a title, the name of the show, a name, "The End", "Ending" or a word that does not fit the lines around it: answer "' + NOT_SAID + '" for it. Keep it only when it is clearly something a person says there.',
  ] : []),
  ...(notes ? [
    'Notes about this show from earlier episodes, for how names are spelled (speech recognition often mishears names: where a word sounds like one of these names and the name fits, write the name):',
    '"""\n' + notes + '\n"""',
  ] : []),
  'You get JSON: "lines", numbered caption lines to fix, and sometimes "before", the lines just before them, for context only.',
  'Answer with JSON only: the same numbers, each with "src", that line copied exactly, and "tr", the fixed line, in ' + lang + '.',
  'Change as little as possible: add missing punctuation and capital letters, correct spelling, and replace a word only where it was clearly misheard (it makes no sense there and a word that sounds alike does).',
  'Everything else stays as it was said: every word, its form and the word order, also informal or ungrammatical spoken language, names and slang. Only a word said twice by stammering ("but but") becomes one.',
  'Keep numbers as digits, and keep markers such as &gt;&gt; or [laughter] as they are.',
  'Never translate, summarise, shorten or add anything. A line is often only part of a sentence that goes on in the next line: fix it as that part, and never move words to another number.',
  'Give exactly one version for each line: no "(or: ...)", no notes or explanations.',
].join('\n');

// What the model answers for a transcript line that wasn't really said (batch.js drops it).
const NOT_SAID = '###';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function tellWaiting(signal, msg, sender) {
  if (!sender.tab) return;
  toldToWait.set(signal, () => chrome.tabs.sendMessage(sender.tab.id, { type: 'ai-wait', to: msg.to }, { frameId: sender.frameId || 0 }).catch(() => {}));
}

// The chunk each page is waiting for, so the page can stop it ("Stop" over the
// video, or its subtitles switched off): "tab:frame:language" -> AbortController.
const aiRuns = new Map();
const STOPPED = new Error('stopped');

// Thinking only slows translation down. Gemini 2.5 Flash and OpenAI's GPT-6
// models can turn it off ("none"), Gemini 3 and later only turn it down
// ("minimal"), older OpenAI models take no level at all: each model's lowest
// accepted level is found once and remembered.
const EFFORTS = ['none', 'minimal', 'low'];
const effortOf = new Map(); // model -> reasoning_effort it accepts ('' = don't send one)

// The OpenAI-style request as Claude's Messages API wants it: the system
// prompt on its own, and a limit on the answer's length.
function claudeBody(body) {
  const out = { model: body.model, max_tokens: 8192, system: body.messages[0].content, messages: body.messages.slice(1) };
  if (body.temperature != null) out.temperature = body.temperature;
  return out;
}

// A local model's answer, read as it is written, so what it wrote before going
// wrong is not lost. A small model now and then gets stuck: gemma3 forgets to
// close a line that ends in a quotation mark and fills the answer with spaces
// (Ollama then cuts it off: "token repeat limit reached"), or it writes on and
// on. The same lines fail the same way again, so asking again is no use: the
// answer is closed there, the finished lines are kept (info.cut, info.loop)
// and the caller asks for the rest. Closing the connection stops the model.
// sse: the OpenAI-style "data: {…}" rows (LM Studio), else Ollama's own rows.
// info.max: the longest answer (in characters) that still makes sense.
async function readPieces(r, sse, info, signal, cfg) {
  let text = '';
  let buf = '';
  try {
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    for (let over = false; !over;) {
      const { value, done } = await reader.read();
      buf += done ? '\n' : value;
      const rows = buf.split('\n');
      buf = rows.pop();
      for (let row of rows) {
        if (sse) row = row.startsWith('data:') ? row.slice(5) : '';
        row = row.trim();
        if (!row || row === '[DONE]') continue;
        let j;
        try { j = JSON.parse(row); } catch (e) { continue; }
        if (j.error) {
          // Whatever the server calls it: with part of an answer written, that part counts.
          if (!text.trim()) throw serverFail(cfg, 500, String(j.error.message || j.error).slice(0, 200));
          info.cut = info.loop = over = true;
          break;
        }
        if (sse) {
          const c = (j.choices && j.choices[0]) || {};
          text += (c.delta && c.delta.content) || '';
          if (c.finish_reason) info.cut = c.finish_reason === 'length';
        } else {
          text += (j.message && j.message.content) || '';
          if (j.done) info.cut = j.done_reason === 'length';
        }
      }
      if (!over && !done && ((info.max && text.length > info.max) || /\s{40}$/.test(text))) {
        info.cut = info.loop = over = true;
        reader.cancel().catch(() => {});
      }
      if (done) over = true;
    }
  } catch (e) {
    if (signal.aborted) throw STOPPED;
    throw aiError(cfg, e);
  }
  return text;
}

// What the server's refusal means for the person, as a code and a sentence.
function serverFail(cfg, status, said) {
  const local = cfg.kind === 'local', name = aiName(cfg);
  if (/location is not supported|country, region/i.test(said)) return fail('region', tr('{name} isn’t available in this country. Choose another AI.', { name }), said);
  // OpenAI's "billing" comes with 429, Claude's "credit balance" with 400.
  if (cfg.kind !== 'gemini' && !local && /credit balance|billing/i.test(said)) return fail('no-credit', tr('No credit left with {name}. Add some on their website, then try again.', { name }), said);
  if (status === 403 && cfg.ollama) return fail('refused', tr('The local model refused the extension. Allow it in Ollama (OLLAMA_ORIGINS).'));
  if ((status === 401 || status === 403) && local && !cfg.key) return fail('no-key', tr('This server asks for an API key. Add it in the extension popup.'));
  if (status === 401 || status === 403 || /api key/i.test(said)) return fail('bad-key', tr('The API key was not accepted.'), said);
  if (status === 429 && cfg.kind === 'gemini') return fail('limit', tr('The free Gemini limit is used up for now. Try again later.'), said);
  if (status === 429 || status === 529) return fail('limit', tr('The AI is busy or the limit is used up for now. Try again later.'), said);
  // Deleted from Ollama meanwhile, or retired by its maker.
  if (/model/i.test(said) && (status === 404 || /not found|does not exist|no longer available/i.test(said))) return fail('model-gone', tr('The chosen AI model isn’t available any more. Choose another one.'), said);
  if (local && /(more|out of|not enough|insufficient)\b.*\bmemory|resource limitations/i.test(said)) return fail('memory', tr('This computer doesn’t have enough free memory for the AI model. Close other apps or choose a smaller one.'), said);
  const message = tr('The model server answered HTTP {status}.', { status }) + (said ? ' ' + said : '');
  return fail('http-' + status, message);
}
// The signal of a page's request -> called when the server asks to wait, so the card can say why nothing moves.
const toldToWait = new WeakMap();

// info.cut is set when the answer ran out of room and stopped mid-way.
async function aiChat(cfg, body, signal, info = {}) {
  const claude = cfg.kind === 'claude';
  const ollama = cfg.kind === 'local' && cfg.ollama;
  if (cfg.kind === 'local') noteLocalUse();
  for (let attempt = 0; ; attempt++) {
    let r;
    try {
      const url = ollama ? cfg.base.replace(/\/v1$/, '') + '/api/chat' : cfg.base + (claude ? '/messages' : '/chat/completions');
      r = await fetch(url, {
        method: 'POST', headers: aiHeaders(cfg), body: JSON.stringify(claude ? claudeBody(body) : ollama ? ollamaBody(body) : cfg.kind === 'local' ? Object.assign({}, body, { stream: true }) : body),
        // A local model may first have to load into memory. Stopping from the
        // page closes the connection, and Ollama or LM Studio stop generating.
        signal: AbortSignal.any([signal, AbortSignal.timeout(cfg.kind === 'local' ? 240000 : 90000)]),
      });
    } catch (e) { throw signal.aborted ? STOPPED : aiError(cfg, e); }
    // Local servers answer piece by piece (see readPieces). One that sends the
    // whole answer at once anyway is read the usual way below.
    if (r.ok && (ollama || (cfg.kind === 'local' && /event-stream/.test(r.headers.get('content-type') || '')))) {
      return readPieces(r, !ollama, info, signal, cfg);
    }
    if (r.ok) {
      const data = await r.json();
      if (claude) {
        info.cut = data.stop_reason === 'max_tokens';
        return (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('');
      }
      const choice = (data.choices && data.choices[0]) || {};
      info.cut = choice.finish_reason === 'length';
      return String((choice.message && choice.message.content) || '');
    }
    const said = serverSays(await r.text().catch(() => ''));
    // The free Gemini tier allows only a few requests a minute: wait and try
    // again. "limit: 0" means this model has no free requests at all.
    // Claude answers 529 when it's overloaded: the same wait helps. OpenAI's
    // 429 also means an account with no credit left ("billing"): waiting won't help.
    if ((r.status === 429 || r.status === 529) && attempt < 4 && !/limit: 0\b/.test(said) && !(cfg.kind === 'openai' && /billing/i.test(said))) {
      const wait = Number(r.headers.get('retry-after')) || 20;
      if (toldToWait.has(signal)) toldToWait.get(signal)();
      await sleep(Math.min(wait, 60) * 1000);
      if (signal.aborted) throw STOPPED;
      continue;
    }
    if (r.status === 400 && body.reasoning_effort && /reasoning|thinking|effort|budget/i.test(said)) {
      const next = EFFORTS[EFFORTS.indexOf(body.reasoning_effort) + 1] || '';
      effortOf.set(body.model, next);
      if (next) body.reasoning_effort = next;
      else delete body.reasoning_effort;
      continue;
    }
    // Some models only take their own default temperature (OpenAI's thinking ones, for one).
    if (r.status === 400 && body.temperature != null && /temperature/i.test(said)) {
      noTemperature.add(body.model);
      delete body.temperature;
      continue;
    }
    // Homebrew's Ollama runs gemma4 / qwen3.5 on its MLX engine without
    // structured output (ollama#18597). Without the schema those models lose
    // the lines too, so say what helps instead of retrying.
    if (ollama && /structured output is unavailable/i.test(said)) {
      throw Object.assign(new Error(tr('This Ollama can’t run {model} in the format the extension needs. Install Ollama from ollama.com, or choose another model size.', { model: (SubSettings.LOCAL_MODELS[body.model] || {}).name || body.model })), { unfit: true, fail: 'unfit' });
    }
    if (r.status === 400 && body.response_format && /response_format|schema|structured/i.test(said)) {
      noSchema.add(body.model);
      delete body.response_format;
      continue;
    }
    throw serverFail(cfg, r.status, said);
  }
}

// Subtitle lines are often halves of a sentence, and a model given a plain
// list merges them (gemma3:4b gave back 22 of 30 YouTube lines). So lines go
// numbered, a JSON schema makes the server hold the answer to the same
// numbers, and each answer first copies its line: without the copy the words
// still drifted a line or two away from where they are said. A copy that
// doesn't match shows the translation drifted, and that line keeps Google's.
// "L01": a key like "01" or "10" would let JavaScript reorder the lines.
const keyOf = (i) => 'L' + String(i + 1).padStart(2, '0');
const noSchema = new Set(); // models whose server refused response_format
const noTemperature = new Set(); // models that refused a temperature of their own
// The finished lines of an answer that stopped mid-way (no closing brace, so
// not JSON as a whole): every complete "L07": { "src": …, "tr": … }.
function salvage(text) {
  const out = {};
  const re = /"(L\d+)"\s*:\s*\{\s*"src"\s*:\s*("(?:[^"\\]|\\.)*")\s*,\s*"tr"\s*:\s*("(?:[^"\\]|\\.)*")\s*\}/g;
  for (const m of text.matchAll(re)) {
    try { out[m[1]] = { src: JSON.parse(m[2]), tr: JSON.parse(m[3]) }; } catch (e) { /* a broken line stays missing */ }
  }
  return Object.keys(out).length ? out : null;
}
// A straight quotation mark has to be written as \" inside the JSON answer, and
// a small local model loses count there: after a line ending in one, gemma3:12b
// never closed the line and filled the answer with spaces (8 of 8 tries; 6 of
// 8 with « » in its place; 0 of 8 with the mark at the ends left out). So a
// line goes out without the marks at its ends and with « » inside, which need
// nothing, and its answer gets the straight ones back in the same places.
const QUOTES = /[«»“”„"]/g;
const curlQuotes = (html) => { let open = false; return String(html).replace(/^"+|"+$/g, '').replace(/<[^>]*>|"/g, (m) => (m === '"' ? ((open = !open) ? '«' : '»') : m)); };
function straightQuotes(answer, line) {
  if (!line.includes('"')) return answer;
  let s = answer.replace(QUOTES, '"');
  if (line.startsWith('"') && !s.startsWith('"')) s = '"' + s;
  if (line.endsWith('"') && !s.endsWith('"')) s += '"';
  return s;
}
const bare = (html) => String(html || '').replace(/<[^>]*>|&#?\w+;/g, '').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();

// One chunk of lines (HTML, like the Google path) -> the same number of
// translated lines; one the model left out comes back '' (Google's stays).
async function aiTranslate(lines, before, to, signal, sheet, clean, doubt) {
  const cfg = await aiConfig();
  if (!cfg) throw new Error(tr('No AI translator is chosen.'));
  if (!cfg.model) throw fail('no-model', tr('Choose a model in the extension popup.'));
  const lang = englishName(to);
  // ALL-CAPS captions confuse models the same way they confuse Google.
  lines = lines.map(SubLib.unshout);
  before = before.map(SubLib.unshout);
  // A local model translating: fix mode (see FIX_PROMPT). Without Google
  // (offline, too many requests) the model translates every line as before.
  if (!clean && cfg.kind === 'local') {
    const google = await translateTexts(lines, to).catch(() => null);
    if (signal.aborted) throw STOPPED;
    if (google && google.texts.length === lines.length && google.texts.every(Boolean)) return aiFix(cfg, lang, lines, google.texts, before, signal, sheet);
  }
  // One request -> { texts, cut }: the lines it got back, '' where the model
  // left one out (texts null: no JSON at all); cut: the answer ran out of room.
  async function ask(lines, before, flags) {
    const keys = lines.map((l, i) => keyOf(i));
    const numbered = Object.fromEntries(keys.map((k, i) => [k, curlQuotes(lines[i])]));
    before = before.map(curlQuotes);
    const body = {
      model: cfg.model,
      temperature: noTemperature.has(cfg.model) ? undefined : 0.2,
      messages: [
        { role: 'system', content: clean ? CLEAN_PROMPT(lang, clean === 'audio', clean === 'audio' ? sheet : '') : AI_PROMPT(lang, sheet) },
        { role: 'user', content: JSON.stringify(Object.assign(before.length ? { before, lines: numbered } : { lines: numbered },
          // Transcripts: lines heard over a long stretch with almost no words (music, a jingle).
          flags && flags.some(Boolean) ? { doubtful: keys.filter((k, i) => flags[i]) } : {})) },
      ],
    };
    // Claude holds the format from the prompt; the copied "src" still catches drift.
    if (cfg.kind !== 'claude' && !noSchema.has(cfg.model)) {
      body.response_format = { type: 'json_schema', json_schema: { name: 'subtitles', strict: true, schema: {
        type: 'object', required: keys, additionalProperties: false, properties: Object.fromEntries(keys.map((k) => [k, {
          type: 'object', properties: { src: { type: 'string' }, tr: { type: 'string' } }, required: ['src', 'tr'], additionalProperties: false,
        }])),
      } } };
    }
    if (cfg.kind === 'gemini' || cfg.kind === 'openai') {
      const effort = effortOf.has(cfg.model) ? effortOf.get(cfg.model) : EFFORTS[0];
      if (effort) body.reasoning_effort = effort;
    }
    // Each line comes back twice (copy and translation) plus the JSON around it.
    const info = { max: 4 * lines.join('').length + 120 * lines.length + 1000 };
    const text = (await aiChat(cfg, body, signal, info)).replace(/<think>[\s\S]*?<\/think>/g, '');
    let out = null;
    try { out = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch (e) { out = salvage(text); }
    if (!out) return { texts: null, cut: info.cut, loop: info.loop };
    if (out.lines && typeof out.lines === 'object') out = out.lines;
    return { cut: info.cut, loop: info.loop, texts: keys.map((k, i) => {
      const a = out && out[k];
      let s = a && typeof a === 'object' ? (bare(a.src) === bare(lines[i]) ? a.tr : '') : a;
      // The model lost its place in the JSON and wrote on inside this line: asked for again below.
      if (typeof s === 'string' && /<(start|end)_of_|["»”]\s*\}\s*,/.test(s)) s = '';
      // Gemma sometimes repeats the field's name inside it: "tr: Bạn lấy đồng xu…".
      if (typeof s === 'string') s = s.replace(/^\s*(tr|src)\s*:\s*/i, '');
      // gemma3:12b into Hungarian ended 29 of 30 lines with the next key ("… van. L04:{"),
      // in 2 of 3 test runs (2026-11-27): the line itself is fine, only the tail goes.
      if (typeof s === 'string') s = s.replace(/\s*"?L\d{2,3}"?\s*:\s*\{?\s*$/, '');
      if (typeof s === 'string' && s.trim()) s = straightQuotes(s.trim(), lines[i]);
      return typeof s === 'string' ? SubLib.dropSpeakerNote(SubLib.dropTransliteration(SubLib.dropAlternative(s.trim()), lines[i]), lines[i], sheet) : '';
    }) };
  }
  // A second try of the whole chunk only when many lines are missing: the
  // whole chunk again would take a local model another half a minute.
  // An answer that ran out of room comes back the same way again: then the
  // lines it did finish are kept and the rest are asked for on their own.
  let best = [];
  let looped = false; // the model got stuck somewhere in this chunk (see readPieces)
  for (let attempt = 0; attempt < 2 && best.filter(Boolean).length < lines.length * 0.8; attempt++) {
    const { texts, cut, loop } = await ask(lines, before, doubt);
    looped = looped || !!loop;
    if (texts && texts.filter(Boolean).length > best.filter(Boolean).length) best = texts;
    if (cut) break;
  }
  // Lines left out (or past where the answer stopped): short requests for just
  // those, as long as each one brings some back. A line with no words in it
  // (♪, …) isn't worth one; whatever is still missing keeps Google's.
  // A line the model got stuck on right away (see aiChat) is left out of the
  // next request, so the lines after it still get their turn.
  const stuck = new Set();
  for (let round = 0; round < 6; round++) {
    const missing = lines.map((l, i) => i).filter((i) => !best[i] && !stuck.has(i) && bare(lines[i]));
    if (!missing.length) break;
    // Half of a long remainder at a time, so its answer fits for sure.
    const part = missing.length > 10 ? missing.slice(0, Math.ceil(missing.length / 2)) : missing;
    const first = part[0];
    const again = await ask(part.map((i) => lines[i]), lines.slice(Math.max(0, first - 4), first), doubt && part.map((i) => doubt[i])).catch((e) => {
      if (e === STOPPED) throw e;
      return null;
    });
    const got = again && again.texts ? part.filter((i, n) => again.texts[n]) : [];
    got.forEach((i) => { best[i] = again.texts[part.indexOf(i)]; });
    if (!got.length) {
      if (!again || !again.loop) break;
      looped = true;
      stuck.add(first);
    }
  }
  // Stuck on every try: these lines keep Google's (or their own) words and the
  // file goes on, since the next chunk has other lines and usually works.
  if (!best.some(Boolean) && looped) return { texts: lines.map(() => ''), model: cfg.model };
  if (!best.some(Boolean)) throw fail('no-lines', tr('The model did not send back the translated lines.'));
  return { texts: best, model: cfg.model };
}

// Fix mode: lines + Google's translation of them -> every line, Google's where
// the model left it as it was. A fix whose copied original doesn't match its
// number has lost its place and is dropped (that line keeps Google's).
async function aiFix(cfg, lang, lines, mt, before, signal, sheet) {
  // Gemma 4 E2B with the notes finds nothing to fix: 0 lines in 78 of 78 requests (six languages,
  // 2026-12-31, ~/model-watch/bench/small-2026-12/notes.mjs). Without them it changes 14 to 27 % of the lines.
  // The bigger models and gemma3:4b do fine with them.
  if (/^gemma4:e2b\b/.test(cfg.model)) sheet = '';
  const keys = lines.map((l, i) => keyOf(i));
  const body = {
    model: cfg.model,
    temperature: noTemperature.has(cfg.model) ? undefined : 0.2,
    messages: [
      { role: 'system', content: FIX_PROMPT(lang, sheet) },
      { role: 'user', content: JSON.stringify(Object.assign(before.length ? { before: before.map(curlQuotes) } : {},
        { lines: Object.fromEntries(keys.map((k, i) => [k, { src: curlQuotes(lines[i]), mt: mt[i] }])) })) },
    ],
  };
  if (!noSchema.has(cfg.model)) {
    body.response_format = { type: 'json_schema', json_schema: { name: 'fixes', strict: true, schema: {
      type: 'object', required: ['fixes'], additionalProperties: false, properties: { fixes: { type: 'array', items: {
        type: 'object', required: ['id', 'src', 'tr'], additionalProperties: false,
        properties: { id: { type: 'string', enum: keys }, src: { type: 'string' }, tr: { type: 'string' } } } } },
    } } };
  }
  // At most every line copied and rewritten, as in aiTranslate.
  const info = { max: 4 * lines.join('').length + 120 * lines.length + 1000 };
  let out = null;
  for (let attempt = 0; attempt < 2 && !out; attempt++) {
    const text = (await aiChat(cfg, body, signal, info)).replace(/<think>[\s\S]*?<\/think>/g, '');
    try { out = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch (e) { out = null; }
    if (out && !Array.isArray(out.fixes)) out = null;
  }
  // No answer that can be read: Google's lines stay, as when a model leaves lines out.
  if (!out) return { texts: mt.slice(), model: cfg.model, answered: false };
  const texts = mt.slice();
  for (const f of out.fixes) {
    const i = f && keys.indexOf(f.id);
    if (!(i >= 0) || typeof f.tr !== 'string' || bare(f.src) !== bare(lines[i])) continue;
    let s = f.tr.replace(/^\s*(tr|src)\s*:\s*/i, '').replace(/\s*\}\s*,?\s*$/, '').trim();
    if (!s || /<(start|end)_of_/.test(s)) continue;
    s = straightQuotes(s, lines[i]);
    texts[i] = SubLib.dropSpeakerNote(SubLib.dropTransliteration(SubLib.dropAlternative(s), lines[i]), lines[i], sheet);
  }
  return { texts, model: cfg.model, answered: true };
}

// A chunk of 30 lines can't tell who is who, and many languages need to know:
// Vietnamese pronouns depend on the age and relationship of the two people, and
// many others mark gender or formal address. So the model first reads the whole
// file once and writes short notes that go along with every chunk.
const SHEET_PROMPT = (lang) => [
  'Below are all the subtitle lines of a film or TV episode, in order. They will be translated into ' + lang + ' in small chunks, by someone who sees only these notes and the chunk.',
  'Write the notes, in English, plain text, at most 300 words:',
  'PEOPLE: each named character: gender, rough age, role, relationship to the others. Someone the lines never name is called by their role (the seller, the buyer), never by a made-up name.',
  'ADDRESS: for each pair who talk to each other, the exact ' + lang + ' words: what A calls B, and what A calls themself when talking to B, then the same for B. The lines are in another language and won\'t show these words: choose them yourself from the two people\'s ages and relationship, as ' + lang + ' speakers normally would. Not just "formal" or "informal". Add what changes if their relationship changes during the story. Skip this only if ' + lang + ' has no such distinctions.',
  'NAMES: names of people, places and things that must stay spelled the same.',
  'Under PEOPLE, write only what the lines support, and "unknown" where they don\'t say. Start directly with PEOPLE, no introduction.',
].join('\n');
// A local model usually can't hold a whole film at once, and would quietly lose
// the beginning: it gets evenly spread parts instead. Ollama cuts a request
// that doesn't fit from the front, instructions first, so it has to fit: 12000
// characters is about 5000 tokens in a 16384 room. Another local server (LM
// Studio) keeps its own room, often 4096 tokens: a smaller sample for it.
const SHEET_MAX_CHARS = { local: 12000, small: 4000, other: 200000 };
const SHEET_MAX_ANSWER = 4000;

function sheetSource(lines, max) {
  const text = lines.join('\n');
  if (text.length <= max) return text;
  const PARTS = 8;
  const each = Math.floor(lines.length / PARTS);
  const room = Math.floor(max / PARTS);
  const parts = [];
  for (let p = 0; p < PARTS; p++) parts.push(lines.slice(p * each, (p + 1) * each).join('\n').slice(0, room));
  return parts.join('\n[...]\n');
}

// The notes for one file, or '' if they can't be made: translation works without
// them. Remembered until the browser closes, so a reload doesn't pay for them again.
// earlier: the notes from earlier episodes of the same show, kept up to date
// rather than written anew, so a pair keeps the same words for each other.
async function aiSheet(texts, to, signal, earlier) {
  const cfg = await aiConfig();
  if (!cfg || !cfg.model) return '';
  const lines = texts.map((t) => String(t).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
  if (lines.length < 2) return '';
  earlier = String(earlier || '').slice(0, SHEET_MAX_ANSWER);
  const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(lines.join('\n') + '\n' + earlier));
  const key = 'sheet:' + [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('') + ':' + to + ':' + cfg.model;
  const kept = await chrome.storage.session.get(key);
  if (kept[key]) return kept[key];
  const body = {
    model: cfg.model,
    temperature: noTemperature.has(cfg.model) ? undefined : 0.2,
    messages: [
      { role: 'system', content: SHEET_PROMPT(englishName(to)) },
      ...(earlier ? [{ role: 'user', content: 'Notes from earlier episodes of the same show. Keep what still holds, above all the same ADDRESS words for the same pair unless their relationship changed, and add what this episode shows. Then the lines of this episode follow.\n"""\n' + earlier + '\n"""' }] : []),
      { role: 'user', content: sheetSource(lines, cfg.kind !== 'local' ? SHEET_MAX_CHARS.other : cfg.ollama ? SHEET_MAX_CHARS.local : SHEET_MAX_CHARS.small) },
    ],
  };
  if (cfg.kind === 'gemini' || cfg.kind === 'openai') {
    const effort = effortOf.has(cfg.model) ? effortOf.get(cfg.model) : EFFORTS[0];
    if (effort) body.reasoning_effort = effort;
  }
  const sheet = (await aiChat(cfg, body, signal)).replace(/<think>[\s\S]*?<\/think>/g, '').trim().slice(0, SHEET_MAX_ANSWER);
  if (sheet) await chrome.storage.session.set({ [key]: sheet }).catch(() => {});
  return sheet;
}

// ---------- Google Fonts ----------

// Font files are handed to the page as bytes (not as a link), so sites whose
// security rules block outside fonts still show the chosen one.
let fontList = null;
const fontCache = new Map(); // family -> Promise of faces
let flagFont = null; // Promise of the flag font as base64 (lib/flags.js)

async function fontWeights(family) {
  if (!fontList) fontList = await (await fetch(chrome.runtime.getURL('lib/google-fonts.json'))).json();
  const entry = fontList.find((f) => f[0] === family);
  if (!entry) throw new Error(tr('Unknown font: {name}', { name: family }));
  const wanted = entry[2].filter((w) => w === 400 || w === 600 || w === 700);
  // Fonts without the usual weights: take the one closest to Regular.
  return wanted.length ? wanted : [entry[2].slice().sort((a, b) => Math.abs(a - 400) - Math.abs(b - 400))[0]];
}

async function loadFont(family, subset) {
  const weights = await fontWeights(family);
  const url = 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(family).replace(/%20/g, '+') +
    (weights.length === 1 && weights[0] === 400 ? '' : ':wght@' + weights.join(';')) + '&display=swap';
  const res = await fetch(url);
  if (!res.ok) throw new Error(tr('Google Fonts answered {status}', { status: res.status }));
  const css = await res.text();
  // One block per subset and weight; keep only the alphabets subtitles here need.
  // (Chrome gets one block per alphabet, each labelled; other browsers get one unlabelled block.)
  const blocks = [...css.matchAll(/(?:\/\*\s*([\w-]+)\s*\*\/\s*)?@font-face\s*{([^}]*)}/g)];
  const wantedSubsets = ['latin', 'latin-ext', 'vietnamese'].concat(subset ? subset.split(',') : []);
  const keep = blocks.filter((b) => !b[1] || wantedSubsets.includes(b[1]));
  // All files download at once; a variable font shares one file across weights.
  const files = new Map();
  const faces = [];
  for (const [, , body] of keep.length ? keep : blocks.slice(0, 3)) {
    const get = (prop) => ((new RegExp(prop + ':\\s*([^;]+);')).exec(body) || [])[1];
    const src = /url\((https:[^)]+)\)/.exec(body);
    if (!src) continue;
    if (!files.has(src[1])) {
      files.set(src[1], fetch(src[1]).then((r) => {
        if (!r.ok) throw new Error(tr('Font file answered {status}', { status: r.status }));
        return r.arrayBuffer();
      }).then((b) => SubLib.bytesToBase64(new Uint8Array(b))));
    }
    faces.push({ weight: get('font-weight') || '400', style: get('font-style') || 'normal', unicodeRange: get('unicode-range'), b64: files.get(src[1]) });
  }
  if (!faces.length) throw new Error(tr('No font files found.'));
  for (const f of faces) f.b64 = await f.b64;
  return faces;
}

// Shows subtitles on the tab's video: the frame already showing subtitles
// keeps them, otherwise the largest playing (or largest visible) video wins.
async function loadIntoTab(tabId, name, b64) {
  const results = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => (window.__subOverlay ? window.__subOverlay.report() : null),
  });
  const reports = results.filter((r) => r.result);
  const loaded = reports.find((r) => r.result.loaded);
  const videos = reports.flatMap((r) => r.result.videos.filter((v) => v.visible).map((v) => Object.assign({ frameId: r.frameId }, v)));
  let target = loaded && videos.find((v) => v.frameId === loaded.frameId && v.current);
  if (!target) {
    const playing = videos.filter((v) => v.playing);
    target = (playing.length ? playing : videos).sort((a, b) => b.width * b.height - a.width * a.height)[0];
  }
  if (!target) return { ok: false, error: tr('No video found on this page.') };
  if (loaded && loaded.frameId !== target.frameId) {
    await chrome.tabs.sendMessage(tabId, { type: 'clear' }, { frameId: loaded.frameId }).catch(() => {});
  }
  return chrome.tabs.sendMessage(tabId, { type: 'load', name, b64, encoding: 'auto', videoIndex: target.index }, { frameId: target.frameId });
}

// ---------- translated videos, for the rating card and the support card ----------

// A page counts once: the last 100 are kept as short fingerprints, not their
// addresses. Written here only, one after another, so two frames can't lose a count.
// ai: an AI pass finished improving it, counted apart (and once) for the support card.
const STATS_PAGES = 100;
let statsWrite = Promise.resolve();
function countVideo(page, lines, ai) {
  statsWrite = statsWrite.then(async () => {
    const { stats = { videos: 0, lines: 0, pages: [] } } = await chrome.storage.local.get('stats');
    const id = SubSettings.fingerprint(String(page));
    const key = ai ? 'aiPages' : 'pages';
    const seen = stats[key] || [];
    if (seen.includes(id)) return;
    stats[key] = seen.concat(id).slice(-STATS_PAGES);
    if (ai) stats.aiVideos = (stats.aiVideos || 0) + 1;
    else { stats.videos++; stats.lines += Number(lines) || 0; }
    await chrome.storage.local.set({ stats });
  }).catch(() => {});
}

// A transcript from the audio went to the queue: counted for the support card
// after subtitles from the audio, once per page, if 2 minutes or more were said.
function countAudio(page, lines) {
  const ms = lines.length ? Math.max(...lines.map((l) => l.end || 0)) - Math.min(...lines.map((l) => l.start || 0)) : 0;
  if (!page || ms < SubSettings.SUPPORT_ASK_AUDIO.minMs) return;
  statsWrite = statsWrite.then(async () => {
    const { stats = { videos: 0, lines: 0, pages: [] } } = await chrome.storage.local.get('stats');
    const id = SubSettings.fingerprint(String(page));
    const seen = stats.audioPages || [];
    if (seen.includes(id)) return;
    stats.audioPages = seen.concat(id).slice(-STATS_PAGES);
    stats.audioVideos = (stats.audioVideos || 0) + 1;
    stats.audioMs = (stats.audioMs || 0) + ms;
    stats.audioLines = (stats.audioLines || 0) + lines.length;
    await chrome.storage.local.set({ stats });
  }).catch(() => {});
}

// A support card over the video (supportAsk, or supportAskAudio after subtitles
// from the audio): the pages it showed on, and done for good after any click
// on it (or once it showed on its last page), with what ended it and when.
function supportAsk(msg) {
  // rateAsk: the one-time "write a review" card, kept the same way.
  const key = ['supportAskAudio', 'rateAsk', 'modelAsk'].includes(msg.key) ? msg.key : 'supportAsk';
  statsWrite = statsWrite.then(async () => {
    const { [key]: a = { pages: [] } } = await chrome.storage.local.get(key);
    if (a.done) return;
    a.pages = a.pages || [];
    if (msg.done) Object.assign(a, { done: true, via: String(msg.via || 'close'), doneAt: Date.now() });
    else if (msg.page && !a.pages.includes(msg.page)) a.pages = a.pages.concat(msg.page);
    const patch = { [key]: a };
    // On a new video it came up again: the month until the next card counts from its day.
    // modelAsk is news, not asking for anything: it doesn't hold the others back.
    if (!msg.done && key !== 'modelAsk') patch.askLast = SubSettings.askMark((await chrome.storage.local.get('askLast')).askLast, key);
    await chrome.storage.local.set(patch);
  }).catch(() => {});
}

// Any other card that asks (content.js: "Share it with others?") came up now.
function askShown(key) {
  statsWrite = statsWrite.then(async () => {
    const { askLast } = await chrome.storage.local.get('askLast');
    await chrome.storage.local.set({ askLast: SubSettings.askMark(askLast, String(key)) });
  }).catch(() => {});
}

// ---------- messages ----------

// Frames of a tab that show subtitles, kept in session storage too: the worker
// may sleep while a video plays, and shortcuts are forwarded by this list.
const frames = new Map(); // tabId -> Promise of a Set of frameIds

function getFrames(tabId) {
  if (!frames.has(tabId)) {
    frames.set(tabId, chrome.storage.session.get('frames:' + tabId)
      .then((got) => new Set(got['frames:' + tabId] || []), () => new Set()));
  }
  return frames.get(tabId);
}

function dropFrames(tabId) {
  frames.delete(tabId);
  chrome.storage.session.remove('frames:' + tabId).catch(() => {});
}

// ---------- Live subtitles (beta): from what the tab says ----------

// The popup's Live button hands over a stream ID for the tab's sound.
// offscreen.js listens and writes the speech down with Whisper on this
// computer (free, open source); each line it heard comes here, is translated
// with the translator chosen in the popup (Google, or the AI: also a local
// model) and goes to the video (content.js, 'live-line'). One tab at a time.
// mode 'live': translated lines while you watch, the sound plays on.
// mode 'transcribe': you don't hear the tab; Whisper's lines in the spoken
// language are kept, and when the video ends the whole transcript goes to the
// translation queue (Improve with the AI), with a notification once it's done.
let live = null; // { tabId, mode, to, cfg (null: Google), lang, arrived, next, done: Map(index -> lines), before: [] }

async function liveTranslator() {
  const p = await SubSettings.loadTranslation();
  const cfg = p.translator === 'google' ? null : await aiConfig();
  if (cfg && !cfg.model) throw new Error(tr('Choose a model in the extension popup.'));
  return { cfg, to: p.translateTo };
}

const liveRun = (tabId, mode, cfg, to) => ({ tabId, mode, cfg, to, lang: '', arrived: 0, next: 0, done: new Map(), before: [] });

async function openOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  await chrome.offscreen.createDocument({ url: 'offscreen.html', reasons: ['USER_MEDIA'], justification: 'Live subtitles: listen to the tab the user picked and write down the speech.' });
}
// That page closes itself when it has had nothing to do for a while (offscreen.js rest).
// Asked just as it goes, it doesn't answer: then a new one is asked.
async function askOffscreen(msg) {
  for (let i = 0; ; i++) {
    await openOffscreen();
    const r = await chrome.runtime.sendMessage(Object.assign({ target: 'offscreen' }, msg)).catch(() => null);
    if (r || i > 1) return r;
    await sleep(300);
  }
}

// The 30-second sample (content.js): only the model gets ready here, the page listens itself.
async function sampleLoad(tabId, frameId) {
  if (live || (await chrome.storage.session.get('live')).live) return { ok: false, busy: true };
  const { model } = await cardSpeechModel();
  // Nothing was picked in the popup yet: it shows this one from now on, and uses it too.
  const { audioModel } = await chrome.storage.local.get('audioModel');
  if (!audioModel && model === SubSettings.AUDIO_MODELS.small) await SubSettings.saveTranslation({ audioModel: 'small' });
  const r = await askOffscreen({ type: 'sample-load', tabId, frameId, model });
  return { ok: !!r };
}

// inPage: { frameId } when started from the card over the video. That frame's player gives the
// sound (content.js pageSound), so no streamId from the popup is needed.
async function liveStart(tabId, streamId, mode, inPage) {
  await liveStop();
  mode = mode === 'transcribe' ? 'transcribe' : 'live';
  // Transcribing translates only at the end, in the queue: the model is checked there.
  const prefs = await SubSettings.loadTranslation();
  const { cfg, to } = mode === 'live' ? await liveTranslator() : { cfg: null, to: prefs.translateTo };
  const model = inPage ? (await cardSpeechModel()).model : SubSettings.AUDIO_MODELS[prefs.audioModel] || SubSettings.AUDIO_MODELS[SubSettings.TRANSLATION.audioModel];
  const r = await askOffscreen({ type: 'live-capture-start', tabId, streamId, silent: mode === 'transcribe', model, inPage: !!inPage });
  if (!r || !r.ok) throw new Error((r && r.error) || 'Could not listen to this tab.');
  live = liveRun(tabId, mode, cfg, to);
  // The episode's own address and name, now: when the video ends, many sites
  // have already gone back to the series page (and the player may sit in a frame).
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab) Object.assign(live, { page: tab.url, title: tab.title });
  live.inPage = !!inPage;
  // The tab goes silent, not the video: Chrome slows down a tab in the background whose video is muted itself.
  const hush = !!inPage && !(tab && tab.mutedInfo && tab.mutedInfo.muted);
  if (hush) await chrome.tabs.update(tabId, { muted: true }).catch(() => {});
  await chrome.storage.session.set({ live: { tabId, mode, page: live.page, title: live.title, inPage: live.inPage, hush } });
  // A long film: the Mac shouldn't fall asleep halfway (the screen may).
  if (mode === 'transcribe') chrome.power.requestKeepAwake('system');
  chrome.tabs.sendMessage(tabId, { type: 'live-on', to, mode, inPage: !!inPage }, inPage ? { frameId: inPage.frameId } : {}).catch(() => {});
}

async function liveStop(error) {
  const was = live;
  live = null;
  const kept = await chrome.storage.session.get('live').catch(() => ({}));
  const tabId = was ? was.tabId : kept.live && kept.live.tabId;
  await chrome.storage.session.remove('live').catch(() => {});
  chrome.power.releaseKeepAwake();
  if (kept.live && kept.live.hush) await chrome.tabs.update(tabId, { muted: false }).catch(() => {});
  if (await chrome.offscreen.hasDocument().catch(() => false)) {
    await chrome.runtime.sendMessage({ target: 'offscreen', type: 'live-capture-stop' }).catch(() => {});
  }
  if (tabId != null) {
    if (error) await chrome.storage.session.set({ liveError: { tabId, error } });
    chrome.tabs.sendMessage(tabId, { type: 'live-off', error: error || '' }).catch(() => {});
  }
}

// What Whisper heard in one piece of sound: parts [{ text, from, to }] (ms
// from saidAt, by Whisper's own timestamps). Live: translated side by side
// with the next pieces. Sent on in the order they were said.
// This worker may have been put to sleep while listening (a long pause: no
// sound, no messages): the run comes back from session storage, with the
// language Whisper heard, and carries on from here.
let liveWaking = null;
async function liveBack(tabId) {
  if (live) return live.tabId === tabId ? live : null;
  if (!liveWaking) liveWaking = (async () => {
    const s = await chrome.storage.session.get('live').catch(() => ({}));
    if (!s.live || live) return;
    const mode = s.live.mode || 'live';
    const { cfg, to } = mode === 'live' ? await liveTranslator().catch(() => ({})) : { cfg: null, to: (await SubSettings.loadTranslation()).translateTo };
    if (!to) { await liveStop(); return; }
    if (!live) live = Object.assign(liveRun(s.live.tabId, mode, cfg, to), { page: s.live.page, title: s.live.title, inPage: s.live.inPage, lang: s.live.lang || '' });
  })().finally(() => { liveWaking = null; });
  await liveWaking;
  return live && live.tabId === tabId ? live : null;
}

async function liveHeard(msg) {
  const run = await liveBack(msg.tabId);
  if (!run) return;
  const index = run.arrived++;
  let parts = (msg.parts && msg.parts.length) ? msg.parts : (msg.text ? [{ text: msg.text, from: 0, to: msg.ms }] : []);
  if (parts.length && run.mode === 'live') {
    const before = run.before.slice();
    run.before.push(parts.map((p) => p.text).join(' '));
    if (run.before.length > 4) run.before.shift();
    try {
      const texts = await liveTranslate(run, parts.map((p) => p.text), before);
      parts = parts.map((p, i) => Object.assign({}, p, { text: texts[i] || p.text, orig: p.text }));
    } catch (e) {
      if (/API key|not accepted|Choose a model|Can’t reach|refused/i.test(e.message)) { if (live === run) liveStop(e.message); return; }
      console.warn('Live subtitles:', e.message); // the original then: better than nothing
    }
  }
  run.done.set(index, { parts, saidAt: msg.saidAt, ms: msg.ms });
  while (run.done.has(run.next)) {
    const got = run.done.get(run.next);
    run.done.delete(run.next);
    run.next++;
    if (got.parts.length && live === run) chrome.tabs.sendMessage(run.tabId, Object.assign({ type: 'live-line', mode: run.mode, inPage: run.inPage }, got)).catch(() => {});
  }
}

// Transcribing: the video ended (or Stop was pressed). The last words are
// written down, the page hands over every line, and they go to the queue.
let finishing = null;
function liveFinish(tabId) {
  if (!live || live.tabId !== tabId || live.mode !== 'transcribe') return Promise.resolve({ ok: false });
  if (finishing) return finishing;
  const run = live;
  finishing = (async () => {
    await chrome.runtime.sendMessage({ target: 'offscreen', type: 'live-flush' }).catch(() => {});
    for (let i = 0; i < 50 && run.next < run.arrived; i++) await sleep(100);
    const got = await chrome.tabs.sendMessage(tabId, { type: 'live-collect' }).catch(() => null);
    const lines = (got && got.lines) || [];
    if (!lines.length) { await liveStop(tr('Nothing was said that could be written down.')); return { ok: false }; }
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    // The language set now: it may have changed while the video played.
    const to = (await SubSettings.loadTranslation()).translateTo || run.to;
    // Ended long before the video did: the name says how far it got.
    // The page's own name for the video (content.js videoName), and the episode's
    // address when the site kept playing it under the series page.
    const page = (got && got.named) || run.page || (got && got.page);
    await addToQueue({ lines, lang: to, title: (got && got.name) || run.title || (got && got.title) || (tab && tab.title) || '', short: got && got.short, dur: got && got.dur, fileName: run.lang ? 'whisper.' + run.lang + '.srt' : 'whisper.srt', notify: true, spoken: run.lang, audio: true, page }, tabId);
    countAudio(page, lines);
    await liveStop();
    chrome.tabs.sendMessage(tabId, { type: 'live-queued', lines: lines.length }).catch(() => {});
    return { ok: true, lines: lines.length };
  })().finally(() => { finishing = null; });
  return finishing;
}

// Another language or translator chosen while listening (popup, or the card
// over the video): live lines from now on are in it, and the page asks for
// the ones already shown again ('live-retranslate'). No reload needed.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !live || live.mode !== 'live') return;
  if (!['translateTo', 'translator', 'geminiModel', 'claudeModel', 'openaiModel', 'localModel', 'localUrl'].some((k) => changes[k])) return;
  const run = live;
  try {
    const { cfg, to } = await liveTranslator();
    if (live !== run) return;
    const langChanged = to !== run.to;
    run.cfg = cfg;
    run.to = to;
    if (langChanged) chrome.tabs.sendMessage(run.tabId, { type: 'live-lang', to }).catch(() => {});
  } catch (e) { /* e.g. no model chosen yet: keep translating as before */ }
});

// ---------- notifications (only once allowed in the popup) ----------

async function notify(id, title, message) {
  // "Notify me when ready" in the popup (Audio settings).
  if ((await chrome.storage.local.get('audioNotify')).audioNotify === false) return;
  if (!chrome.notifications || !(await chrome.permissions.contains({ permissions: ['notifications'] }).catch(() => false))) return;
  chrome.notifications.create(id, { type: 'basic', iconUrl: 'icons/icon128.png', title, message, priority: 1 });
}
if (chrome.notifications) chrome.notifications.onClicked.addListener((id) => {
  if (id.startsWith('queue-done:')) openQueue().catch(() => {});
  else if (id.startsWith('live-paused:')) chrome.tabs.update(Number(id.split(':')[1]), { active: true }).catch(() => {});
  chrome.notifications.clear(id);
});
// A transcript from the background mode finished in the queue: say so.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !changes.batchQueue) return;
  const was = new Map(((changes.batchQueue.oldValue || {}).jobs || []).map((j) => [j.id, j.status]));
  for (const job of (changes.batchQueue.newValue || {}).jobs || []) {
    if (!job.notify || job.status === was.get(job.id)) continue;
    if (job.status === 'done') notify('queue-done:' + job.id, tr('Subtitles from the audio are ready'),
      [job.title || job.name, SubSettings.languageName(job.lang), job.model ? tr('improved with {model}', { model: job.model }) : 'Google'].join(' · '));
    else if (job.status === 'error') notify('queue-done:' + job.id, tr('Translation stopped'), (job.title || job.name) + ': ' + job.error);
  }
});

async function liveTranslate(run, texts, before) {
  if (!run.cfg) {
    // Google's address takes HTML.
    const html = texts.map((t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
    const got = (await translateTexts(html, run.to)).texts;
    return got.map((g) => String(g || '').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&').trim());
  }
  const lang = englishName(run.to);
  const out = [];
  for (const text of texts) {
    const said = await aiChat(run.cfg, {
      model: run.cfg.model,
      temperature: noTemperature.has(run.cfg.model) ? undefined : 0.2,
      messages: [
        { role: 'system', content: 'You translate live subtitles of a video into ' + lang + '. Reply with the translation of the line only, nothing else (if it is already ' + lang + ', repeat it).' +
          (before.length ? '\nEarlier lines, for context only:\n' + before.map((l) => '- ' + l).join('\n') : '') },
        { role: 'user', content: text },
      ],
    }, AbortSignal.timeout(run.cfg.kind === 'local' ? 120000 : 30000));
    out.push(said.trim());
    before = before.concat(text).slice(-4);
  }
  return out;
}

chrome.tabs.onRemoved.addListener((tabId) => {
  if (live && live.tabId === tabId) liveStop();
});

// Snap Translate, the creator's other extension, asks whether Subtitle Overlay is
// installed, so it doesn't suggest it. That is the only thing answered to other extensions.
chrome.runtime.onMessageExternal.addListener((msg, sender, reply) => {
  if (msg && msg.type === 'hello') reply({ app: 'subtitle-overlay' });
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const tabId = msg.tabId != null ? msg.tabId : sender.tab && sender.tab.id;
  switch (msg.type) {
    case 'ping':
      // The popup checks that this worker is alive (see deadCard in popup.js).
      reply({ ok: true });
      return;

    case 'live-start':
      // The popup's Live button: msg.streamId from chrome.tabCapture for msg.tabId.
      liveStart(msg.tabId, msg.streamId, msg.mode).then(() => reply({ ok: true }), (e) => { liveStop(); reply({ ok: false, error: e.message }); });
      return true;

    case 'live-start-page':
      liveStart(tabId, '', 'transcribe', { frameId: sender.frameId || 0 }).then(() => reply({ ok: true }), (e) => { liveStop(); reply({ ok: false, error: e.message }); });
      return true;

    case 'sample-load':
      sampleLoad(tabId, sender.frameId || 0).then(reply, (e) => reply({ ok: false, error: e.message }));
      return true;

    case 'sample-progress':
    case 'sample-done':
    case 'sample-failed':
      if (sender.url && sender.url.endsWith('/offscreen.html')) chrome.tabs.sendMessage(msg.tabId, msg, { frameId: msg.frameId }).catch(() => {});
      return;

    case 'live-stop':
      // Transcribing: Stop sends what is written down so far to the queue.
      liveBack(tabId).then((run) => (run && run.mode === 'transcribe' ? liveFinish(tabId) : liveStop())).then(() => reply({ ok: true }));
      return true;

    case 'live-retranslate':
      // The lines already shown, into the language just chosen (content.js).
      if (!live || live.tabId !== tabId || live.mode !== 'live') return reply({ ok: false });
      liveTranslate(live, msg.texts, []).then((texts) => reply({ ok: true, to: live && live.to, texts }), (e) => reply({ ok: false, error: e.message }));
      return true;

    case 'live-finish':
      // The video ended (content.js).
      liveBack(tabId).then(() => liveFinish(tabId));
      return;

    case 'live-gone':
      // The page was reloaded or left (content.js): the tab gets its sound back.
      liveBack(tabId).then((run) => run && liveStop());
      return;

    case 'live-alive':
      // Transcribing, also while paused (content.js, every 20 s): each message
      // keeps this worker awake, so nothing has to be woken up when Play is pressed.
      // The queue may have let the computer sleep meanwhile (batch.js): ask again.
      liveBack(tabId).then((run) => run && run.mode === 'transcribe' && chrome.power.requestKeepAwake('system'));
      return;

    case 'live-paused':
      // Transcribing, and the video stopped playing for a while (content.js).
      liveBack(tabId).then((run) => run && notify('live-paused:' + tabId, tr('Transcribing waits'), tr('The video stopped playing at {time}. Transcription continues when it plays again.', { time: msg.time })));
      return;

    case 'live-state':
      chrome.storage.session.get(['live', 'liveError']).then((s) => {
        const err = s.liveError && s.liveError.tabId === msg.tabId ? s.liveError.error : '';
        if (err) chrome.storage.session.remove('liveError');
        // From storage too: this worker may have slept through a long pause.
        const run = live || s.live;
        reply({ on: !!(run && run.tabId === msg.tabId), mode: run && run.tabId === msg.tabId ? run.mode : '', error: err });
      });
      return true;

    case 'live-heard':
      if (sender.url && sender.url.endsWith('/offscreen.html')) liveHeard(msg);
      return;

    case 'live-progress':
      // Whisper's first download, then "ready": shown over the video.
      liveBack(msg.tabId).then((run) => {
        if (!run) return;
        if (msg.language && run.lang !== msg.language) {
          run.lang = msg.language;
          // Kept for a worker that wakes up again later (liveBack): the file is named for it.
          chrome.storage.session.get('live').then((s) => s.live && s.live.tabId === msg.tabId && chrome.storage.session.set({ live: Object.assign(s.live, { lang: msg.language }) })).catch(() => {});
        }
        chrome.tabs.sendMessage(msg.tabId, Object.assign({}, msg, { type: 'live-progress' })).catch(() => {});
      });
      return;

    case 'live-failed':
      // A big speech model that won't start (too little graphics memory, say): say what to do about it.
      if (msg.big) console.warn(msg.error);
      if (live && live.tabId === msg.tabId) liveStop(msg.big ? tr('The chosen speech model could not start on this computer. Pick a smaller one under Audio settings.') : msg.error);
      return;

    case 'live-ended':
      if (live && live.tabId === msg.tabId) liveStop();
      return;

    case 'ui-strings':
      SubI18n.read(msg.lang).then(reply, () => reply(null));
      return true;
    case 'recent-found':
      // A page script that just started: files the player loaded in the last minute.
      // all: any time (YouTube's CC button turned on asks for its captions again).
      getTab(tabId).then((t) => reply(visibleItems(t)
        .filter((i) => (i.kind === 'file' || i.segments) && (msg.all || Date.now() - (i.loadedAt || i.time) < FOUND_FRESH_MS))
        .map(foundItem)));
      return true;

    case 'yt-captions': {
      // A caption file YouTube's player just received (youtube-hook.js via content.js).
      if (!sender.tab || !YT_CAPTIONS.test(msg.url)) return;
      const cues = SubLib.parseYouTube(msg.text);
      if (!cues || !cues.length) return;
      const y = ytInfo(msg.url);
      addItem(tabId, { kind: 'file', url: msg.url, frameId: sender.frameId, lang: y.lang, yt: y.v || 'video', body: msg.text, asr: y.asr,
        tracks: Array.isArray(msg.tracks) ? msg.tracks.slice(0, 200) : undefined,
        name: y.asr ? 'YouTube auto-captions' : 'YouTube captions' });
      return;
    }

    case 'page-subtitles': {
      // A TTML file the Netflix player just received (netflix-hook.js via content.js).
      // Its address tells nothing and may work only once, so it is kept as WebVTT
      // under a name of its own: each language and version is a separate entry.
      if (!sender.tab || !NETFLIX_PAGE.test(sender.tab.url || '')) return;
      const cues = SubLib.parseTTML(msg.text);
      if (!cues || !cues.length) return;
      const lang = SubLib.headerLanguage(msg.text);
      const title = NETFLIX_PAGE.exec(sender.tab.url)[1];
      addItem(tabId, { kind: 'file', url: 'https://www.netflix.com/subtitles/netflix-' + title + (lang ? '-' + lang : '') + '-' + cues.length + '.vtt',
        frameId: sender.frameId, lang, body: SubLib.toVTT(cues), name: 'Netflix subtitles' });
      return;
    }

    case 'nf-tracks': {
      // The subtitle languages in the Netflix player's manifest (netflix-hook.js).
      // Kept for a few titles: the player may fetch the next episode's early.
      if (!sender.tab || !/^https:\/\/www\.netflix\.com\//.test(sender.tab.url || '') || !Array.isArray(msg.tracks)) return;
      getTab(tabId).then((t) => {
        const list = (t.netflix || []).filter((m) => m.movieId !== String(msg.movieId));
        list.unshift({ movieId: String(msg.movieId), tracks: msg.tracks.slice(0, 120), time: Date.now() });
        t.netflix = list.slice(0, 4);
        chrome.storage.session.set({ ['cap:' + tabId]: t }).catch(() => {});
      });
      return;
    }

    case 'site-tracks': {
      // Prime Video's subtitle files for the title playing (prime-hook.js).
      // Only the newest list is kept: it belongs to what is on screen.
      if (!sender.tab || !PRIME_PAGE.test(sender.tab.url || '') || !Array.isArray(msg.tracks)) return;
      const tracks = msg.tracks.slice(0, 150).filter((x) => x && typeof x.lang === 'string' && Array.isArray(x.urls))
        .map((x) => ({ lang: x.lang, name: String(x.name || ''), cc: !!x.cc, forced: !!x.forced, urls: x.urls.filter((u) => /^https:/.test(u)).slice(0, 3) }));
      getTab(tabId).then((t) => {
        t.site = { site: 'Prime Video', id: String(msg.id || ''), tracks, time: Date.now() };
        chrome.storage.session.set({ ['cap:' + tabId]: t }).catch(() => {});
      });
      return;
    }

    case 'not-subs':
      // Only a greeting (content.js: onlyGreeting): the tab has no subtitles after all.
      getTab(tabId).then((t) => { t.items = t.items.filter((i) => i.id !== msg.id); saveTab(tabId); });
      return;

    case 'listed-track':
      listedTrack(tabId, msg.dur, msg.reddit).then(reply, () => reply(null));
      return true;

    case 'no-subs-check':
      // Before the "no subtitles" card (content.js): does this tab have any after all (found, or only
      // listed in the stream), is a tab being listened to already (one at a time), and the stream's spoken languages.
      // download: what the speech model would download first ('' when it's here already).
      Promise.all([getTab(tabId), chrome.storage.session.get('live'), cardSpeechModel()]).then(([t, s, m]) => reply({
        download: m.here ? '' : m.model.size,
        subs: visibleItems(t).length > 0 || !!(t.site && t.site.tracks.length) || (t.netflix || []).some((m) => m.tracks.length),
        listening: !!s.live, audio: t.audio || [],
      }), () => reply(null));
      return true;

    case 'native-track':
      // Subtitles the site itself has in this language: used as they are instead
      // of a translation. Replies { ok, text (WebVTT), name, site } or { ok: false }.
      nativeTrack(tabId, sender.tab && sender.tab.url, msg.lang).then(reply, () => reply({ ok: false }));
      return true;

    case 'site-langs':
      siteLangs(tabId, sender.tab && sender.tab.url).then(reply, () => reply([]));
      return true;

    case 'sdh-track':
      // Captions for the deaf in any language (yours, English, any other), to
      // translate when yours has none. Replies like native-track, with lang.
      nativeTrack(tabId, sender.tab && sender.tab.url, msg.lang, true).then(reply, () => reply({ ok: false }));
      return true;

    case 'site-off':
      // Turned off from the popup: forget what this tab found and clear the badge.
      clearTab(tabId);
      return;

    case 'get-captured':
      // file: the name it gets on the video, so the popup knows which one is there.
      getTab(tabId).then((t) => reply(visibleItems(t).map((i) => Object.assign({}, i, { file: fileName(i) }))));
      return true;

    case 'item-details':
      (async () => {
        const t = await getTab(tabId);
        const item = t.items.find((i) => i.id === msg.id);
        if (!item) return reply({ ok: false, error: tr('This file is gone. Reload the page.') });
        if (item.details) return reply({ ok: true, details: item.details });
        try {
          let details;
          if (item.kind === 'hls') {
            const text = await fetchText(item.url, tabId, item.frameId);
            details = { pieces: text.includes('#EXTINF') ? segmentUrls(text, item.url).length : null };
          } else if (item.kind === 'dash') {
            // Only the manifest is read here; the pieces download when the track is used.
            const track = SubLib.dashTracks(await fetchText(item.mpd, tabId, item.frameId), item.mpd).find((x) => x.key === item.track);
            details = { pieces: track && track.parts ? track.parts.length : null };
          } else {
            const { bytes, cues } = await loadItem(tabId, item);
            const text = SubLib.decode(bytes, 'auto').text;
            if (!item.lang) item.lang = SubLib.headerLanguage(text);
            details = { count: cues.length, preview: SubLib.preview(cues) };
            // Just "zh": which Chinese it is, so the popup offers a translation into the other one.
            const zh = SubLib.zhCode(item.lang, text);
            if (zh !== item.lang) details.lang = zh;
          }
          item.details = details;
          saveTab(tabId);
          reply({ ok: true, details, lang: item.lang });
        } catch (e) {
          reply({ ok: false, error: e.message });
        }
      })();
      return true;

    case 'find-ads':
      findAds(tabId, msg.id).catch(() => {});
      return;

    case 'fetch-item':
      (async () => {
        const t = await getTab(tabId);
        const item = t.items.find((i) => i.id === msg.id);
        if (!item) return reply({ ok: false, error: tr('This file is gone. Reload the page.') });
        try {
          const { bytes, cues } = await loadItem(tabId, item, tellProgress(msg, sender));
          if (!cues.length) throw new Error(tr('No subtitle lines found.'));
          if (item.kind === 'hls' || item.kind === 'dash') {
            item.details = Object.assign({}, item.details, { count: cues.length, preview: SubLib.preview(cues) });
            saveTab(tabId);
          }
          reply({ ok: true, b64: SubLib.bytesToBase64(bytes), name: fileName(item), lang: item.lang || '', count: cues.length, asr: !!item.asr });
        } catch (e) {
          reply({ ok: false, error: e.message });
        }
      })();
      return true;

    case 'load-font':
      // Czech and Vietnamese letters always, plus the alphabet of the language you translate into.
      SubSettings.loadTranslation().then(({ translateTo }) => {
        const subset = SubSettings.SUBSETS[SubSettings.language(translateTo)[2]] || '';
        const key = msg.family + '|' + subset;
        if (!fontCache.has(key)) {
          fontCache.set(key, loadFont(msg.family, subset).catch((e) => { fontCache.delete(key); throw e; }));
        }
        return fontCache.get(key);
      }).then((faces) => reply({ ok: true, faces }), (e) => reply({ ok: false, error: e.message }));
      return true;

    case 'flag-font': // lib/flags.js on a website (Windows only)
      if (!flagFont) {
        flagFont = fetch(chrome.runtime.getURL('lib/vendor/flags/TwemojiCountryFlags.woff2'))
          .then((r) => r.arrayBuffer()).then((b) => SubLib.bytesToBase64(new Uint8Array(b)));
        flagFont.catch(() => { flagFont = null; });
      }
      flagFont.then((b64) => reply({ ok: true, b64 }), (e) => reply({ ok: false, error: e.message }));
      return true;

    case 'open-translator':
      chrome.tabs.create({ url: TRANSLATOR_URL });
      return;

    // Shared improved subtitles (~/subtitle-share). Every problem is just "nothing found / not sent".
    case 'share-find':
      shareFind(msg.src, msg.lang).then(reply, () => reply(null));
      return true;
    case 'share-send':
      shareSend(msg.job).then(reply, (e) => reply({ ok: false, error: e.message }));
      return true;
    case 'share-report':
      shareCall('/report', { id: msg.id }).then(reply, () => reply({ ok: false }));
      return true;
    case 'share-delete':
      shareCall('/delete', {}).then(async (r) => { if (r && r.ok) await chrome.storage.local.set({ shareCount: 0 }); reply(r); }, (e) => reply({ ok: false, error: e.message }));
      return true;

    case 'add-to-queue':
      // "Add to queue" in the popup or in the card over the video.
      addToQueue(msg, tabId).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: e.message }));
      return true;

    case 'open-ai-settings':
      // "Show settings" over the video: the popup opens at its AI settings (popup.js aiNudge), or
      // the page says where to click when Chrome doesn't open it (no toolbar in sight).
      chrome.storage.local.set({ aiNudge: Date.now() })
        .then(() => chrome.action.openPopup({ windowId: sender.tab.windowId }))
        .then(() => reply({ ok: true }), () => reply({ ok: false }));
      return true;

    case 'open-queue':
      openQueue(typeof msg.review === 'string' && msg.review.startsWith('lib:') ? msg.review : '').catch(() => {});
      return;

    case 'translate':
      translateTexts(msg.texts, msg.to, (done, total) => {
        // Only the frame that asked: its card shows the bar. The last batch is the answer itself.
        if (tabId != null && done < total) chrome.tabs.sendMessage(tabId, { type: 'translate-progress', to: msg.to, done, total }, { frameId: sender.frameId || 0 }).catch(() => {});
      }).then((r) => reply({ ok: true, texts: r.texts, detected: r.detected }), (e) => reply({ ok: false, error: e.message, code: 'google-' + failOf(e) }));
      return true;

    case 'report-problem':
      // "Report a problem" over the video (content.js): the site's name and its checks.
      sendProblemReport(msg.report).then(reply, () => reply({ ok: false }));
      return true;

    case 'count-video':
      // A page showed a new translation (content.js).
      countVideo(msg.page, msg.lines, msg.ai);
      return;

    case 'support-ask':
      supportAsk(msg);
      return;

    case 'ask-shown':
      askShown(msg.key);
      return;

    case 'video-site':
      // A video played on this tab (content.js): its website, for the page after removal (lib/goodbye.js).
      if (sender.tab && !sender.tab.incognito) rememberGoodbyeSite(sender.tab.url);
      return;

    case 'ai-translate': {
      // lane: a request beside the queue's own (putting back one removed line) mustn't stop its chunk.
      const key = tabId + ':' + sender.frameId + ':' + msg.to + (msg.lane ? ':' + msg.lane : '');
      const run = new AbortController();
      if (aiRuns.has(key)) aiRuns.get(key).abort();
      aiRuns.set(key, run);
      tellWaiting(run.signal, msg, sender);
      aiTranslate(msg.texts, msg.before || [], msg.to, run.signal, msg.sheet || '', msg.clean === 'audio' ? 'audio' : !!msg.clean, Array.isArray(msg.doubt) ? msg.doubt : null)
        .then((r) => reply(Object.assign({ ok: true }, r)),
          (e) => (e === STOPPED ? reply({ ok: false, stopped: true }) : aiFailure(e).then(reply)))
        .finally(() => { if (aiRuns.get(key) === run) aiRuns.delete(key); });
      return true;
    }

    // Notes on who is who, asked once before a file's first chunk. Stoppable
    // like a chunk. Any failure just means translating without them.
    case 'ai-sheet': {
      const key = tabId + ':' + sender.frameId + ':' + msg.to;
      const run = new AbortController();
      if (aiRuns.has(key)) aiRuns.get(key).abort();
      aiRuns.set(key, run);
      tellWaiting(run.signal, msg, sender);
      aiSheet(msg.texts, msg.to, run.signal, msg.earlier)
        .then((sheet) => reply({ ok: true, sheet }),
          // why: the first chunk would fail the same way, so the page can say it at once.
          (e) => (e === STOPPED ? reply({ ok: false, stopped: true }) : aiFailure(e).then((why) => reply({ ok: true, sheet: '', why }))))
        .finally(() => { if (aiRuns.get(key) === run) aiRuns.delete(key); });
      return true;
    }

    case 'ai-stop': {
      const run = aiRuns.get(tabId + ':' + sender.frameId + ':' + msg.to);
      if (run) run.abort();
      return;
    }

    // A page's own Improve pass, for the queue tab: it gives way to it and lists
    // it. Kept in session storage, one key each, as this worker can restart meanwhile.
    case 'ai-live': {
      const key = 'live:' + tabId + ':' + sender.frameId + ':' + msg.to;
      if (msg.end) chrome.storage.session.remove(key);
      else {
        chrome.storage.session.set({ [key]: { key, tabId, frameId: sender.frameId, to: msg.to, name: msg.name, page: msg.page,
          model: msg.model, done: msg.done, total: msg.total, paused: msg.paused } });
      }
      return;
    }

    case 'ai-models':
      // The popup's model list: whatever the key or the local server offers.
      aiConfig().then((cfg) => (cfg ? aiModels(cfg) : [])).then((models) => reply({ ok: true, models }), (e) => aiFailure(e).then(reply));
      return true;

    case 'ai-pull':
      // The popup's "Download": answers at once, progress goes to storage.session.
      if (!SubSettings.LOCAL_MODELS[msg.model]) { reply({ ok: false }); return; }
      pullModel(msg.model, SubSettings.LOCAL_MODELS[msg.replace] && msg.replace !== msg.model ? msg.replace : '');
      reply({ ok: true });
      return;

    case 'local-model':
      // The popup: which of its models are in Ollama and how big, or delete one ({ op: 'delete', model }).
      (msg.op === 'delete' ? deleteLocalModel(msg.model).then(() => ({ ok: true })) : localModelInfo().then((info) => Object.assign({ ok: true }, info)))
        .then(reply, (e) => reply({ ok: false, error: e.message }));
      return true;

    case 'speech-model':
      // The popup: bytes of the speech model in this browser, or delete it.
      if (msg.op === 'delete') {
        if (live) { reply({ ok: false, error: tr('Can’t delete it while it’s making subtitles.') }); return; }
        caches.delete(SPEECH_CACHE).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: e.message }));
        return true;
      }
      speechModelBytes().then((bytes) => reply({ ok: true, bytes }), (e) => reply({ ok: false, error: e.message }));
      return true;

    case 'convert-item':
      // "Download .srt" on the card over the video: the page saves the text itself.
      (async () => {
        const t = await getTab(tabId);
        const item = t.items.find((i) => i.id === msg.id);
        if (!item) return reply({ ok: false, error: tr('This file is gone. Reload the page.') });
        try {
          const { cues } = await loadItem(tabId, item, tellProgress(msg, sender));
          if (!cues.length) throw new Error(tr('No subtitle lines found.'));
          const format = msg.format === 'vtt' ? 'vtt' : 'srt';
          reply({ ok: true, count: cues.length, filename: fileName(item) + '.' + format,
            text: format === 'vtt' ? SubLib.toVTT(cues) : SubLib.toSRT(cues) });
        } catch (e) {
          reply({ ok: false, error: e.message });
        }
      })();
      return true;

    // ---- used by the DevTools panel ----

    case 'fetch-bytes':
      fetchBytes(msg.url, tabId, msg.frameId || 0)
        .then((bytes) => reply({ ok: true, b64: SubLib.bytesToBase64(bytes) }))
        .catch((e) => reply({ ok: false, error: e.message }));
      return true;

    case 'load-into-tab':
      loadIntoTab(tabId, msg.name, msg.b64).then(reply, (e) => reply({ ok: false, error: e.message }));
      return true;

    case 'subs-state': {
      if (!sender.tab) return;
      getFrames(tabId).then((set) => {
        if (msg.has) set.add(sender.frameId); else set.delete(sender.frameId);
        chrome.storage.session.set({ ['frames:' + tabId]: [...set] }).catch(() => {});
        chrome.tabs.sendMessage(tabId, { type: 'tab-subs', has: set.size > 0 }).catch(() => {});
      });
      return;
    }

    case 'forward-key':
      // A shortcut pressed in a frame without subtitles goes to the frames that have them.
      getFrames(tabId).then((set) => {
        for (const frameId of set) {
          chrome.tabs.sendMessage(tabId, { type: 'run-action', action: msg.action }, { frameId }).catch(() => {});
        }
      });
      return;
  }
});

// ---------- problem reports ----------

// Goes to the same small service as the feedback form, which counts reports per
// site for Filip's dashboard. Only the site's name (example.com) and the checks
// shown in the form, never the page address. One report per install, site,
// problem and day: the key is a hash of those with a random number kept here,
// so nothing in it points back to this computer.
const REPORT_URL = 'https://feedback.cleedek.com/report';
async function sendProblemReport(r) {
  if (!r || !r.site) return { ok: false };
  let { reportSalt } = await chrome.storage.local.get('reportSalt');
  if (!reportSalt) {
    reportSalt = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    await chrome.storage.local.set({ reportSalt });
  }
  const day = new Date().toISOString().slice(0, 10);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode([reportSalt, r.site, r.problem, day].join('|')));
  const key = [...new Uint8Array(hash)].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
  const ua = navigator.userAgentData;
  const brands = (ua && ua.brands) || [];
  const brand = brands.find((b) => !/not.?a.?brand|chromium/i.test(b.brand)) || brands.find((b) => /chromium/i.test(b.brand));
  const body = {
    ext: 'subtitle-overlay', site: String(r.site), problem: r.problem, key,
    checks: { video: !!(r.checks && r.checks.video), siteSubs: !!(r.checks && r.checks.siteSubs) },
    version: chrome.runtime.getManifest().version,
    browser: brand ? brand.brand + ' ' + brand.version : '', os: (ua && ua.platform) || '',
    lang: r.lang || '', translateTo: r.translateTo || '', note: String(r.note || '').slice(0, 1000),
    // The answers asked before sending (content.js): the player's CC button, a few chips, and an
    // email only when the person ticked "Let me know when it's fixed" and wrote one.
    cc: String(r.cc || '').slice(0, 20), details: Array.isArray(r.details) ? r.details.slice(0, 10).map(String) : [],
    email: String(r.email || '').slice(0, 254),
    // Shown in the form too: the chosen translator, its model (a known name or 'other'), the last
    // error's code, and whether these are the site's automatic captions (null: not known).
    translator: String(r.translator || ''), model: String(r.model || ''), error: String(r.error || ''),
    autoCaptions: typeof r.autoCaptions === 'boolean' ? r.autoCaptions : null,
  };
  try {
    const res = await fetch(REPORT_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { ok: res.ok };
  } catch (e) {
    return { ok: false };
  }
}

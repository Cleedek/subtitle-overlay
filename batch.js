// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// Translation queue: subtitle files translated one after another in this tab,
// with the translator chosen here or in the popup (the same setting; a local
// model is free, so it can take its time). The queue is stored, so a reload carries on where it was.
(async function () {
  'use strict';
  const { SubLib, SubSettings, SubI18n } = globalThis;
  const $ = (id) => document.getElementById(id);
  const t = SubI18n.t;
  await SubI18n.load();
  SubI18n.translatePage(document.body);

  const CHUNK = 30; // as in content.js
  // The model's mark for a transcript line that was never said ("###", sometimes as "tr: ###").
  const NOT_SAID = /^[^\p{L}\p{N}]*(tr\b[^\p{L}\p{N}]*)?#{3,}[^\p{L}\p{N}]*$/iu;
  // The model may say a line was never said, but it can't hear: a real sentence that
  // Whisper misheard reads as nonsense too. So a cut is taken only where being wrong
  // costs little: a short line heard alone over music ("doubt"), the closing words
  // Whisper makes up from captioned video, or one word said over and over.
  // Anything else keeps Whisper's words.
  const MADE_UP = /^(thank(s| you)( so much)? for watching|please subscribe|subtitles? (by|created by)|transcribed by|amara org|(skryté )?titulky (vytvořila?|připravila?|pro)|phụ đề (được tạo |do )?bởi|.*johnyx|děkuji za pozornost|cảm ơn (các bạn )?đã (xem|theo dõi)|hãy (đăng ký|subscribe))|^(the end|ending|konec|hết)$/i;
  function mayCut(line) {
    const text = SubLib.cleanText(line.text).replace(/[^\p{L}\p{N}\s]/gu, ' ').trim();
    const words = text.split(/\s+/).filter(Boolean);
    if (!words.length || MADE_UP.test(text)) return true;
    if (words.length >= 4 && new Set(words.map((w) => w.toLowerCase())).size === 1) return true;
    // The speech detector heard (almost) no talking there at all: music or noise.
    if (typeof line.speech === 'number' && line.speech < 0.05) return true;
    return !!line.doubt && words.length <= 3;
  }
  const KEY = 'batchQueue';
  const LATER_NOTE = 'Keep this tab open and the laptop lid up. The computer won’t go to sleep until the queue is done.';
  // Lines travel as HTML so <i>/<b> and line breaks survive the round trip (as in content.js).
  const toHtml = (raw) => SubLib.cleanText(raw).replace(/\n/g, '<br>');
  const fromHtml = (html) => String(html || '')
    .replace(/\s*<br\s*\/?>\s*/gi, '\n')
    .replace(/(<\/(?:i|b|u)>)\s+([.,!?;:…])/g, '$1$2')
    .trim();
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  let prefs = await SubSettings.loadTranslation();
  // A job: { id, name, lang, lines: [{ start, end, text }], out: [text | null], chunks: [start], status, error, model,
  //   retry, page, title, ahead }
  // status: 'waiting' | 'running' | 'done' | 'error'; retry: the error of a request that is asked again soon.
  // page, title: the tab it was added from with "Add to queue" (popup or the card over the video), so it can be
  // played there; source: that file's own name (YouTube's captions start with "youtube-").
  // ahead: moved above the pass started over a video (see "passes over a video").
  let jobs = [];
  let paused = false;
  let startAt = 0; // "Start later": paused until then (ms), 0 = no time set
  async function loadJobs() {
    const stored = (await chrome.storage.local.get(KEY))[KEY] || {};
    jobs = Array.isArray(stored.jobs) ? stored.jobs : [];
    paused = !!stored.paused;
    startAt = (paused && stored.startAt) || 0;
    for (const j of jobs) {
      if (j.status === 'running') j.status = 'waiting';
      j.retry = '';
    }
  }
  await loadJobs();
  // Improve passes running over videos, as the background keeps them: { key, tabId, frameId, to, name, page, model, done, total, paused }
  const LIVE = 'live:';
  const liveNow = await chrome.storage.session.get(null);
  let live = Object.keys(liveNow).filter((k) => k.startsWith(LIVE)).sort().map((k) => liveNow[k]);
  let current = null; // the job a request is out for
  let mine = false; // this tab runs the queue (another open copy only shows it)
  // Files the popup added ("Add to queue"), one storage key each, until the copy that runs the queue takes them.
  const INBOX = 'queue:';
  // A file removed or moved in a copy that doesn't run the queue, for the copy that does.
  const EDIT = 'queueEdit';
  const LOCK = 'translation-queue';

  const aiOf = () => SubSettings.AI[prefs.translator]; // undefined for Google
  const isAi = () => !!aiOf();
  const modelName = () => (aiOf() && prefs[aiOf().model]) || '';

  async function save() {
    try { await chrome.storage.local.set({ [KEY]: { jobs, paused, startAt } }); }
    catch (e) { say(t('Couldn’t save the queue: {error}', { error: e.message }), true); }
    checkLive();
    wakeUp();
  }
  function say(text, error) {
    $('msg').hidden = !text;
    $('msg').textContent = text || '';
    $('msg').classList.toggle('error', !!error);
  }

  // ---------- settings ----------

  const cap = (s) => s.charAt(0).toLocaleUpperCase(SubI18n.lang) + s.slice(1);
  $('lang').replaceChildren(...SubSettings.LANGUAGES.map(([code]) => {
    const o = el('option', '', (SubSettings.flag(code) + ' ' + cap(SubSettings.languageName(code))).trim());
    o.value = code;
    return o;
  }));
  $('lang').value = prefs.translateTo;
  $('lang').addEventListener('change', () => SubSettings.saveTranslation({ translateTo: $('lang').value }));
  $('aiSaveFile').checked = prefs.aiSaveFile;
  $('aiSaveFile').addEventListener('change', () => SubSettings.saveTranslation({ aiSaveFile: $('aiSaveFile').checked }));
  keepPicker($('keepFor'));
  $('keepFor').value = prefs.keepFor;
  $('keepFor').addEventListener('change', () => SubSettings.saveTranslation({ keepFor: $('keepFor').value }));

  // "Keep improved subtitles": Don't keep, 1 day … Forever.
  function keepPicker(select) {
    const names = { off: t('Don’t keep'), 1: t('1 day'), 7: t('7 days'), 30: t('1 month'), 90: t('3 months'), forever: t('Forever') };
    select.replaceChildren(...SubSettings.KEEP_FOR.map((v) => { const o = el('option', '', names[v]); o.value = v; return o; }));
  }

  // ---------- translator: the popup's setting, switchable here ----------

  const HINTS = {
    google: 'Fast and free. Translates line by line.',
    gemini: 'Rewrites Google’s lines with the whole scene in mind. Needs your Gemini API key.',
    claude: 'Rewrites Google’s lines with the whole scene in mind. Needs your Claude API key.',
    openai: 'Rewrites Google’s lines with the whole scene in mind. Needs your OpenAI API key.',
    local: 'A model on this computer: free and private, but slower. Needs Ollama or LM Studio; its address is set in the extension popup.',
  };
  const PLACEHOLDERS = { gemini: 'AIza…', claude: 'sk-ant-…', openai: 'sk-…' };
  function aiMsg(text, isError) {
    $('aiMsg').hidden = !text;
    $('aiMsg').textContent = text || '';
    $('aiMsg').classList.toggle('error', !!isError);
  }

  // The model list comes from the key or the local server (as in the popup).
  let modelsAsked = 0;
  let modelsFor = '';
  async function loadModels() {
    const ask = ++modelsAsked;
    const ai = aiOf();
    modelsFor = prefs.translator + '|' + (ai.key ? prefs[ai.key] : prefs.localUrl);
    // The model in use stays readable while the list loads, instead of an empty box.
    $('aiModel').replaceChildren(...(prefs[ai.model] ? [Object.assign(el('option', '', prefs[ai.model]), { value: prefs[ai.model] })] : []));
    $('aiModel').disabled = true;
    aiMsg(t('Loading models…'));
    const res = await chrome.runtime.sendMessage({ type: 'ai-models' }).catch((e) => ({ ok: false, error: e.message }));
    if (ask !== modelsAsked) return;
    // A key that wasn't accepted can be replaced right here.
    if (ai.key && (!res || !res.ok || !res.models.length)) $('keyRow').hidden = false;
    if (!res || !res.ok) return aiMsg(res ? res.error : t('Translation failed.'), true);
    if (!res.models.length) {
      return aiMsg(prefs.translator === 'local' ? t('No models installed. In Terminal run: ollama pull gemma3:12b') : t('No models found for this key.'), true);
    }
    $('aiModel').replaceChildren(...res.models.map((m) => Object.assign(el('option', '', m), { value: m })));
    $('aiModel').disabled = false;
    const saved = prefs[ai.model];
    const pick = SubSettings.pickModel(prefs.translator, res.models, saved, prefs.translateTo, prefs.localSize);
    $('aiModel').value = pick;
    aiMsg('');
    if (pick !== saved) await SubSettings.saveTranslation({ [ai.model]: pick });
  }

  function showTranslator() {
    const ai = aiOf();
    $('aiOn').checked = !!ai;
    $('aiPicker').hidden = !ai;
    for (const b of document.querySelectorAll('[data-translator]')) {
      const on = b.dataset.translator === prefs.translator;
      b.setAttribute('aria-checked', String(on));
      b.setAttribute('aria-selected', String(on));
    }
    $('translatorHint').textContent = t(HINTS[ai ? prefs.translator : 'google']);
    const needsKey = !!(ai && ai.key && !prefs[ai.key]);
    $('keyRow').hidden = !needsKey;
    if (ai && ai.key) $('aiKey').placeholder = PLACEHOLDERS[prefs.translator];
    $('modelRow').hidden = !ai || needsKey;
    if (!ai || needsKey) { modelsAsked++; aiMsg(''); return; }
    // Ask the server again only when the translator, key or address changed.
    if (modelsFor !== prefs.translator + '|' + (ai.key ? prefs[ai.key] : prefs.localUrl)) loadModels();
    else if (prefs[ai.model] && $('aiModel').value !== prefs[ai.model]) $('aiModel').value = prefs[ai.model];
  }
  for (const b of document.querySelectorAll('[data-translator]')) {
    b.addEventListener('click', () => SubSettings.saveTranslation({ translator: b.dataset.translator, aiPick: b.dataset.translator }));
  }
  // Off = Google alone. On = the model picked last time (Local at first), as in the popup.
  $('aiOn').addEventListener('change', () => {
    const known = prefs.aiPick === 'local' || !!SubSettings.AI[prefs.aiPick];
    SubSettings.saveTranslation({ translator: $('aiOn').checked ? (known ? prefs.aiPick : 'local') : 'google' });
  });
  $('aiKey').addEventListener('change', () => {
    const v = $('aiKey').value.trim();
    if (v && aiOf() && aiOf().key) SubSettings.saveTranslation({ [aiOf().key]: v });
    $('aiKey').value = '';
  });
  $('aiModel').addEventListener('change', () => SubSettings.saveTranslation({ [aiOf().model]: $('aiModel').value }));
  showTranslator();

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const k of Object.keys(SubSettings.TRANSLATION)) {
      if (changes[k]) prefs[k] = changes[k].newValue != null ? changes[k].newValue : SubSettings.TRANSLATION[k];
    }
    if (changes.translateTo) $('lang').value = prefs.translateTo;
    if (changes.aiSaveFile) $('aiSaveFile').checked = prefs.aiSaveFile;
    if (changes.keepFor) $('keepFor').value = prefs.keepFor;
    if (Object.keys(changes).some((k) => k.startsWith('lib:'))) renderSaved();
    showTranslator();
    showLid();
    // Another open copy of this page runs the queue: show what it does.
    if (changes[KEY] && !mine) {
      const v = changes[KEY].newValue || {};
      jobs = v.jobs || [];
      paused = !!v.paused;
      startAt = v.startAt || 0;
      render();
    }
    const added = Object.keys(changes).filter((k) => k.startsWith(INBOX) && changes[k].newValue);
    if (added.length) { if (mine) takeInbox(added); else run(); }
    if (changes[EDIT] && changes[EDIT].newValue && mine) edit(changes[EDIT].newValue);
  });

  // The popup's files join the end of the queue. Only the copy that runs the
  // queue takes them: another copy's list would be overwritten by its next save.
  async function takeInbox(keys) {
    const got = keys ? await chrome.storage.local.get(keys)
      : Object.fromEntries(Object.entries(await chrome.storage.local.get(null)).filter(([k]) => k.startsWith(INBOX)));
    const list = Object.values(got).filter((j) => j && Array.isArray(j.lines) && j.lines.length)
      .sort((a, b) => (a.added || 0) - (b.added || 0) || (a.seq || 0) - (b.seq || 0));
    await chrome.storage.local.remove(Object.keys(got));
    if (!list.length) return;
    for (const j of list) if (!jobs.some((x) => x.id === j.id)) place(j);
    // A transcript from the audio was asked for and nobody watches it arrive:
    // a queue paused some other day would keep it waiting unseen.
    // One with a start time set starts by itself, so it waits for that.
    if (paused && !startAt && list.some((j) => j.audio)) paused = false;
    if (live.length) sortAhead();
    await save();
    render();
  }

  // A transcript from the audio goes before the files that aren't: you've
  // already waited for it to be written down. The file being translated now
  // lets it go after its current chunk (see overtaken), and carries on later.
  function place(job) {
    const at = job.audio ? jobs.findIndex((j) => active(j) && !j.audio) : -1;
    if (at >= 0) jobs.splice(at, 0, job);
    else jobs.push(job);
  }

  // ---------- sorting ----------

  // Natural order: "Episode 2" before "Episode 10", case and accents aside.
  const byName = new Intl.Collator(SubI18n.lang, { numeric: true, sensitivity: 'base' });
  const nameOf = (j) => j.title || j.name;
  // Jobs from before "added" was kept stay where they were (their place in the list).
  const addedOf = (j) => j.added || 0;
  const SORTS = {
    name: (a, b) => byName.compare(nameOf(a), nameOf(b)),
    oldest: (a, b) => addedOf(a) - addedOf(b),
    newest: (a, b) => addedOf(b) - addedOf(a),
  };
  // Reorders the waiting files in the places they hold; the one being translated,
  // finished and failed files stay put. Transcripts from the audio stay first.
  function sortWaiting(how) {
    const waiting = jobs.filter((j) => j.status === 'waiting');
    const sorted = waiting.map((j, i) => [j, i])
      .sort(([a, i], [b, k]) => (b.audio ? 1 : 0) - (a.audio ? 1 : 0) || SORTS[how](a, b) || i - k)
      .map(([j]) => j);
    jobs = jobs.map((j) => (j.status === 'waiting' ? sorted.shift() : j));
    if (live.length) sortAhead();
  }

  // ---------- adding files ----------

  async function addFiles(list) {
    const added = [];
    const skipped = [];
    for (const f of list) {
      if (!SubLib.SUB_FILE.test(f.name)) { skipped.push(f.name); continue; }
      const lines = SubLib.parse(SubLib.decode(new Uint8Array(await f.arrayBuffer()), 'auto').text)
        .map((c) => ({ start: c.start, end: c.end, text: c.text }));
      if (!lines.length) { skipped.push(f.name); continue; }
      added.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: f.name, lang: $('lang').value,
        lines, out: [], chunks: [], status: 'waiting', error: '', model: '' });
    }
    say(skipped.length ? t('Not subtitles, left out: {names}', { names: skipped.join(', ') }) : '', skipped.length > 0);
    if (!added.length) return;
    // Files added together line up by name (episode 11, 12, 13 … whatever order the system gave them).
    const now = Date.now();
    added.sort((a, b) => byName.compare(a.name, b.name)).forEach((j, i) => { j.added = now; j.seq = i; });
    // The same way in as the popup's files, so a copy that doesn't run the
    // queue can't overwrite the list of the one that does.
    await chrome.storage.local.set(Object.fromEntries(added.map((j) => [INBOX + j.id, j])));
  }
  $('pick').addEventListener('click', () => $('files').click());
  $('files').addEventListener('change', () => { addFiles([...$('files').files]); $('files').value = ''; });
  // The whole page takes dropped files, the box lights up.
  let depth = 0;
  document.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; $('drop').classList.add('over'); });
  document.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; $('drop').classList.remove('over'); } });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    depth = 0;
    $('drop').classList.remove('over');
    addFiles([...e.dataTransfer.files]);
  });

  // ---------- running ----------

  const linesDone = (job) => SubSettings.jobLines(job, job.chunks);
  // While the model fixes a transcript, the bar shows how far that got.
  const cleanDone = (job) => SubSettings.jobLines(job, job.cleanChunks);
  // Time per 30-line request, smoothed: one slow answer (a model loading) doesn't swing it.
  const timed = (job, ms) => { job.msPer = job.msPer ? Math.round(job.msPer * 0.7 + ms * 0.3) : ms; };
  // What reading a whole file took each model last time: { model: ms }.
  const NOTES_MS = 'aiNotesMs';
  // A model job's steps on the queue page: how wide each part of the bar is
  // (not their real length: reading would be a sliver), its name, and why it's there.
  const STEPS = {
    clean: { w: 2, name: 'Fixing the transcript', why: 'Long subtitles take a while: the model first fixes misheard words in every line, then reads them all and translates them 30 at a time.' },
    notes: { w: 2, name: 'Reading all the lines first', why: 'Long subtitles take a while: the model first reads all the lines, so names and forms of address stay the same, and then translates them 30 at a time.' },
    translate: { w: 3, name: 'Translating', why: '' },
  };

  const outName = (job) => job.name.replace(SubLib.SUB_FILE, '') + '.' + job.lang + '.srt';
  // A line left empty (nothing heard, or the model gave nothing) would only flash an empty box.
  const outSrt = (job) => SubLib.toSRT(job.lines.map((c, i) => ({ start: c.start, end: c.end, text: job.out[i] || c.text })).filter((c) => String(c.text || '').trim()));
  const download = (job) => SubLib.saveText(outSrt(job), outName(job));

  // Left overnight, a queue meets a model server that restarts, a network that
  // drops for a moment, or a background script that Chrome restarts and whose
  // answer never comes. A request with no answer after STALL_MS is given up;
  // a failed one is asked again after each wait in RETRY_S, then the file stops.
  const STALL_MS = 20 * 60 * 1000;
  const RETRY_S = [30, 120];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function ask(msg) {
    let timer = 0;
    return Promise.race([
      chrome.runtime.sendMessage(msg).catch((e) => ({ ok: false, error: e.message })),
      new Promise((r) => { timer = setTimeout(() => r({ ok: false, stalled: true, code: 'timeout', error: t('The translator didn’t answer.') }), STALL_MS); }),
    ]).finally(() => clearTimeout(timer));
  }
  async function request(job, msg) {
    for (let attempt = 0; ; attempt++) {
      const res = await ask(msg);
      if (res && (res.ok || res.stopped)) return res;
      if (res && res.stalled) stopCurrent();
      if (attempt >= RETRY_S.length) return res;
      job.retry = (res && res.error) || t('Translation failed.');
      render();
      for (const end = Date.now() + RETRY_S[attempt] * 1000; Date.now() < end && !halted(job);) await sleep(1000);
      job.retry = '';
      render();
      // Paused, removed or overtaken while it waited: as if stopped mid-request.
      if (halted(job)) return { ok: false, stopped: true };
    }
  }

  // ---------- notes per show ----------
  // Episodes of one show share who is who: the notes the model wrote for the last
  // episode go along when it writes them for the next one (same words of address,
  // same spelling of names), and help it spell names in a transcript. A show is
  // the page's address without its last part (iprima.cz/serialy/zradci/<season>/<episode>);
  // on YouTube every video stands alone.
  function showKey(job) {
    try {
      const u = new URL(job.page);
      if (/(^|\.)(youtube\.com|youtu\.be)$/.test(u.hostname)) return '';
      const parts = u.pathname.split('/').filter(Boolean);
      return parts.length >= 2 ? 'show:' + u.hostname.replace(/^www\./, '') + '/' + parts.slice(0, -1).join('/') + '|' + job.lang : '';
    } catch (e) { return ''; }
  }
  async function showNotes(job) {
    const key = showKey(job);
    const kept = key && (await chrome.storage.local.get(key))[key];
    return (kept && kept.sheet) || '';
  }
  async function keepShowNotes(job) {
    const key = showKey(job);
    if (key && job.sheet) await chrome.storage.local.set({ [key]: { sheet: job.sheet, t: Date.now(), title: job.title || '' } });
  }

  async function work(job) {
    job.status = 'running';
    job.error = '';
    current = job;
    render();
    try {
      // Made from a video's sound: the model first fixes what Whisper heard, in
      // the language that was spoken (punctuation, misheard words, made-up
      // lines), and those fixed lines become the original that gets translated.
      const improve = job.audio ? prefs.audioImprove || 'both' : 'translation';
      // What Whisper heard, before the model touches it: kept with the saved copy,
      // so lines that went missing can be traced (never heard, or cut as made up).
      if (job.audio && !job.heard && !job.cleaned && !(job.cleanChunks && job.cleanChunks.length)) {
        job.heard = job.lines.map((c) => Object.assign({ start: c.start, end: c.end, text: c.text }, c.doubt ? { doubt: true } : {}, typeof c.speech === 'number' ? { speech: c.speech } : {}));
      }
      // The steps ahead, for the bar and the time left (SubSettings.jobProgress).
      const willClean = !!(job.audio && job.spoken && !job.cleaned && !job.chunks.length && isAi() && (improve === 'both' || improve === 'transcript'));
      const willTranslate = isAi() && (improve === 'both' || improve === 'translation') && !(job.audio && job.spoken === job.lang.split('-')[0]);
      // Steps done before a restart stay in it, so "Step 2 of 3" doesn't turn into "Step 1 of 2".
      job.plan = [(willClean || (job.audio && job.cleaned && isAi())) && 'clean', willTranslate && 'notes', willTranslate && 'translate'].filter(Boolean);
      if (!job.notesMs) job.notesMs = ((await chrome.storage.local.get(NOTES_MS))[NOTES_MS] || {})[modelName()] || 0;
      if (willClean) {
        job.cleanChunks = job.cleanChunks || [];
        job.phase = 'clean';
        const notes = await showNotes(job);
        for (let i = 0; i < job.lines.length; i += CHUNK) {
          if (job.cleanChunks.includes(i)) continue;
          if (halted(job)) { job.status = 'waiting'; return; }
          if (!isAi()) break;
          job.model = modelName();
          const t0 = Date.now();
          const res = await request(job, { type: 'ai-translate', to: job.spoken, clean: 'audio',
            texts: job.lines.slice(i, i + CHUNK).map((c) => toHtml(c.text)),
            doubt: job.lines.slice(i, i + CHUNK).map((c) => !!c.doubt),
            before: job.lines.slice(Math.max(0, i - 4), i).map((c) => toHtml(c.text)), sheet: notes });
          if (res && res.stopped) { job.status = 'waiting'; return; }
          // A failed chunk keeps Whisper's words; the translation still runs.
          // "###": the model says the line was never said (made up over music or noise).
          if (res && res.ok) res.texts.forEach((text, k) => {
            const fixed = fromHtml(text).trim();
            if (!fixed) return;
            const heard = job.heard && job.heard[i + k];
            if (!NOT_SAID.test(fixed)) { job.lines[i + k].text = fixed; return; }
            // Refused cuts stay marked in what was heard, to see how often the model wanted one.
            if (!mayCut(job.lines[i + k])) { if (heard) heard.keptCut = true; return; }
            job.lines[i + k].text = '';
            if (heard) heard.cut = true;
          });
          if (res && res.ok) timed(job, Date.now() - t0);
          job.cleanChunks.push(i);
          await save();
          render();
        }
        if (job.cleanChunks.length >= Math.ceil(job.lines.length / CHUNK)) {
          job.cleaned = true;
          job.lines = job.lines.filter((l) => l.text);
          await save();
        }
      }
      if (job.phase === 'clean') job.phase = 'translate';
      const src = job.lines.map((c) => toHtml(c.text));
      // Spoken in the language it's wanted in: the (fixed) transcript is the result.
      if (job.audio && job.spoken === job.lang.split('-')[0]) src.forEach((s, i) => { job.out[i] = job.out[i] || job.lines[i].text; });
      if (isAi() && (improve === 'both' || improve === 'translation')) {
        // Who is who, from the whole file, kept with the job so a restart doesn't ask again.
        if (job.sheet === undefined && src.some((s, i) => !job.out[i])) {
          job.phase = 'notes';
          job.notesFrom = Date.now();
          await save();
          render();
          const res = await ask({ type: 'ai-sheet', to: job.lang, texts: src, earlier: await showNotes(job) });
          if (res && res.stopped) { job.status = 'waiting'; return; }
          // How long this model took to read a whole file: the next one's bar runs on it.
          if (res && res.sheet) {
            job.notesMs = Date.now() - job.notesFrom;
            const kept = (await chrome.storage.local.get(NOTES_MS))[NOTES_MS] || {};
            await chrome.storage.local.set({ [NOTES_MS]: Object.assign(kept, { [modelName()]: job.notesMs }) });
          }
          job.sheet = (res && res.sheet) || '';
          await save();
          await keepShowNotes(job);
        }
        job.phase = 'translate';
        for (let i = 0; i < src.length; i += CHUNK) {
          if (job.chunks.includes(i)) continue;
          if (halted(job)) { job.status = 'waiting'; return; }
          // Switched to Google mid-file: Google does the rest below. Another
          // model picks up from the next chunk, and the file names the last one.
          if (!isAi()) break;
          job.model = modelName();
          if (!src.slice(i, i + CHUNK).some((x, k) => !job.out[i + k])) { job.chunks.push(i); continue; }
          const t0 = Date.now();
          const res = await request(job, { type: 'ai-translate', to: job.lang,
            texts: src.slice(i, i + CHUNK), before: src.slice(Math.max(0, i - 4), i), sheet: job.sheet });
          // Paused, removed or overtaken while the model worked on it: this chunk is asked again later.
          if (res && res.stopped) { job.status = 'waiting'; return; }
          if (!res || !res.ok) throw Object.assign(new Error((res && res.error) || t('Translation failed.')), { fail: res && res.code });
          res.texts.forEach((text, k) => { job.out[i + k] = fromHtml(text) || null; });
          timed(job, Date.now() - t0);
          job.chunks.push(i);
          await save();
          render();
        }
      }
      // Every line with Google, or the few the model left out.
      const gaps = src.map((s, i) => i).filter((i) => !job.out[i]);
      if (gaps.length) {
        const res = await request(job, { type: 'translate', to: job.lang, texts: gaps.map((i) => src[i]) });
        if (res && res.stopped) { job.status = 'waiting'; return; }
        if (res && res.ok) gaps.forEach((i, n) => { if (res.texts[n]) job.out[i] = fromHtml(res.texts[n]); });
        else if (!isAi()) throw Object.assign(new Error((res && res.error) || t('Translation failed.')), { fail: res && res.code });
        // With a model, a line Google couldn't do either keeps its original text.
      }
      if (!jobs.includes(job)) return;
      job.status = 'done';
      cheer.set(job.id, document.hidden ? 0 : Date.now());
      delete job.phase;
      if (prefs.aiSaveFile) download(job);
      // With the original's fingerprint: the same subtitles on a video get this copy instead of a new translation.
      const srcKey = await SubSettings.sourceKey(job.lines).catch(() => '');
      await SubSettings.keepSubtitles({ name: outName(job), lang: job.lang, model: job.model || 'Google', srt: outSrt(job), ...(job.audio ? { audio: true, spoken: job.spoken || '', orig: SubLib.toSRT(job.lines), origName: job.source || job.name, heard: job.heard || job.lines.map((c) => ({ start: c.start, end: c.end, text: c.text })) } : {}),
        page: job.page, title: job.title, src: srcKey }, prefs.keepFor);
      // Subtitles made from the audio wait on their page: the next visit puts them on by themselves.
      // So do a video's from YouTube's menu (youtube-menu.js).
      if ((job.audio || job.show) && job.page) await keepForPage(job.page, jobFile(job), job.added).catch(() => {});
    } catch (e) {
      job.status = 'error';
      job.error = e.message;
      job.code = e.fail || 'other'; // for the problem report on the video's page (content.js)
    } finally {
      current = null;
      if (job.ahead) letGoUntil = Date.now() + 2000;
      await save();
      render();
    }
  }

  // A file that just finished gets a small pop of its tick. The list is redrawn often, so it
  // remembers when it began; one finished behind another tab waits (0) until you're back.
  const cheer = new Map(); // job id -> when
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || ![...cheer.values()].includes(0)) return;
    for (const [id, at] of cheer) if (!at) cheer.set(id, Date.now());
    render();
  });

  let asking = false; // waiting for another open copy to finish or close
  async function run() {
    if (mine || asking) return;
    asking = true;
    // One open copy of this page runs the queue; another one shows it and
    // waits its turn, so closing the copy that runs it doesn't stop the queue.
    await navigator.locks.request(LOCK, async () => {
      asking = false;
      mine = true;
      // The copy that ran before saved its last state; carry on from there.
      await loadJobs();
      await takeInbox();
      render();
      // Chrome's Memory Saver would close a background tab, and the queue with it.
      chrome.tabs.getCurrent((tab) => { if (tab) chrome.tabs.update(tab.id, { autoDiscardable: false }).catch(() => {}); });
      try {
        for (;;) {
          if (paused && startAt) {
            // Short naps: after the computer slept, the time is checked again soon.
            delayed = true;
            stayAwake();
            const left = startAt - Date.now();
            if (left > 0) { await nap(Math.min(left, 30000)); continue; }
            paused = false;
            startAt = 0;
            await save();
            render();
          }
          const job = !paused && jobs.find((j) => j.status === 'waiting');
          if (!job) { if (paused && startAt) continue; break; }
          if (giveWay(job)) await nap(5000);
          else await work(job);
        }
      } finally {
        mine = false;
        letSleep();
        chrome.tabs.getCurrent((tab) => { if (tab) chrome.tabs.update(tab.id, { autoDiscardable: true }).catch(() => {}); });
        render();
      }
    });
  }

  // A queue with a start time runs when nobody is there: the computer may not fall
  // asleep before it starts, nor before it's done (the screen may go dark).
  let delayed = false;
  const stayAwake = () => chrome.power.requestKeepAwake('system');
  function letSleep() {
    if (delayed) chrome.power.releaseKeepAwake();
    delayed = false;
  }
  // One request for the whole extension: a transcription that ends lets the computer sleep,
  // so the queue asks again (and the other way round: 'live-alive' in background.js).
  setInterval(() => { if (mine && delayed) stayAwake(); }, 20000);
  addEventListener('pagehide', letSleep);

  // Stops the request that's out now (a local model stops working too).
  // Fixing a transcript asks in the spoken language (job.spoken), translating
  // in the target one: the request is filed under that, so both are stopped.
  function stopCurrent() {
    if (!current) return;
    for (const to of new Set([current.lang, current.spoken].filter(Boolean))) chrome.runtime.sendMessage({ type: 'ai-stop', to }).catch(() => {});
  }

  $('pause').addEventListener('click', () => edit({ pause: !paused }));
  $('saveAll').addEventListener('click', async () => {
    // A moment between files, or the browser may drop some of them.
    for (const job of jobs.filter((j) => j.status === 'done')) { download(job); await new Promise((r) => setTimeout(r, 400)); }
  });
  $('clearDone').addEventListener('click', async () => {
    jobs = jobs.filter((j) => j.status !== 'done');
    await save();
    render();
  });

  // ---------- passes over a video ----------

  // Improve clicked over a video goes first: the queue stops its current
  // request (the chunk is asked again later) and waits. A pass paused because
  // its subtitles are off isn't using the model, so the queue carries on then.
  // The pass shows in the list, and the arrows can put files above it (ahead);
  // those go first and the pass waits, until the next Improve you click.
  const active = (j) => j.status === 'waiting' || j.status === 'running';
  // A pass let go on says it's running half a second later: nothing starts in that gap.
  let letGoUntil = 0;
  const giveWay = (job) => !job.ahead && (live.some((l) => !l.paused) || (live.length > 0 && Date.now() < letGoUntil));
  // A transcript from the audio waits above this file (placed there when it came in).
  const overtaken = (job) => !job.audio && jobs.slice(0, jobs.indexOf(job)).some((j) => j.audio && j.status === 'waiting');
  const halted = (job) => paused || !jobs.includes(job) || giveWay(job) || overtaken(job);
  const queueFirst = () => !paused && live.length > 0 && jobs.some((j) => j.ahead && active(j));
  let wakeUp = () => {};
  const nap = (ms) => new Promise((r) => { const id = setTimeout(r, ms); wakeUp = () => { clearTimeout(id); r(); }; });

  // Asks each pass if it's still going (a closed tab or a reload never says
  // goodbye) and, from the copy that runs the queue, if it may go now.
  const forgetLive = (l) => chrome.storage.session.remove(l.key).catch(() => {});
  function checkLive() {
    for (const l of live) {
      chrome.tabs.sendMessage(l.tabId, { type: 'ai-live-check', to: l.to, queueFirst: mine ? queueFirst() : undefined }, { frameId: l.frameId })
        .then((res) => { if (!res || !res.running) forgetLive(l); }, () => forgetLive(l));
    }
  }
  setInterval(checkLive, 20000);

  const queueRunsElsewhere = async () => !mine && (await navigator.locks.query()).held.some((l) => l.name === LOCK);

  chrome.storage.onChanged.addListener(async (changes, area) => {
    const keys = area === 'session' ? Object.keys(changes).filter((k) => k.startsWith(LIVE)) : [];
    if (!keys.length) return;
    for (const k of keys) {
      live = live.filter((l) => l.key !== k);
      if (changes[k].newValue) live.push(changes[k].newValue);
    }
    live.sort((a, b) => (a.key < b.key ? -1 : 1));
    // A new Improve: your click beats any order set for the one before.
    const started = keys.some((k) => changes[k].newValue && !changes[k].oldValue);
    if (started && jobs.some((j) => j.ahead) && !(await queueRunsElsewhere())) {
      for (const j of jobs) delete j.ahead;
      await save();
    }
    if (current && giveWay(current)) stopCurrent();
    checkLive();
    wakeUp();
    render();
  });

  // Top to bottom: the files ahead, the passes, the other files. null marks the passes.
  function waitingOrder() {
    const waiting = jobs.filter((j) => j.status === 'waiting');
    if (!live.length) return waiting;
    return [...waiting.filter((j) => j.ahead), null, ...waiting.filter((j) => !j.ahead)];
  }
  // The files ahead come first in the list too, in the places unfinished files hold.
  function sortAhead() {
    const list = jobs.filter(active);
    const sorted = [...list.filter((j) => j.ahead), ...list.filter((j) => !j.ahead)];
    jobs = jobs.map((j) => (active(j) ? sorted.shift() : j));
  }

  // ---------- moving and removing ----------

  // change: { id, move: 'top' } puts a waiting file first; { id, move: -1 | 1 } swaps a waiting file with the waiting file
  // above or below it (they're translated top to bottom), or the pass over a
  // video between them; { live: true, move } moves that pass; { id } removes a file;
  // { pause, startAt } pauses the queue (until a time) or starts it now.
  // While another open copy runs the queue, its next save would undo the
  // change here, so that copy makes it.
  async function edit(change) {
    if (await queueRunsElsewhere()) {
      return chrome.storage.local.set({ [EDIT]: Object.assign({ t: Date.now() }, change) });
    }
    if (change.pause != null) {
      paused = change.pause;
      startAt = (paused && change.startAt) || 0;
      if (paused) stopCurrent();
      await save();
      render();
      return void run();
    }
    const job = jobs.find((j) => j.id === change.id);
    if (!job && !change.live && !change.sort) return;
    const tops = (change.move || change.sort) && new Map([...$('jobs').children].map((li) => [li.dataset.id, li.getBoundingClientRect().top]));
    if (change.sort) {
      if (!SORTS[change.sort]) return;
      sortWaiting(change.sort);
    } else if (change.live) {
      // The file just above the passes (even one being translated) goes below them, or the one below above them.
      const other = change.move < 0 ? jobs.filter((j) => j.ahead && active(j)).pop() : jobs.find((j) => !j.ahead && j.status === 'waiting');
      if (!other) return;
      other.ahead = change.move > 0;
    } else if (change.move === 'top') {
      // Next in line: above every waiting file, and above a pass over a video. The one being translated finishes first.
      if (job.status !== 'waiting') return;
      const rest = jobs.filter((j) => j !== job);
      const first = rest.findIndex((j) => j.status === 'waiting');
      if (first >= 0) jobs = rest.toSpliced(first, 0, job);
      if (live.length) job.ahead = true;
    } else if (change.move) {
      const order = waitingOrder();
      const at = job.status === 'waiting' ? order.indexOf(job) : -1;
      const other = at < 0 ? undefined : order[at + change.move];
      if (other === undefined) return;
      if (other === null) job.ahead = change.move < 0;
      else {
        const a = jobs.indexOf(job), b = jobs.indexOf(other);
        jobs[a] = other;
        jobs[b] = job;
      }
    } else {
      if (current === job) stopCurrent();
      jobs = jobs.filter((j) => j !== job);
    }
    if (live.length) { sortAhead(); letGoUntil = Date.now() + 2000; }
    if (current && giveWay(current)) stopCurrent();
    await save();
    render();
    if (tops) slide(tops, change.sort ? '' : change.live ? live[0] && live[0].key : job.id);
  }

  // "Sort": a small menu under the button, as "Show on…" has.
  const sortMenu = el('div', 'tab-menu sort-menu');
  sortMenu.popover = 'auto';
  sortMenu.setAttribute('role', 'menu');
  sortMenu.append(el('div', 'tab-menu-title', t('Sort the waiting files')), ...[
    ['name', t('By name'), t('Episode 2 before episode 10')],
    ['oldest', t('Oldest added first'), ''],
    ['newest', t('Newest added first'), ''],
  ].map(([how, label, sub]) => {
    const b = el('button', 'sort-row');
    b.setAttribute('role', 'menuitem');
    b.append(el('span', '', label), ...(sub ? [el('span', 'sort-sub', sub)] : []));
    b.addEventListener('click', () => { sortMenu.hidePopover(); edit({ sort: how }); });
    return b;
  }));
  document.body.append(sortMenu);
  $('sort').popoverTargetElement = sortMenu;
  $('sort').addEventListener('click', (e) => {
    e.preventDefault();
    if (sortMenu.matches(':popover-open')) return sortMenu.hidePopover();
    sortMenu.showPopover();
    const r = $('sort').getBoundingClientRect();
    sortMenu.style.top = (r.bottom + scrollY + 6) + 'px';
    sortMenu.style.left = Math.max(12 + scrollX, r.right + scrollX - sortMenu.offsetWidth) + 'px';
    $('sort').setAttribute('aria-expanded', 'true');
    sortMenu.querySelector('.sort-row').focus();
  });
  sortMenu.addEventListener('toggle', (e) => { if (e.newState === 'closed') $('sort').setAttribute('aria-expanded', 'false'); });

  // "Start later": in a few hours, or at a time of your own (tomorrow's, if it has passed today).
  const dayTime = (ms) => new Intl.DateTimeFormat(SubI18n.dates, { timeStyle: 'short' }).format(ms);
  // Chrome writes "In 5 hours" by itself, but not in every language: those have it in their own file.
  const hourText = new Intl.RelativeTimeFormat(SubI18n.dates, { numeric: 'always' });
  const inHours = (n) => (t('In {n} hours') !== 'In {n} hours' ? t('In {n} hours', { n }) : hourText.format(n, 'hour'));
  const laterMenu = el('div', 'tab-menu sort-menu later-menu');
  laterMenu.popover = 'auto';
  const startLater = (ms) => { laterMenu.hidePopover(); edit({ pause: true, startAt: ms }); };
  const timeForm = el('form', 'later-time');
  const timeField = Object.assign(el('input'), { type: 'time', required: true, id: 'laterTime' });
  const timeLabel = Object.assign(el('label', '', t('Pick a time')), { htmlFor: 'laterTime' });
  timeForm.append(timeLabel, timeField, el('button', '', t('Set')));
  timeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const [h, m] = timeField.value.split(':').map(Number);
    const at = new Date();
    at.setHours(h, m, 0, 0);
    if (at <= Date.now()) at.setDate(at.getDate() + 1);
    startLater(at.getTime());
  });
  document.body.append(laterMenu);
  $('later').popoverTargetElement = laterMenu;
  $('later').addEventListener('click', (e) => {
    e.preventDefault();
    if (laterMenu.matches(':popover-open')) return laterMenu.hidePopover();
    // With a time set, the way back to a queue that starts files as they come.
    const off = el('button', 'sort-row later-off', t('Turn off the timer'));
    off.addEventListener('click', () => { laterMenu.hidePopover(); edit({ pause: false }); });
    laterMenu.replaceChildren(el('div', 'tab-menu-title', t('Start later')), ...(startAt ? [off] : []), ...[1, 2, 3, 5, 8].map((h) => {
      const b = el('button', 'sort-row later-row');
      const at = Date.now() + h * 3600000;
      b.append(el('span', '', cap(inHours(h))), el('span', 'sort-sub', dayTime(at)));
      b.addEventListener('click', () => startLater(Date.now() + h * 3600000));
      return b;
    }), timeForm, el('div', 'tab-foot', t(LATER_NOTE)));
    laterMenu.showPopover();
    const r = $('later').getBoundingClientRect();
    // Above the button when there's no room below it (an empty queue sits low on the page).
    const h = laterMenu.offsetHeight;
    const up = r.bottom + 6 + h > innerHeight && r.top - 6 - h >= 0;
    laterMenu.style.top = (up ? r.top - 6 - h : r.bottom + 6) + scrollY + 'px';
    laterMenu.style.left = Math.max(12, Math.min(r.left, document.documentElement.clientWidth - laterMenu.offsetWidth - 12)) + scrollX + 'px';
    $('later').setAttribute('aria-expanded', 'true');
    laterMenu.querySelector('.later-row').focus();
  });
  laterMenu.addEventListener('toggle', (e) => { if (e.newState === 'closed') $('later').setAttribute('aria-expanded', 'false'); });

  // A closed lid: no extension can keep the laptop running then, so it says what can, and why better not.
  // caffeinate isn't among them: it doesn't hold a Mac awake with the lid closed.
  const LID_APPS = { '{a}': ['Amphetamine', 'https://apps.apple.com/app/amphetamine/id937984704'], '{b}': ['Mole', 'https://mole.fit/'] };
  const lidHelp = /Mac/i.test(navigator.platform) ? 'A Mac goes to sleep with the lid closed. {a} or {b} can keep it running; turn on the closed lid option in the app.'
    : /Win/i.test(navigator.platform) ? 'In the Windows power settings, change what closing the lid does, so the laptop keeps running.' : '';
  $('lidHow').hidden = !lidHelp;
  $('lidSystem').append(...t(lidHelp).split(/(\{[ab]\})/).map((part) => {
    if (!LID_APPS[part]) return part;
    const [name, href] = LID_APPS[part];
    return Object.assign(el('a', '', name), { href, target: '_blank', rel: 'noopener' });
  }));
  function showLid() {
    const hot = prefs.translator === 'local';
    $('lid').hidden = !startAt || !(hot || lidHelp);
    $('lid').classList.toggle('hot', hot);
    $('lidHeat').hidden = !hot;
  }

  // After a move the cards glide to their new places, so the eye can follow
  // the file; the one that was moved passes over the other.
  function slide(tops, movedId) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    for (const li of $('jobs').children) {
      const was = tops.get(li.dataset.id);
      const dy = was == null ? 0 : was - li.getBoundingClientRect().top;
      if (!dy) continue;
      if (li.dataset.id === movedId) li.style.zIndex = '1';
      li.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.25, 1, .5, 1)' });
    }
  }

  // ---------- playing where they came from ----------

  // "Play": the page opens (or reloads, if it's open) and shows the subtitles
  // over its video. They go where content.js keeps each page's last subtitles,
  // marked as showing in this browser session, so it puts them on at once, as
  // after a reload, instead of only offering them.
  const b64 = (text) => SubLib.bytesToBase64(new TextEncoder().encode(text));
  // Kept as content.js looks for it: a YouTube video under one address whatever else the link held.
  // since: not over subtitles that page showed after then (something you chose meanwhile).
  async function keepForPage(page, file, since) {
    const key = 'mem:' + SubSettings.pageOf(page);
    const before = (await chrome.storage.local.get(key))[key];
    if (since && before && before.t > since) return null;
    const record = Object.assign({ t: Date.now() }, file);
    // The sync set for that page stays.
    if (before && typeof before.offset === 'number') record.offset = before.offset;
    await chrome.storage.local.set({ [key]: record });
    return record;
  }
  async function play(page, file) {
    const record = await keepForPage(page, file);
    await chrome.storage.session.set({ ['page:' + SubSettings.pageOf(page)]: { t: record.t } });
    const open = (await chrome.tabs.query({})).find((tab) => tab.url && SubSettings.pageOf(tab.url) === SubSettings.pageOf(page));
    if (!open) return chrome.tabs.create({ url: page });
    await chrome.tabs.update(open.id, { active: true });
    await chrome.windows.update(open.windowId, { focused: true });
    await chrome.tabs.reload(open.id);
  }
  // A finished job as a translation of its original lines: "Show original" and
  // dual subtitles work there as usual, and a model's finished pass shows as done.
  // The original keeps its own name, so on YouTube the CC button still switches them.
  function playJob(job) {
    return play(job.page, jobFile(job));
  }
  // dur: the video's length, so a later visit knows it's the same video (content.js checkRestore).
  function jobFile(job) {
    const ai = job.model && job.chunks.length >= Math.ceil(job.lines.length / CHUNK);
    return Object.assign({ name: outName(job), b64: b64(outSrt(job)), encoding: 'utf-8', usedEncoding: 'utf-8',
      translatedTo: job.lang, origLang: job.audio ? job.spoken || '' : '', original: { name: job.source || job.name, b64: b64(SubLib.toSRT(job.lines)), encoding: 'utf-8', usedEncoding: 'utf-8' },
      ai: ai ? { model: job.model, done: job.lines.length, chunks: [...job.chunks], stopped: false } : null, ...(job.audio ? { lib: libKeyOf(job) } : {}), ...(job.show ? { show: true } : {}) }, job.dur > 0 ? { dur: job.dur } : {});
  }
  // A saved transcript with what was said kept beside it: played as a translation of
  // it, as a job is, so the second line in the spoken language is those lines at once
  // (not a translation back from the translation). lib: where the card over the video
  // finds the removed lines.
  function savedRecord(item, made) {
    const base = { name: item.name, b64: b64(item.srt), encoding: 'utf-8', usedEncoding: 'utf-8', made };
    if (!item.orig) return base;
    const n = SubLib.parse(item.srt).length;
    const chunks = [];
    for (let i = 0; i < n; i += CHUNK) chunks.push(i);
    return Object.assign(base, { translatedTo: item.lang, origLang: item.spoken || '', lib: item.key,
      original: { name: item.origName || 'whisper.' + (item.spoken || '') + '.srt', b64: b64(item.orig), encoding: 'utf-8', usedEncoding: 'utf-8' },
      ai: item.model && item.model !== 'Google' ? { model: item.model, done: n, chunks, stopped: false } : null });
  }
  function playButton(onClick) {
    const b = el('button', 'primary', t('Play'));
    b.title = t('Opens the page these subtitles came from and shows them over its video.');
    b.addEventListener('click', () => onClick().catch((e) => say(e.message, true)));
    return b;
  }
  const siteName = (page) => { try { return new URL(page).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };

  // ---------- "Show on…": over a video in another open tab ----------
  // For subtitles that don't know their page (a file added here by hand), and for
  // the same film on another site. A menu lists the open tabs with a video, the one
  // looked at last first; the pick gets the subtitles at once, as a file loaded in
  // the popup does, without a reload.
  const shownOn = new Map(); // row id -> { text, error } said under it after a pick (while this page is open)
  let menuFor = ''; // row id of the open menu
  const menu = el('div', 'tab-menu');
  menu.popover = 'auto';
  menu.setAttribute('role', 'menu');
  document.body.append(menu);
  const markOpen = () => {
    for (const b of document.querySelectorAll('.show-on')) b.setAttribute('aria-expanded', String(b.dataset.menu === menuFor));
  };
  menu.addEventListener('toggle', (e) => { if (e.newState === 'closed') { menuFor = ''; markOpen(); } });

  async function videoTabs() {
    const tabs = (await chrome.tabs.query({})).filter((tab) => /^https?:/.test(tab.url || '') && !tab.discarded && !tab.frozen);
    // Each tab gets a moment to answer. Without injectImmediately Chrome waits for
    // every frame to finish loading, and an ad frame that never does (Prima+) would
    // keep the whole menu on "Looking for videos…".
    // null when the tab can't be used (browser pages, the Web Store) or didn't answer.
    const run = (tab, how, ms) => Promise.race([
      chrome.scripting.executeScript(Object.assign({ target: { tabId: tab.id, allFrames: true }, injectImmediately: true }, how)).catch(() => null),
      new Promise((resolve) => setTimeout(() => resolve(null), ms)),
    ]);
    const ask = (tab) => run(tab, { func: () => { try { return window.__subOverlay ? window.__subOverlay.report() : null; } catch (e) { return null; } } }, 2000);
    // A tab opened before the extension was installed, reloaded or updated has no
    // content script until the page is reloaded; start it there instead.
    const files = chrome.runtime.getManifest().content_scripts[0].js;
    const found = await Promise.all(tabs.map(async (tab) => {
      let results = await ask(tab);
      if (results && results.length && !results.some((r) => r && r.result) && await run(tab, { files }, 3000)) results = await ask(tab);
      results = results || [];
      const frames = results.filter((r) => r && r.result && Array.isArray(r.result.videos)).map((r) => ({ frameId: r.frameId, report: r.result }));
      const videos = frames.flatMap((f) => f.report.videos.map((v) => Object.assign({ frameId: f.frameId }, v)));
      if (!videos.length) return null;
      const top = frames.find((f) => f.frameId === 0);
      return { tab, frames, videos, title: (top && top.report.title) || tab.title || tab.url };
    }));
    return found.filter(Boolean).sort((a, b) => (b.tab.lastAccessed || 0) - (a.tab.lastAccessed || 0));
  }

  // The video they go to, picked as the popup picks it: the one showing subtitles
  // now, else one playing, else the largest.
  function targetOf(found) {
    const lf = found.frames.find((f) => f.report.loaded);
    const current = found.videos.filter((v) => v.current && v.visible);
    const showing = lf && current.find((v) => v.frameId === lf.frameId);
    if (showing) return showing;
    const playing = current.filter((v) => v.playing);
    const pool = playing.length ? playing : current.length ? current : found.videos.filter((v) => v.visible);
    return (pool.length ? pool : found.videos).sort((a, b) => b.width * b.height - a.width * a.height)[0];
  }

  async function showOnTab(found, id, file) {
    const v = targetOf(found);
    const lf = found.frames.find((f) => f.report.loaded);
    if (lf && lf.frameId !== v.frameId) await chrome.tabs.sendMessage(found.tab.id, { type: 'clear' }, { frameId: lf.frameId }).catch(() => {});
    const res = await chrome.tabs.sendMessage(found.tab.id, { type: 'load', name: file.name, b64: b64(file.text), encoding: 'utf-8', videoIndex: v.index, made: file.made, record: file.record || null }, { frameId: v.frameId })
      .catch(() => null);
    const ok = res && res.ok;
    shownOn.set(id, ok ? { text: t('Showing on {site}', { site: siteName(found.tab.url) }) }
      : { text: (res && res.error) || t('The page didn’t answer. Reload the page and try again.'), error: true });
    render();
    renderSaved();
    if (!ok) return;
    await chrome.tabs.update(found.tab.id, { active: true });
    await chrome.windows.update(found.tab.windowId, { focused: true });
  }

  function tabRow(found, last, id, file) {
    const r = el('button', 'tab-row');
    r.setAttribute('role', 'menuitem');
    const site = siteName(found.tab.url);
    const fav = el('span', 'fav', (site[0] || '?').toUpperCase());
    if (/^(https?|data):/.test(found.tab.favIconUrl || '')) {
      const img = el('img');
      img.alt = '';
      img.addEventListener('load', () => { fav.classList.add('img'); fav.replaceChildren(img); });
      img.src = found.tab.favIconUrl;
    }
    r.append(fav, el('span', 'tab-name', found.title), el('span', 'tab-site', site));
    if (last) r.append(el('span', 'tab-tag', t('Last viewed')));
    r.title = found.title;
    r.addEventListener('click', () => {
      menu.hidePopover();
      showOnTab(found, id, file).catch((e) => { shownOn.set(id, { text: e.message, error: true }); render(); renderSaved(); });
    });
    return r;
  }

  async function openMenu(button, id, file) {
    menuFor = id;
    markOpen();
    // Rows in the shape of the tabs that are coming, so the menu doesn't jump when they do.
    const ghost = () => { const row = el('div', 'tab-row ghost-row'); row.append(el('span', 'fav'), el('span', 'bone'), el('span', 'bone short')); row.setAttribute('aria-hidden', 'true'); return row; };
    menu.replaceChildren(el('div', 'tab-menu-title', t('Looking for videos…')), ghost(), ghost());
    if (!menu.matches(':popover-open')) menu.showPopover();
    // Under the button, its right edge on the button's, in page coordinates so the
    // page scrolls it along; above the button when it wouldn't fit below (the last
    // saved file sits at the bottom of the page, and the menu can't extend the page).
    const r = button.getBoundingClientRect();
    const at = { top: r.top + scrollY, bottom: r.bottom + scrollY, right: r.right + scrollX };
    const place = () => {
      const h = menu.offsetHeight;
      const below = at.bottom - scrollY + 6 + h <= innerHeight - 8;
      const fitsAbove = at.top - scrollY - 6 - h >= 8;
      menu.style.top = (below || !fitsAbove ? at.bottom + 6 : at.top - 6 - h) + 'px';
      menu.style.left = Math.max(12 + scrollX, at.right - menu.offsetWidth) + 'px';
    };
    place();
    const list = await videoTabs().catch(() => []);
    if (menuFor !== id) return; // closed, or opened for another file meanwhile
    if (!list.length) {
      const e = el('div', 'tab-empty');
      e.append(el('strong', '', t('No open tab has a video')), t('Open the video in another tab and start it, then try again.'));
      menu.replaceChildren(e);
      return place();
    }
    menu.replaceChildren(el('div', 'tab-menu-title', t('Show on')), ...list.map((found, i) => tabRow(found, i === 0, id, file)),
      el('div', 'tab-foot', t('Only tabs with a video are listed.')));
    place();
    menu.querySelector('.tab-row').focus();
  }

  // file: () => { name, text }, read when the menu opens.
  function showOnButton(id, file, primary) {
    const b = el('button', 'show-on' + (primary ? ' primary' : ''), t('Show on…'));
    b.insertAdjacentHTML('beforeend', '<svg width="10" height="6" viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>');
    b.title = t('Shows these subtitles over a video in another open tab.');
    b.dataset.menu = id;
    b.setAttribute('aria-haspopup', 'menu');
    b.setAttribute('aria-expanded', String(menuFor === id));
    // As the menu's invoker, a click on it doesn't count as a click outside (which
    // would close the menu and this click open it again); what it does is up to us.
    b.popoverTargetElement = menu;
    b.addEventListener('click', (e) => {
      e.preventDefault();
      if (menuFor === id) return menu.hidePopover();
      openMenu(b, id, file()).catch((err) => menu.replaceChildren(el('div', 'tab-empty', err.message)));
    });
    return b;
  }
  function shownNote(id, note) {
    const s = shownOn.get(id);
    if (s && s.error) note.classList.add('error-text');
    if (s) note.textContent = (note.textContent ? note.textContent + ' · ' : '') + s.text;
    if (s && !s.error) note.classList.add('showing');
    return note;
  }

  // ---------- × after × ----------

  // Removing a card makes the page shorter, and near its end the browser would then
  // push everything down, away from the mouse. The page keeps its height instead, and
  // the next card's × comes to where the last one was (after the last card, the one
  // above it), so several can go without moving the mouse. Scrolling up gives the spare height back.
  let removing = null;
  let held = false;
  function holdPage(top) {
    held = top > 0;
    document.body.style.minHeight = held ? Math.ceil(top + innerHeight) + 'px' : '';
  }
  addEventListener('scroll', () => { if (held && scrollY + innerHeight < parseFloat(document.body.style.minHeight)) holdPage(scrollY); }, { passive: true });
  for (const id of ['jobs', 'savedList']) {
    $(id).addEventListener('click', (e) => {
      const x = e.target.closest('.job-x');
      if (!x) return;
      const rows = [...$(id).children];
      // detail 0 = pressed with the keyboard: the focus goes on to the next × as well.
      removing = { id, at: rows.indexOf(x.closest('.job')), count: rows.length, top: x.getBoundingClientRect().top, keys: e.detail === 0 };
      holdPage(scrollY);
    }, true);
  }
  function keepPlace(id) {
    const rows = $(id).children;
    if (!removing || removing.id !== id || rows.length >= removing.count) return;
    const { at, top, keys } = removing;
    removing = null;
    const x = rows.length && rows[Math.min(at, rows.length - 1)].querySelector('.job-x');
    if (!x) return;
    const to = Math.max(0, scrollY + x.getBoundingClientRect().top - top);
    holdPage(to);
    scrollTo(0, to);
    if (keys) x.focus({ preventScroll: true });
  }

  // ---------- list ----------

  function render() {
    const waiting = jobs.some((j) => j.status === 'waiting' || j.status === 'running');
    const done = jobs.some((j) => j.status === 'done');
    $('empty').hidden = jobs.length > 0 || live.length > 0;
    $('pause').hidden = !waiting && !paused;
    $('sort').hidden = jobs.filter((j) => j.status === 'waiting').length < 2;
    // Running: an icon alone (its name for screen readers and on hover). Paused: icon and word, filled.
    const pause = $('pause');
    // A start time with no files yet: there's nothing to start, so the button turns the timer off.
    const timerOnly = startAt > 0 && !waiting;
    const resume = timerOnly ? 'Turn off the timer' : startAt ? 'Start now' : 'Resume';
    pause.classList.toggle('primary', paused && !timerOnly);
    pause.classList.toggle('ghost', !paused || timerOnly);
    pause.classList.toggle('paused', paused);
    pause.classList.toggle('timer-only', timerOnly);
    // Paused: the running job's bar stands still too (no sweep).
    $('jobs').classList.toggle('paused', paused);
    pause.querySelector('span').textContent = paused ? t(resume) : '';
    pause.title = paused ? '' : t('Pause');
    pause.setAttribute('aria-label', t(paused ? resume : 'Pause'));
    $('later').querySelector('span').textContent = startAt ? t('Starts at {time}', { time: dayTime(startAt) }) : t('Start later');
    $('laterNote').hidden = !startAt;
    showLid();
    $('saveAll').hidden = !done;
    $('clearDone').hidden = !done;
    // The list is drawn anew: an arrow that had the focus keeps it, on the file
    // it moved, so pressing it again moves the file further.
    const arrow = document.activeElement && document.activeElement.closest('#jobs .job-move');
    const focus = arrow && { id: arrow.closest('.job').dataset.id, move: arrow.dataset.move };
    const rows = jobs.map(jobRow);
    if (live.length) {
      // Above the first file that waits for them, else after the last unfinished one, else last.
      const next = jobs.findIndex((j) => active(j) && !j.ahead);
      const last = jobs.map(active).lastIndexOf(true);
      rows.splice(next >= 0 ? next : last >= 0 ? last + 1 : jobs.length, 0, ...live.map(liveRow));
    }
    $('jobs').replaceChildren(...rows);
    if (focus) {
      const li = [...$('jobs').children].find((r) => r.dataset.id === focus.id);
      const b = li && (li.querySelector(`.job-move[data-move="${focus.move}"]:enabled`) || li.querySelector('.job-move:enabled'));
      if (b) b.focus();
    }
    keepPlace('jobs');
  }

  // Subtitles written down from the video's sound (the popup's "Make subtitles
  // from the audio"): marked, so no one expects the care of subtitles a person made.
  function audioChip() {
    const c = el('span', 'audio-chip');
    c.innerHTML = '<svg width="11" height="11" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 7v2M5 4.5v7M8 2v12M11 4.5v7M14 7v2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    c.append(t('From audio'));
    c.title = t('Written down from the video’s sound by a speech model, so it can have mistakes that subtitles made by a person wouldn’t.');
    return c;
  }

  // ▬▬ ▬▬▬▬ with "✓ Reading all the lines first" | "Translating · 128 / 460 lines   About 12 min left" under it.
  function stepsBar(job, prog, lines) {
    const box = el('div', 'job-steps');
    box.style.gridTemplateColumns = job.plan.map((p) => STEPS[p].w + 'fr').join(' ');
    const now = prog.step - 1;
    const bars = [], labels = [];
    job.plan.forEach((p, i) => {
      const when = i < now ? 'done' : i === now ? 'now' : 'next';
      const bar = el('div', 'step-bar ' + when);
      const fill = el('span');
      // Reading runs on how long it took this model last time; the others on lines done.
      const part = when === 'done' ? 1 : when === 'next' ? 0
        : p === 'notes' ? prog.reading || 0 : (p === 'clean' ? cleanDone(job) : linesDone(job)) / job.lines.length;
      fill.style.width = Math.floor(part * 100) + '%';
      bar.append(fill);
      bars.push(bar);
      const label = el('div', 'step-label ' + when, (when === 'done' ? '✓ ' : '') + t(STEPS[p].name) + (when === 'now' && p !== 'notes' ? ' · ' + lines.replace(/ /g, '\u00a0') : ''));
      if (STEPS[p].why) label.title = t(STEPS[p].why);
      labels.push(label);
    });
    // The time left sits at the right end, under the last part of the bar.
    const eta = SubSettings.etaText(prog, t);
    if (eta) {
      const last = labels[labels.length - 1];
      // Translation not started yet: "Translation starts in about 5 min · About 14 min left"
      // already says what comes, so it takes the place of "Translating", up top like the other labels.
      const waiting = prog.startsIn != null && last.classList.contains('next');
      const name = el('span', '', last.textContent);
      last.textContent = '';
      // A long one breaks between its parts, never inside one, and stays in the card.
      const etaEl = el('span', 'step-eta' + (waiting ? ' alone' : ''));
      eta.split(' · ').forEach((piece, i) => { if (i) etaEl.append(' · '); etaEl.append(el('span', '', piece)); });
      last.append(...(waiting ? [] : [name]), etaEl);
    }
    box.append(...bars, ...labels);
    return box;
  }

  function jobRow(job) {
    const li = el('li', 'job ' + job.status);
    li.dataset.id = job.id;
    const head = el('div', 'job-head');
    if (job.status === 'done') {
      const check = el('span', 'job-check', '✓');
      const since = cheer.get(job.id) ? Date.now() - cheer.get(job.id) : Infinity;
      if (since < 700) { check.classList.add('cheer'); check.style.animationDelay = -since + 'ms'; }
      head.append(check);
    }
    const name = el('span', 'job-name', job.title || job.name);
    name.title = job.title || job.name;
    const x = el('button', 'ghost job-x', '×');
    x.title = t('Remove from the queue');
    x.setAttribute('aria-label', t('Remove from the queue'));
    x.addEventListener('click', () => edit({ id: job.id }));
    head.append(name, ...(job.audio ? [audioChip()] : []), el('span', 'job-lang', (SubSettings.flag(job.lang) + ' ' + SubSettings.languageName(job.lang)).trim()), x);

    const total = job.lines.length;
    const fixing = job.status === 'running' && job.phase === 'clean';
    // Paused while fixing the transcript: the bar keeps how far the fixing got (nothing is lost).
    const n = job.status === 'done' ? total : fixing || (job.status === 'waiting' && job.phase === 'clean') ? cleanDone(job) : linesDone(job);
    const prog = job.status === 'running' && !job.retry ? SubSettings.jobProgress(job) : null;
    const bar = el('div', 'job-bar');
    const fill = el('span');
    // Reading the whole file: the bar runs on how long it took this model last time.
    fill.style.width = Math.floor((prog && prog.reading != null ? prog.reading : n / total) * 100) + '%';
    bar.append(fill);
    const lines = n + ' / ' + t('{n} lines', { n: total });
    const steps = prog && prog.steps > 1 ? stepsBar(job, prog, lines) : null;

    const note = job.status === 'done' ? t('Done') + ' · ' + t('{n} lines', { n: total }) + (job.model ? ' · ' + job.model : '')
      : job.status === 'error' ? t('Stopped') + ': ' + job.error
        : job.status === 'running' ? (job.retry ? t('Didn’t work, trying again soon: {error}', { error: job.retry })
          : (prog && prog.steps > 1 ? t('Step {n} of {total}', { n: prog.step, total: prog.steps }) + ' · ' : '')
            + (fixing ? t('Fixing the transcript') + ' · ' + lines
              : job.phase === 'notes' ? t('Reading all the lines first') + ' · ' + t('{n} lines', { n: total })
                : t('Translating') + ' · ' + lines))
          : (startAt ? t('Starts at {time}', { time: dayTime(startAt) }) : paused ? t('Paused') : t('Waiting')) + (n ? ' · ' + lines : '');
    const foot = el('div', 'job-foot');
    foot.append(job.status === 'done' ? shownNote(job.id, el('span', 'job-note', note)) : el('span', 'job-note', note));
    if (job.status === 'done') {
      if (job.page) foot.append(playButton(() => playJob(job)));
      foot.append(showOnButton(job.id, () => ({ name: outName(job), text: outSrt(job), made: { lang: job.lang, model: job.model || 'Google', from: 'queue', audio: !!job.audio },
        ...(job.audio ? { record: { name: outName(job), b64: b64(outSrt(job)), encoding: 'utf-8', usedEncoding: 'utf-8', translatedTo: job.lang, origLang: job.spoken || '', lib: libKeyOf(job),
          original: { name: job.source || job.name, b64: b64(SubLib.toSRT(job.lines)), encoding: 'utf-8', usedEncoding: 'utf-8' } } } : {}) }), !job.page));
      const b = el('button', '', t('Download .srt'));
      b.addEventListener('click', () => download(job));
      foot.append(b);
    } else if (job.status === 'error') {
      const b = el('button', '', t('Try again'));
      b.addEventListener('click', async () => { job.status = 'waiting'; job.error = ''; await save(); render(); run(); });
      foot.append(b);
    } else if (job.status === 'waiting') {
      // With two or more in line, the arrows change which goes first.
      const waiting = waitingOrder();
      if (waiting.length > 1) {
        const at = waiting.indexOf(job);
        const order = el('span', 'job-order');
        // From the third place on: one step up does the same from the second.
        if (at > 1) order.append(moveButton({ id: job.id, move: 'top' }));
        order.append(moveButton({ id: job.id, move: -1 }, at === 0), moveButton({ id: job.id, move: 1 }, at === waiting.length - 1));
        foot.append(order);
      }
    }
    // A model job runs in steps: the bar is split into them, each named under its part.
    if (steps) li.append(head, steps); else li.append(head, bar, foot);
    if (job.status === 'done' && job.audio) {
      const removed = removedBlock(job.id, job.heard, jobOps(job));
      if (removed) li.append(removed);
    }
    // The page it was added from, where Play shows it.
    if (job.page) {
      const from = el('div', 'saved-meta', siteName(job.page));
      from.title = job.page;
      li.insertBefore(from, steps || bar);
    }
    return li;
  }

  // A pass started over a video, while it runs: only shown here, with its own
  // tab doing the work. × stops it, as Stop does in the card over the video.
  function liveRow(l) {
    const li = el('li', 'job ' + (l.paused ? 'waiting' : 'running'));
    li.dataset.id = l.key;
    const head = el('div', 'job-head');
    const name = el('span', 'job-name', l.name);
    name.title = l.name;
    const x = el('button', 'ghost job-x', '×');
    x.title = t('Stop');
    x.setAttribute('aria-label', t('Stop'));
    x.addEventListener('click', () => chrome.tabs.sendMessage(l.tabId, { type: 'ai-live-stop', to: l.to }, { frameId: l.frameId }).catch(() => forgetLive(l)));
    head.append(name, el('span', 'job-lang', (SubSettings.flag(l.to) + ' ' + SubSettings.languageName(l.to)).trim()), x);
    const from = el('div', 'saved-meta', siteName(l.page));
    from.title = l.page;
    const bar = el('div', 'job-bar');
    const fill = el('span');
    fill.style.width = Math.floor((l.done / l.total) * 100) + '%';
    bar.append(fill);
    const foot = el('div', 'job-foot');
    const above = jobs.some((j) => j.ahead && active(j));
    const below = jobs.some((j) => !j.ahead && j.status === 'waiting');
    foot.append(el('span', 'job-note', t(l.paused && above ? 'Waiting' : l.paused ? 'Paused' : 'Improving') + ' · ' + l.model + ' · ' + l.done + ' / ' + t('{n} lines', { n: l.total })));
    if (above || below) {
      const order = el('span', 'job-order');
      order.append(moveButton({ live: true, move: -1 }, !above), moveButton({ live: true, move: 1 }, !below));
      foot.append(order);
    }
    li.append(head, from, bar, foot);
    return li;
  }

  function moveButton(change, last) {
    const move = change.move;
    const label = t(move === 'top' ? 'Move to the top' : move < 0 ? 'Move up' : 'Move down');
    const b = el('button', 'ghost job-move', move === 'top' ? '' : move < 0 ? '↑' : '↓');
    if (move === 'top') b.innerHTML = '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1.2h8M6 11V4M3 6.8L6 3.8l3 3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    b.dataset.move = move;
    b.title = label;
    b.setAttribute('aria-label', label);
    b.disabled = !!last;
    b.addEventListener('click', () => edit(change));
    return b;
  }

  // ---------- lines the AI removed ----------
  // Lines of a transcript the model said were never said (made up over music or
  // noise) are listed under its card, each with Put back: the line goes in again
  // where it was heard, translated like the others, in the queue and the saved copy.
  const clock = (ms) => {
    const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0');
  };
  const openRemoved = new Set(); // card ids whose list is open
  const TALK = 0.3; // the share of speech from which a line counts as talked (as content.js's doubt)
  function speechMeter(share) {
    const talk = share >= TALK;
    const w = el('span', 'speech' + (talk ? ' talk' : ''));
    const bar = el('i'), fill = el('b');
    fill.style.width = Math.round(share * 100) + '%';
    bar.append(fill);
    w.append(bar, t(talk ? 'speech {n} %' : 'music · speech {n} %', { n: Math.round(share * 100) }));
    w.title = t('How much of this line’s time the speech detector heard someone talking.');
    return w;
  }
  const CHEVRON = '<svg width="10" height="6" viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // ops: { putBack(i), takeOut(i) }, each returning a promise.
  function removedBlock(id, heard, ops) {
    const rows = (heard || []).map((h, i) => ({ h, i })).filter(({ h }) => h.cut || h.putBack);
    if (!rows.length) return null;
    const open = openRemoved.has(id);
    const gone = rows.filter(({ h }) => h.cut);
    const back = rows.length - gone.length;
    const box = el('div', 'removed');
    box.dataset.review = id;
    const head = el('div', 'removed-head');
    const toggle = el('button', 'removed-toggle', gone.length ? t('AI removed {n} lines as not said', { n: gone.length }) : t('All removed lines are back'));
    if (back && gone.length) toggle.append(' · ' + t('{n} put back', { n: back }));
    toggle.insertAdjacentHTML('beforeend', CHEVRON);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.addEventListener('click', () => { if (open) openRemoved.delete(id); else openRemoved.add(id); render(); renderSaved(); });
    head.append(toggle);
    const talked = gone.filter(({ h }) => typeof h.speech === 'number' && h.speech >= TALK);
    if (open && talked.length) {
      const all = el('button', 'removed-all', t('Put back all with speech ({n})', { n: talked.length }));
      all.addEventListener('click', async () => {
        all.disabled = true;
        try { for (const { i } of talked) await ops.putBack(i); } catch (e) { say(e.message, true); }
        render(); renderSaved();
      });
      head.append(all);
    }
    box.append(head);
    if (open) {
      const list = el('ul', 'removed-list');
      for (const { h, i } of rows) {
        const row = el('li', h.putBack ? 'back' : '');
        row.append(el('span', 'removed-time', clock(h.start)), el('span', 'removed-text', h.text));
        if (typeof h.speech === 'number') row.append(speechMeter(h.speech));
        const busy = (b, label) => async (fn) => {
          b.disabled = true;
          b.textContent = label;
          try { await fn(); } catch (e) { say(e.message, true); b.disabled = false; }
          render(); renderSaved();
        };
        if (h.putBack) {
          const undo = el('button', 'undo', t('Undo'));
          undo.title = t('Takes this line out again.');
          undo.addEventListener('click', () => busy(undo, t('Undo'))(() => ops.takeOut(i)));
          row.append(el('span', 'restored', '✓ ' + t('Put back (done)')), undo); // English "Put back"; other languages say it's done
        } else {
          const b = el('button', '', t('Put back'));
          b.title = t('Adds this line again where it was heard, translated.');
          b.addEventListener('click', () => busy(b, t('Putting back…'))(() => ops.putBack(i)));
          row.append(b);
        }
        list.append(row);
      }
      box.append(list);
    }
    return box;
  }
  // One line in the job's language, with the lines heard before it as context.
  async function translateOne(heard, i, lang, spoken) {
    const text = heard[i].text;
    if (spoken && spoken === lang.split('-')[0]) return text;
    const before = heard.slice(0, i).filter((h) => !h.cut).slice(-4).map((h) => toHtml(h.text));
    if (isAi()) {
      const res = await ask({ type: 'ai-translate', to: lang, texts: [toHtml(text)], before, lane: 'putback' });
      if (res && res.ok && res.texts && res.texts[0] && !NOT_SAID.test(res.texts[0])) return fromHtml(res.texts[0]);
    }
    const res = await ask({ type: 'translate', to: lang, texts: [toHtml(text)] });
    if (res && res.ok && res.texts && res.texts[0]) return fromHtml(res.texts[0]);
    throw new Error((res && res.error) || t('Translation failed.'));
  }
  const mark = (heard, i, back) => heard.map((h, k) => (k === i ? Object.assign({}, h, { cut: !back, putBack: back }) : h));
  const posOf = (list, start) => { const k = list.findIndex((c) => c.start > start); return k < 0 ? list.length : k; };
  // The line said at h's moment with h's words, in a list of cues (to take a put-back line out again).
  const atOf = (list, h, text) => list.findIndex((c) => c.start === h.start && c.end === h.end && (text == null || c.text === text));
  const libKeyOf = (job) => 'lib:' + outName(job) + '|' + job.lang;
  const jobOfSaved = (item) => jobs.find((j) => j.status === 'done' && j.audio && j.heard && libKeyOf(j) === item.key);
  // The saved copy follows the job: translation, what was said (orig, the second line) and the marks.
  async function syncSaved(job) {
    const key = libKeyOf(job);
    const item = (await chrome.storage.local.get(key))[key];
    if (item) await chrome.storage.local.set({ [key]: Object.assign(item, { srt: outSrt(job), orig: SubLib.toSRT(job.lines), heard: job.heard }) });
  }
  const jobOps = (job) => ({
    async putBack(i) {
      const h = job.heard[i];
      if (!h.cut) return;
      const text = await translateOne(job.heard, i, job.lang, job.spoken);
      const pos = posOf(job.lines, h.start);
      job.lines.splice(pos, 0, { start: h.start, end: h.end, text: h.text });
      job.out.splice(pos, 0, text);
      job.heard = mark(job.heard, i, true);
      await save();
      await syncSaved(job);
    },
    async takeOut(i) {
      const h = job.heard[i];
      const at = atOf(job.lines, h, h.text);
      if (at >= 0) { job.lines.splice(at, 1); job.out.splice(at, 1); }
      job.heard = mark(job.heard, i, false);
      await save();
      await syncSaved(job);
    },
  });
  const savedOps = (item) => {
    const job = jobOfSaved(item);
    if (job) return jobOps(job);
    const write = async (srt, orig, heard) => {
      const { key, ...kept } = item;
      await chrome.storage.local.set({ [key]: Object.assign(kept, { srt, heard }, orig != null ? { orig } : {}) });
    };
    return {
      async putBack(i) {
        const h = item.heard[i];
        if (!h.cut) return;
        const text = await translateOne(item.heard, i, item.lang, item.spoken);
        const cues = SubLib.parse(item.srt);
        cues.splice(posOf(cues, h.start), 0, { start: h.start, end: h.end, text });
        let orig = null;
        if (item.orig) { const o = SubLib.parse(item.orig); o.splice(posOf(o, h.start), 0, { start: h.start, end: h.end, text: h.text }); orig = SubLib.toSRT(o); }
        await write(SubLib.toSRT(cues), orig, mark(item.heard, i, true));
      },
      async takeOut(i) {
        const h = item.heard[i];
        const cues = SubLib.parse(item.srt);
        const at = atOf(cues, h);
        if (at >= 0) cues.splice(at, 1);
        let orig = null;
        if (item.orig) { const o = SubLib.parse(item.orig); const k = atOf(o, h); if (k >= 0) o.splice(k, 1); orig = SubLib.toSRT(o); }
        await write(SubLib.toSRT(cues), orig, mark(item.heard, i, false));
      },
    };
  };

  // ---------- saved subtitles ----------

  // "Select" in the heading: boxes instead of ticks, then Download or Delete for the chosen ones.
  let selecting = false;
  const chosen = new Set(); // keys
  let savedItems = [];
  let stay = null; // the card to keep in its place when the cards change height
  const picked = () => savedItems.filter((i) => chosen.has(i.key));

  function setSelecting(on) {
    const rows = [...$('savedList').children];
    const under = on ? 0 : $('savedActions').getBoundingClientRect().bottom;
    const first = rows.findIndex((li) => li.getBoundingClientRect().bottom > under);
    if (first >= 0) stay = { keys: rows.slice(first).map((li) => li.dataset.key), top: rows[first].getBoundingClientRect().top };
    holdPage(scrollY);
    selecting = on;
    chosen.clear();
  }
  function keepStay() {
    if (!stay) return;
    const { keys, top } = stay;
    stay = null;
    const li = [...$('savedList').children].find((r) => keys.includes(r.dataset.key));
    if (!li) return;
    const to = Math.max(0, scrollY + li.getBoundingClientRect().top - top);
    holdPage(to);
    scrollTo(0, to);
  }

  let undo = null; // what the last Delete took, until the next action or a reload
  function savedNote(text, records) {
    undo = records || null;
    $('savedNote').textContent = text;
    if (!undo) return;
    const b = el('button', '', t('Undo'));
    b.addEventListener('click', async () => { const back = undo; savedNote(''); if (back) await chrome.storage.local.set(back); });
    $('savedNote').append(b);
  }

  function savedHead() {
    $('saved').classList.toggle('selecting', selecting);
    $('savedTitle').textContent = selecting ? t('{n} selected', { n: chosen.size }) : t('Saved subtitles');
    const add = (text, cls, fn) => {
      const b = el('button', cls, t(text));
      b.addEventListener('click', fn);
      return b;
    };
    const had = document.activeElement && document.activeElement.closest('#savedActions button');
    const at = had ? [...$('savedActions').children].indexOf(had) : -1;
    if (!savedItems.length) return $('savedActions').replaceChildren();
    if (!selecting) {
      $('savedActions').replaceChildren(add('Select', 'ghost', () => { savedNote(''); setSelecting(true); renderSaved(); }));
    } else {
      const all = chosen.size === savedItems.length;
      const del = add('Delete', 'ghost delete', deletePicked);
      const down = add('Download', 'primary', downloadPicked);
      del.disabled = down.disabled = !chosen.size;
      $('savedActions').replaceChildren(
        add(all ? 'Select none' : 'Select all', 'ghost', () => {
          chosen.clear();
          if (!all) for (const i of savedItems) chosen.add(i.key);
          for (const li of $('savedList').children) markPicked(li);
          savedHead();
        }), del, down,
        add('Cancel', 'ghost', () => { setSelecting(false); renderSaved(); }));
    }
    // Drawn anew: the button that had the focus keeps it.
    const b = at >= 0 && $('savedActions').children[at];
    if (b) b.focus({ preventScroll: true });
  }
  function markPicked(li) {
    const on = chosen.has(li.dataset.key);
    li.classList.toggle('on', on);
    li.querySelector('.job-pick').checked = on;
  }

  // One file as it is, more as one ZIP: the browser would ask about a row of downloads.
  async function downloadPicked() {
    const items = picked();
    if (!items.length) return;
    const d = new Date();
    const name = items.length === 1 ? items[0].name
      : 'subtitles-' + [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-') + '.zip';
    SubLib.saveText(items.length === 1 ? items[0].srt : zip(items.map((i) => ({ name: i.name, text: i.srt, t: i.t }))), name);
    setSelecting(false);
    savedNote('✓ ' + t('Saved to Downloads') + ' · ' + name);
    await renderSaved();
  }
  async function deletePicked() {
    const keys = picked().map((i) => i.key);
    if (!keys.length) return;
    const records = await chrome.storage.local.get(keys);
    setSelecting(false);
    await SubSettings.forgetSaved(keys);
    savedNote(t('{n} deleted', { n: keys.length }), records);
    await renderSaved();
  }

  // A plain ZIP, not compressed (subtitles are small): each file after its header, then the list of them.
  function zip(files) {
    const crc = (bytes) => {
      let c = -1;
      for (const b of bytes) { c ^= b; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xEDB88320 : 0); }
      return ~c >>> 0;
    };
    const enc = new TextEncoder();
    const used = new Set();
    const parts = [], list = [];
    let at = 0;
    for (const f of files) {
      // No folders and no characters Windows refuses; a name that is there already gets " (2)".
      const clean = f.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
      let name = clean;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = clean.replace(/(\.[^.]*)?$/, (ext) => ' (' + n + ')' + ext);
      used.add(name.toLowerCase());
      const nameBytes = enc.encode(name), data = enc.encode(f.text);
      const d = new Date(f.t || Date.now());
      // Version 2.0, names in UTF-8, stored, time, date, checksum, size twice, length of the name, nothing extra.
      const info = new DataView(new ArrayBuffer(26));
      info.setUint16(0, 20, true);
      info.setUint16(2, 0x0800, true);
      info.setUint16(6, d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, true);
      info.setUint16(8, d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate(), true);
      info.setUint32(10, crc(data), true);
      info.setUint32(14, data.length, true);
      info.setUint32(18, data.length, true);
      info.setUint16(22, nameBytes.length, true);
      const where = new DataView(new ArrayBuffer(14)); // comment, disk and attributes stay 0
      where.setUint32(10, at, true);
      parts.push(Uint8Array.of(0x50, 0x4B, 3, 4), info, nameBytes, data);
      list.push(Uint8Array.of(0x50, 0x4B, 1, 2, 20, 0), info, where, nameBytes);
      at += 30 + nameBytes.length + data.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054B50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, list.reduce((n, p) => n + p.byteLength, 0), true);
    end.setUint32(16, at, true);
    return new Blob([...parts, ...list, end]);
  }

  async function renderSaved() {
    const items = savedItems = await SubSettings.loadSaved().catch(() => []);
    $('savedEmpty').hidden = items.length > 0;
    for (const key of chosen) if (!items.some((i) => i.key === key)) chosen.delete(key);
    if (!items.length) selecting = false;
    savedHead();
    const when = new Intl.DateTimeFormat(SubI18n.dates, { dateStyle: 'medium', timeStyle: 'short' });
    $('savedList').replaceChildren(...items.map((item) => {
      const li = el('li', 'job saved done');
      li.dataset.key = item.key;
      const head = el('div', 'job-head');
      // The video's name leads, as in the queue; the file name (often "youtube-<id>.en.vi.srt") goes underneath.
      // Its name links back to where it was watched (the subtitles come back there by themselves).
      const title = item.title || item.name;
      const link = item.page && !selecting;
      const name = el(link ? 'a' : 'span', 'job-name', title);
      name.title = title;
      if (link) {
        name.href = item.page;
        name.target = '_blank';
        name.rel = 'noopener';
      }
      const x = el('button', 'ghost job-x', '×');
      x.title = t('Delete');
      x.setAttribute('aria-label', t('Delete'));
      x.addEventListener('click', () => { savedNote(''); SubSettings.forgetSaved(item.key); });
      const box = el('input', 'job-pick');
      box.type = 'checkbox';
      box.setAttribute('aria-label', title);
      box.addEventListener('change', () => {
        if (box.checked) chosen.add(item.key); else chosen.delete(item.key);
        markPicked(li);
        savedHead();
      });
      head.append(selecting ? box : el('span', 'job-check', '✓'), name, ...(item.audio ? [audioChip()] : []), el('span', 'job-lang', (SubSettings.flag(item.lang) + ' ' + SubSettings.languageName(item.lang)).trim()), ...(selecting ? [] : [x]));
      const meta = el('div', 'saved-meta');
      const day = new Intl.DateTimeFormat(SubI18n.dates, { dateStyle: 'medium' });
      const life = item.until ? t('Deleted on {date}', { date: day.format(item.until) }) : t('Kept forever');
      meta.append([when.format(item.t), item.model, life].filter(Boolean).join(' · '));
      const file = el('div', 'saved-meta saved-file', item.name);
      file.title = item.name;
      if (selecting) {
        li.append(head, meta, ...(title !== item.name ? [file] : []));
        li.addEventListener('click', (e) => { if (e.target !== box) box.click(); });
        markPicked(li);
        return li;
      }
      const foot = el('div', 'job-foot');
      foot.append(shownNote('saved:' + item.key, el('span', 'job-note', '')));
      const made = { lang: item.lang, model: item.model || 'Google', from: 'saved', audio: !!item.audio };
      if (item.page) foot.append(playButton(() => play(item.page, savedRecord(item, made))));
      foot.append(showOnButton('saved:' + item.key, () => ({ name: item.name, text: item.srt, made, record: savedRecord(item, made) }), !item.page));
      const b = el('button', '', t('Download .srt'));
      b.addEventListener('click', () => SubLib.saveText(item.srt, item.name));
      foot.append(b);
      li.append(head, meta, ...(title !== item.name ? [file] : []), foot);
      const removed = item.audio && removedBlock('saved:' + item.key, item.heard, savedOps(item));
      if (removed) li.append(removed);
      return li;
    }));
    keepPlace('savedList');
    keepStay();
  }

  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && selecting && !e.defaultPrevented) { setSelecting(false); renderSaved(); }
  });

  // Unfinished files first: whoever comes back to them sees how far they got, above the
  // settings. Decided once, as the page opens; it never moves under your hands.
  const inbox = Object.keys(await chrome.storage.local.get(null)).some((k) => k.startsWith(INBOX));
  if (inbox || live.length || jobs.some(active)) document.querySelector('.settings').before($('queue'));

  render();
  // "Saved subtitles" in the popup opens this page at that list; the card over a
  // video opens it at a transcript's removed lines (#review=<its key>).
  async function followHash() {
    const m = /^#review=(.+)$/.exec(location.hash);
    if (!m) { await renderSaved(); if (location.hash === '#saved') $('saved').scrollIntoView(); return; }
    const key = decodeURIComponent(m[1]);
    openRemoved.add('saved:' + key);
    const job = jobs.find((j) => j.status === 'done' && j.audio && libKeyOf(j) === key);
    if (job) openRemoved.add(job.id);
    render();
    await renderSaved();
    const box = document.querySelector(`.removed[data-review="${CSS.escape(job ? job.id : 'saved:' + key)}"]`) || document.querySelector(`.removed[data-review="${CSS.escape('saved:' + key)}"]`);
    if (box) {
      box.scrollIntoView({ block: 'center' });
      box.classList.remove('flash');
      void box.offsetWidth;
      box.classList.add('flash');
    }
  }
  followHash();
  addEventListener('hashchange', followHash);
  // A running job's bar and time left move on by themselves: every 2 s while
  // the model reads the whole file (that bar runs on time), else every 30 s.
  let ticks = 0;
  setInterval(() => {
    ticks++;
    if (!current || current.status !== 'running' || document.hidden) return;
    if (current.phase === 'notes' || ticks % 15 === 0) render();
  }, 2000);
  run();
})();

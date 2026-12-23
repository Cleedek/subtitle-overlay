// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// Videos sent to someone as a link, in the queue page: the "Send as a link" window, the list of
// sent links, and the uploads that follow the queue (see lib/links.js for what is stored).
// It reads the queue from storage, so it works the same whichever open copy runs it.
globalThis.SubLinks = (function () {
  'use strict';
  const { SubLib, SubSettings, SubI18n } = globalThis;
  const $ = (id) => document.getElementById(id);
  const t = SubI18n.t;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const ask = (msg) => chrome.runtime.sendMessage(msg).then((r) => r || { ok: false }).catch((e) => ({ ok: false, error: e.message, offline: true }));
  const label = (code) => (SubSettings.flag(code) + ' ' + SubSettings.languageName(code)).trim();

  let links = [], jobs = new Map(), people = [], from = '';
  async function read() {
    const all = await chrome.storage.local.get(null);
    const under = (start) => Object.keys(all).filter((k) => k.startsWith(start) && all[k]).map((k) => all[k]);
    // Past its time the server has deleted it too.
    const over = under('link:').filter((l) => l.expires && l.expires <= Date.now()).map((l) => 'link:' + l.id);
    if (over.length) await chrome.storage.local.remove(over);
    links = under('link:').filter((l) => !over.includes('link:' + l.id)).sort((a, b) => b.t - a.t);
    jobs = new Map(((all.batchQueue || {}).jobs || []).concat(under('queue:')).map((j) => [j.id, j]));
    people = Array.isArray(all.linkPeople) ? all.linkPeople : [];
    from = all.linkFrom || '';
  }
  // Changes one stored link, unless it was deleted meanwhile.
  async function change(id, what) {
    const key = 'link:' + id;
    const l = (await chrome.storage.local.get(key))[key];
    if (l) await chrome.storage.local.set({ [key]: Object.assign(l, what) });
  }

  // ---------- the button on a file in the queue ----------

  function row(job) {
    if (!SubSettings.youTubeId(job.page)) return null;
    const box = el('div', 'send-row');
    const names = links.filter((l) => l.jobId === job.id).map((l) => l.name);
    box.append(el('span', 'job-note', names.length ? t('For {name}', { name: new Intl.ListFormat(SubI18n.lang, { type: 'conjunction' }).format(names) }) : ''));
    const b = el('button', 'ghost', t('Send as a link'));
    b.addEventListener('click', () => open(job));
    box.append(b);
    return box;
  }

  // ---------- the window ----------

  let sending = null, editing = null, who = ''; // the job, or the link whose note is changed; '' = someone new
  function pick(id) {
    who = id;
    for (const b of $('sendPeople').children) b.setAttribute('aria-pressed', String(b.dataset.id === id));
    $('sendNew').hidden = !!id;
    $('sendName').required = !id && !editing;
    $('sendForget').hidden = !id;
    hint();
  }
  const langNow = () => (who ? people.find((p) => p.id === who).lang : $('sendLang').value);
  const date = (ms) => new Intl.DateTimeFormat(SubI18n.lang, { dateStyle: 'long' }).format(ms);
  // The value is in days from now; 'same' keeps the date the link has.
  function keepChoices(link) {
    const list = [['0', t('Forever')], ['365', t('1 year')], ['90', t('3 months')]];
    if (link && link.expires) list.unshift(['same', t('Deleted on {date}', { date: date(link.expires) })]);
    $('sendKeep').replaceChildren(...list.map(([value, text]) => Object.assign(el('option', '', text), { value })));
  }
  function hint() {
    const days = Number($('sendKeep').value) || 0;
    const works = t('The link works right away and the subtitles get better as the queue goes on. Anyone who has it can open it, until you delete it.')
      + (days ? ' ' + t('Deleted on {date}', { date: date(Date.now() + days * 24 * 3600 * 1000) }) + '.' : '');
    if (editing || langNow() === sending.lang) { $('sendHint').textContent = works; return; }
    const own = sending.status === 'done' || links.some((l) => l.jobId === sending.id);
    $('sendHint').textContent = t(own ? 'A second translation into {language} joins the queue.' : 'This file will be translated into {language} instead.', { language: SubSettings.languageName(langNow()) }) + ' ' + works;
  }
  function chips() {
    $('sendPeople').replaceChildren(...people.map((p) => [p.id, (SubSettings.flag(p.lang) + ' ' + p.name).trim()]).concat([['', t('Someone else')]]).map(([id, text]) => {
      const b = el('button', '', text);
      b.type = 'button';
      b.dataset.id = id;
      b.addEventListener('click', () => { pick(id); if (!id) $('sendName').focus(); });
      return b;
    }));
    $('sendPeople').hidden = !people.length;
  }
  function open(job, link) {
    sending = job; editing = link || null;
    $('sendTitle').textContent = t(link ? 'Edit' : 'Send as a link');
    $('sendVideo').textContent = link ? link.title : job.title || job.name;
    $('sendWho').hidden = !!link;
    $('sendFrom').value = link ? link.from : from;
    $('sendNote').value = link ? link.note : '';
    $('sendGo').textContent = t(link ? 'Save' : 'Copy link');
    keepChoices(link);
    fail('');
    if (link) { $('sendName').required = false; hint(); } else {
      $('sendName').value = '';
      $('sendLang').replaceChildren(...SubSettings.LANGUAGES.map(([code]) => Object.assign(el('option', '', label(code)), { value: code })));
      $('sendLang').value = job.lang;
      chips();
      pick(people.length ? people[0].id : '');
    }
    $('sendBox').showModal();
  }
  function fail(text) { $('sendError').hidden = !text; $('sendError').textContent = text; }
  async function go() {
    const name = $('sendFrom').value.trim(), note = $('sendNote').value.trim();
    fail('');
    $('sendGo').disabled = true;
    try {
      if (editing) {
        const l = editing;
        const keep = $('sendKeep').value, now = l.expires ? 'same' : '0';
        const r = await ask({ type: 'link-save', link: { ...(keep === now ? {} : { keep: Number(keep) }), id: l.id, video: l.video, title: l.title, lang: l.lang, secs: l.secs, from: name, note } });
        if (!r.ok) return fail(r.error === 'note' ? t('The name or note can’t hold a web address.') : t('Didn’t work: {error}', { error: r.error || t('Failed.') }));
        await change(l.id, { from: name, note, ...(r.expires == null ? {} : { expires: r.expires }) });
      } else {
        const person = who ? people.find((p) => p.id === who) : { id: crypto.randomUUID(), name: $('sendName').value.trim(), lang: $('sendLang').value };
        if (!person.name) return $('sendName').focus();
        const r = await ask({ type: 'link-send', jobId: sending.id, name: person.name, lang: person.lang, note, from: name, keep: Number($('sendKeep').value) });
        if (!r.ok) return fail(t('Didn’t work: {error}', { error: r.error || t('Failed.') }));
        // Whoever got one last comes first next time.
        await chrome.storage.local.set({ linkFrom: name, linkPeople: [person, ...people.filter((p) => p.id !== person.id && !(p.name === person.name && p.lang === person.lang))].slice(0, 12) });
        copied = (await copy(r.link.url)) ? r.link.id : '';
      }
      $('sendBox').close();
      await refresh();
      if (!editing) $('sent').scrollIntoView({ block: 'nearest' });
    } finally { $('sendGo').disabled = false; }
  }
  const copy = (text) => navigator.clipboard.writeText(text).then(() => true, () => false);

  // ---------- sent links ----------

  let copied = '', sure = ''; // link whose button says "Copied", or asks if it should really go
  function state(l) {
    if (l.error) return t(l.refused ? 'The subtitles can’t be sent: {error}' : 'Couldn’t send the subtitles, trying again soon: {error}', { error: l.error });
    if (!l.lines) return t('Preparing the first subtitles');
    if (l.ready) return t(l.improved ? 'Improved subtitles are there' : 'Subtitles are there');
    const job = jobs.get(l.jobId);
    const now = l.improved ? t('{n} % improved', { n: Math.floor((l.improved / l.lines) * 100) }) : t('Quick translation is there');
    return job && job.status === 'error' ? now + ' · ' + t('Stopped') : now;
  }
  function render() {
    $('sent').hidden = !links.length;
    const focus = document.activeElement && document.activeElement.closest('#sentList') && { id: document.activeElement.closest('li').dataset.id, act: document.activeElement.dataset.act };
    $('sentList').replaceChildren(...links.map((l) => {
      const li = el('li', 'job');
      li.dataset.id = l.id;
      const head = el('div', 'job-head');
      const name = el('a', 'job-name', l.title);
      Object.assign(name, { href: l.url, target: '_blank', rel: 'noopener', title: l.title });
      head.append(name, el('span', 'job-lang', label(l.lang)));
      const foot = el('div', 'job-foot');
      const button = (act, text, fn) => { const b = el('button', act === 'copy' ? '' : 'ghost', text); b.dataset.act = act; b.addEventListener('click', fn); return b; };
      foot.append(el('span', 'job-note' + (l.error ? ' error-text' : ''), [t('For {name}', { name: l.name }), state(l), l.expires && t('Deleted on {date}', { date: date(l.expires) })].filter(Boolean).join(' · ')));
      const del = button('delete', t(sure === l.id ? 'Delete for good?' : 'Delete'), async () => {
        if (sure !== l.id) { sure = l.id; return render(); }
        del.disabled = true;
        const r = await ask({ type: 'link-delete', id: l.id });
        sure = '';
        if (!r.ok) { del.disabled = false; del.textContent = t('Didn’t work: {error}', { error: r.error || t('Failed.') }); }
      });
      del.title = t('The link stops working for whoever has it.');
      foot.append(button('note', t('Edit'), () => open(null, l)), del,
        button('copy', t(copied === l.id ? 'Copied' : 'Copy link'), async () => { copied = (await copy(l.url)) ? l.id : ''; render(); }));
      li.append(head, foot);
      return li;
    }));
    if (focus) {
      const li = [...$('sentList').children].find((x) => x.dataset.id === focus.id);
      const b = li && li.querySelector(`[data-act="${focus.act}"]`);
      if (b) b.focus();
    }
  }

  // ---------- uploads ----------

  // First Google's quick translation of every line, then the model's lines as the queue gets them.
  const EVERY = 30000, AGAIN = 60000;
  const quick = new Map(); // job id -> { n, texts }
  const known = new Map(); // job id -> the job as last seen: cleared right after it finished, its link still gets the end
  const waitUntil = new Map(); // link id -> when to try again
  const toHtml = (raw) => SubLib.cleanText(raw).replace(/\n/g, '<br>');
  const fromHtml = (html) => String(html || '').replace(/\s*<br\s*\/?>\s*/gi, '\n').trim();
  async function push(l) {
    const here = jobs.get(l.jobId);
    if (here) known.set(l.jobId, here);
    const job = here || known.get(l.jobId);
    if (!job) {
      // Removed from the queue while this page was closed: what the link has is all there will be.
      if (l.ready || !l.lines) return;
      const r = await ask({ type: 'link-save', link: { ...meta(l), ready: true } });
      if (r.ok) await change(l.id, { ready: true });
      return;
    }
    const done = job.status === 'done', ready = done || !here, n = job.lines.length;
    const improved = !job.model ? 0 : done ? n : (job.out || []).filter(Boolean).length;
    const key = [n, improved, ready].join('|');
    if (l.sent === key || Date.now() < (waitUntil.get(l.id) || 0)) return;
    // A whole file at a time: not after every 30 lines.
    if (l.lines && !ready && Date.now() - l.pushed < EVERY) { waitUntil.set(l.id, l.pushed + EVERY); return; }
    let q = quick.get(job.id);
    if (!done && (!q || q.n !== n)) {
      const r = await ask({ type: 'translate', to: job.lang, texts: job.lines.map((c) => toHtml(c.text)) });
      if (!r.ok) return later(l, r.error);
      quick.set(job.id, q = { n, texts: r.texts.map(fromHtml) });
    }
    const srt = SubLib.toSRT(job.lines.map((c, i) => ({ start: c.start, end: c.end, text: (job.out || [])[i] || (q && q.n === n && q.texts[i]) || c.text })).filter((c) => String(c.text || '').trim()));
    const r = await ask({ type: 'link-save', link: { ...meta(l), srt, lines: SubLib.parse(srt).length, improved, ready } });
    if (r.error === 'gone') return chrome.storage.local.remove('link:' + l.id);
    // Not taken (too long, say): the same lines would be refused again.
    if (!r.ok && !r.offline && r.error && !/too_many|server/.test(r.error)) return change(l.id, { sent: key, error: r.error, refused: true });
    if (!r.ok) return later(l, r.error);
    waitUntil.delete(l.id);
    if (ready) { quick.delete(job.id); known.delete(job.id); }
    await change(l.id, { sent: key, pushed: Date.now(), lines: n, improved, ready, error: '', refused: false });
  }
  const meta = (l) => ({ id: l.id, video: l.video, title: l.title, lang: l.lang, secs: l.secs, from: l.from, note: l.note });
  async function later(l, error) {
    waitUntil.set(l.id, Date.now() + AGAIN);
    if (l.error !== error) await change(l.id, { error: error || t('Failed.') });
  }

  let started = false, changed = () => {};
  async function refresh() {
    await read();
    render();
    changed();
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && started && Object.keys(changes).some((k) => k === 'batchQueue' || k === 'linkPeople' || k === 'linkFrom' || k.startsWith('queue:') || k.startsWith('link:'))) refresh();
  });

  function followHash() {
    const m = /^#send=(.+)$/.exec(location.hash);
    if (!m) return;
    const job = jobs.get(decodeURIComponent(m[1]));
    history.replaceState(null, '', location.pathname); // the same file can be sent again from the card over the video
    if (job && !$('sendBox').open) open(job);
  }
  async function start() {
    await read();
    started = true;
    $('sendBox').querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); go(); });
    $('sendCancel').addEventListener('click', () => $('sendBox').close());
    $('sendLang').addEventListener('change', hint);
    $('sendKeep').addEventListener('change', hint);
    $('sendForget').addEventListener('click', async () => {
      people = people.filter((p) => p.id !== who);
      await chrome.storage.local.set({ linkPeople: people });
      chips();
      pick(people.length ? people[0].id : '');
    });
    render();
    followHash();
    addEventListener('hashchange', async () => { await read(); followHash(); });
    // One open copy uploads.
    navigator.locks.request('link-uploads', async () => {
      for (;;) {
        for (const l of links.slice()) { try { await push(l); } catch (e) { await later(l, e.message); } }
        await new Promise((r) => { const id = setTimeout(r, 5000); changed = () => { clearTimeout(id); setTimeout(r, 300); }; });
      }
    });
  }
  return { row, start, refresh };
})();

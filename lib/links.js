// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// A queued YouTube video sent to someone as a link (~/subtitle-share, /v/<id>), background part.
// Kept in storage: linkPeople [{ id, name, lang }], linkFrom (your name on the page), and one
// link:<id> each: { id, url, jobId, name (who it's for), video, title, lang, from, note, secs, t,
//   sent, pushed, lines, improved, ready, error, expires (0 = never) }. links.js in the queue page uploads the subtitles.
(function (root) {
  'use strict';
  const { SubSettings } = root;
  const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  // 22 characters nobody can guess (bytes past the last whole 62 are thrown away, so all are as likely).
  function newId() {
    let id = '';
    while (id.length < 22) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 248 && id.length < 22) id += LETTERS[b % 62];
    return id;
  }
  // "(3) Name - YouTube", a tab's own title, is just "Name".
  const cleanTitle = (title) => String(title || '').replace(/^\(\d+\)\s+/, '').replace(/\s+-\s+YouTube$/, '').trim() || 'YouTube';

  // { jobId, name, lang, note, from, keep (days, 0 = forever) }: makes the link on the server, then keeps it here.
  // Wanted in another language than the file's: an unfinished file nobody else gets changes its
  // language, otherwise a new one joins the queue and the first stays as it is.
  async function send({ jobId, name, lang, note, from, keep }, call, base, t, queueOpen) {
    const all = await chrome.storage.local.get(null);
    const queue = ((all.batchQueue || {}).jobs || []);
    const inbox = Object.keys(all).filter((k) => k.startsWith('queue:')).map((k) => all[k]);
    const jobs = queue.concat(inbox).filter((j) => j && Array.isArray(j.lines));
    const old = jobs.find((j) => j.id === jobId);
    const video = old && SubSettings.youTubeId(old.page);
    if (!video) throw new Error(t('This video isn’t in the queue any more.'));
    let job = old;
    const changes = {}, gone = [];
    if (lang !== old.lang) {
      job = jobs.find((j) => j !== old && j.lang === lang && SubSettings.youTubeId(j.page) === video && j.lines.length === old.lines.length);
      if (!job) {
        const { id, lang: was, out, chunks, sheet, ahead, retry, error, phase, plan, model, status, ...kept } = old;
        job = Object.assign(kept, { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), lang, out: [], chunks: [], status: 'waiting', error: '', model: '', added: Date.now() });
        changes['queue:' + job.id] = job;
      }
      if (old.status !== 'done' && !Object.keys(all).some((k) => k.startsWith('link:') && all[k].jobId === old.id && !(all[k].expires && all[k].expires <= Date.now()))) gone.push(old.id);
    }
    const last = job.lines[job.lines.length - 1];
    const link = { id: newId(), jobId: job.id, name, video, title: cleanTitle(job.title || job.name), lang, from: from != null ? from : all.linkFrom || '', note: note || '',
      secs: Math.round(job.dur > 0 ? job.dur : last.end / 1000), t: Date.now(), sent: '', pushed: 0, lines: 0, improved: 0, ready: false, error: '' };
    link.url = base + '/v/' + link.id;
    const r = await call('/link', { create: true, id: link.id, video, title: link.title, lang, from: link.from, note: link.note, secs: link.secs, keep: keep || 0 });
    if (!r || !r.ok) throw new Error(r && r.error === 'too_many' ? t('Too many links today. Try again tomorrow.') : r && r.error === 'note' ? t('The name or note can’t hold a web address.') : t('Failed.'));
    link.expires = r.expires || 0;
    await chrome.storage.local.set(Object.assign({ ['link:' + link.id]: link }, changes));
    // An open queue page takes it out itself (batch.js, edit): its next save would undo a change made here.
    for (const id of gone) {
      await chrome.storage.local.remove('queue:' + id);
      if (!queue.some((j) => j.id === id)) continue;
      if (await queueOpen()) await chrome.storage.local.set({ queueEdit: { t: Date.now(), id } });
      else await chrome.storage.local.set({ batchQueue: Object.assign({}, all.batchQueue, { jobs: queue.filter((j) => j.id !== id) }) });
    }
    return link;
  }
  root.SubLinks = { send };
})(globalThis);

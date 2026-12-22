// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// "Where did you find it?": the optional question on the last screen of the welcome page (#foundForm in
// welcome.html). Only the choice and the note are sent, and only on Send. Same file in all the extensions.
const FOUND_URL = 'https://feedback.cleedek.com/found'; // extension-feedback Worker, src/found.js
const ROUGH = 'A rough name or a link is enough';
// [what is sent, the choice, the follow-up question, its hint]. No follow-up where there's nothing useful to add.
const FOUND = [
  ['youtube', 'YouTube', 'Remember the channel or video?', ROUGH],
  ['tiktok', 'TikTok', 'Remember whose video it was?', ROUGH],
  ['instagram', 'Instagram', 'Remember whose post it was?', ROUGH],
  ['facebook', 'Facebook', 'Remember the page or group?', ROUGH],
  ['reddit', 'Reddit', 'Remember the subreddit?', ROUGH],
  ['store', 'Chrome Web Store'],
  ['google', 'Google search'],
  ['ai', 'AI chat', 'Which one?', 'For example ChatGPT, Claude or Gemini'],
  ['friend', 'A friend'],
  ['other', 'Somewhere else', 'Where was it?', 'A website, a newsletter, anything'],
];

function setupFound({ ext, i18n, close }) {
  const $ = (id) => document.getElementById(id);
  const t = i18n.t;
  let source = '';
  $('foundSources').replaceChildren(...FOUND.map(([value, name, ask, hint]) => {
    const label = document.createElement('label');
    const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'found', value });
    radio.addEventListener('change', () => {
      source = value;
      $('foundDetail').value = '';
      $('foundMore').hidden = !ask;
      $('foundAsk').textContent = ask ? t(ask) : '';
      $('foundDetail').placeholder = hint ? t(hint) : '';
      $('foundSend').disabled = false;
    });
    label.append(radio, t(name));
    return label;
  }));

  $('foundForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = $('foundSend');
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = t('Sending…');
    $('foundError').hidden = true;
    try {
      const res = await fetch(FOUND_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ext, source, detail: $('foundDetail').value.trim() }),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) throw new Error(String(res.status));
      $('foundForm').hidden = true;
      $('foundThanks').hidden = false;
      $('foundThanksTitle').focus();
    } catch (err) {
      // The answer stays filled in; Skip still works.
      $('foundError').hidden = false;
      button.textContent = t('Try again');
      button.disabled = false;
    }
  });
  $('foundSkip').addEventListener('click', close);
  $('foundClose').addEventListener('click', close);
}

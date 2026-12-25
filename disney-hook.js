// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// Runs inside Disney+'s own page, not the extension's sandbox. The clock of its
// <video> isn't the film's: it starts from zero wherever you began to watch and
// again after every jump, and it knows no length. Only the player itself, a
// property of <disney-web-player> that content.js can't see, knows both. This
// tells content.js how far the two clocks are apart, and passes it one request:
// to jump to a moment of the film.
(function () {
  'use strict';
  if (window.__subOverlayDisney) return;
  window.__subOverlayDisney = true;
  const fire = (detail) => document.dispatchEvent(new CustomEvent('subtitle-overlay-disney', { detail }));

  let sent = '';           // the last message, for a content.js that starts later
  let video = null;
  let lastMs = NaN;        // the player's position at the last look
  let lastTime = NaN;      // the video's own time then
  let movedAt = 0;         // the video's own time when the position last changed
  let shifts = [];

  function tell(state) {
    const detail = JSON.stringify(state);
    if (detail === sent) return;
    sent = detail;
    fire(detail);
  }

  function look() {
    const el = document.querySelector('disney-web-player');
    const player = el && el.mediaPlayer;
    const info = player && player.timeline && player.timeline.info;
    const v = el && (el.mediaElement instanceof HTMLVideoElement ? el.mediaElement : el.querySelector('video'));
    const ms = info && info.playheadPositionMs;
    if (!v || !Number.isFinite(ms)) {
      video = null;
      return tell(null);
    }
    if (v.seeking) return;
    const now = v.currentTime;
    const jumped = v !== video || Math.abs(now - lastTime) > 1;
    if (jumped || ms !== lastMs) {
      const shift = ms / 1000 - now;
      // The position is a little old each time it's read, never ahead: the largest
      // of the last few is the closest. A real jump starts over.
      if (jumped || Math.abs(shift - Math.max(...shifts)) > 0.6) shifts = [];
      shifts.push(shift);
      if (shifts.length > 12) shifts.shift();
      video = v;
      lastMs = ms;
      movedAt = now;
    }
    lastTime = now;
    const length = info.programDurationMs;
    tell({
      shift: Math.round(Math.max(...shifts) * 20) / 20,
      length: Number.isFinite(length) && length > 0 ? Math.round(length / 1000) : 0,
      // The video goes on but the film doesn't: an ad or a short clip inside it.
      held: now - movedAt > 2,
    });
  }
  setInterval(() => {
    try { look(); } catch (e) { /* the player changed: its own clock stays */ }
  }, 100);

  document.addEventListener('subtitle-overlay-disney-ask', () => { if (sent) fire(sent); });
  document.addEventListener('subtitle-overlay-disney-seek', (e) => {
    try {
      const player = document.querySelector('disney-web-player').mediaPlayer;
      if (Number.isFinite(e.detail) && e.detail >= 0) player.seek(Math.round(e.detail * 1000));
    } catch (err) { /* no player */ }
  });
})();

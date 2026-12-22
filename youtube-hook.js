// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// Runs inside YouTube's own page (not the extension's sandbox). YouTube's
// caption files can only be downloaded once, by its player, so this copies
// each one as the player receives it and hands the text to content.js.
(function () {
  'use strict';
  if (window.__subOverlayYT) return;
  window.__subOverlayYT = true;
  // The hidden frame youtube-menu.js reads subtitles from: nothing may play
  // there (no sound, no ad, nothing in your watch history).
  let reading = false;
  try { reading = !!window.frameElement && window.frameElement.hasAttribute('data-subtitle-overlay'); } catch (e) { /* another site's frame */ }
  if (reading) {
    HTMLMediaElement.prototype.play = () => new Promise(() => {});
    document.addEventListener('play', (e) => e.target.pause(), true);
    HTMLElement.prototype.focus = () => {}; // your keys stay in the page you see
    let asked = '', askedAt = 0;
    document.addEventListener('subtitle-overlay-yt-pick', (e) => {
      if (asked === e.detail && Date.now() - askedAt < 1500) return;
      asked = e.detail;
      askedAt = Date.now();
      try {
        const { lang, asr } = JSON.parse(e.detail);
        const p = document.getElementById('movie_player');
        p.loadModule('captions');
        p.setOption('captions', 'track', asr ? { languageCode: lang, kind: 'asr' } : { languageCode: lang });
      } catch (err) { /* the player isn't ready: asked again */ }
    });
  }
  // The language spoken. A dubbed video lists captions for every dub, the
  // original's first; otherwise the automatic captions tell, or the default ones.
  const spokenIn = (r, list) => {
    const c = r.captions.playerCaptionsTracklistRenderer;
    const a = (c.audioTracks || [])[0] || {};
    const at = a.audioTrackId ? (a.captionTrackIndices || [])[0] : a.defaultCaptionTrackIndex;
    const track = (!a.audioTrackId && list.find((t) => t.kind === 'asr')) || list[at] || list[0];
    return (track && track.languageCode) || '';
  };
  const isCaptions = (url) => /\/api\/timedtext\b/.test(String(url || ''));
  // The last few files are kept for content.js, which may start after the
  // player already loaded captions (it asks with 'subtitle-overlay-yt-ask').
  const recent = [];
  const fire = (detail) => document.dispatchEvent(new CustomEvent('subtitle-overlay-yt', { detail }));
  const emit = (url, text) => {
    if (!text) return;
    const full = new URL(url, location.href);
    // The video's caption languages (written by people, or made by YouTube's
    // speech recognition: 'asr'), so content.js can pick a better one.
    let tracks = null;
    try {
      const p = document.getElementById('movie_player');
      const r = p && p.getPlayerResponse && p.getPlayerResponse();
      const list = r && r.captions && r.captions.playerCaptionsTracklistRenderer && r.captions.playerCaptionsTracklistRenderer.captionTracks;
      if (Array.isArray(list) && r.videoDetails && r.videoDetails.videoId === full.searchParams.get('v')) {
        tracks = list.map((t) => ({ lang: t.languageCode || '', asr: t.kind === 'asr' })).filter((t) => t.lang);
      }
    } catch (e) { /* no list */ }
    const detail = JSON.stringify({ url: String(full), text, tracks });
    recent.push(detail);
    if (recent.length > 3) recent.shift();
    fire(detail);
  };
  document.addEventListener('subtitle-overlay-yt-ask', () => recent.forEach(fire));
  // Which captions the video has, known before the CC button is pressed (the
  // button's own label says "unavailable" even when there are some). Answered at once.
  document.addEventListener('subtitle-overlay-yt-tracks-ask', () => {
    let detail = null;
    try {
      const player = document.getElementById('movie_player');
      const r = player.getPlayerResponse();
      if (reading && r.playabilityStatus.status !== 'OK') detail = { status: r.playabilityStatus.status }; // no details then
      const list = (r.captions && r.captions.playerCaptionsTracklistRenderer && r.captions.playerCaptionsTracklistRenderer.captionTracks) || [];
      detail = { v: r.videoDetails.videoId, live: !!r.videoDetails.isLive, tracks: list.map((t) => ({ lang: t.languageCode || '', asr: t.kind === 'asr' })) };
      if (reading) {
        Object.assign(detail, { status: r.playabilityStatus.status, spoken: list.length ? spokenIn(r, list) : '', title: r.videoDetails.title,
          dur: +r.videoDetails.lengthSeconds || 0, ad: player.classList.contains('ad-showing') });
      }
    } catch (e) { /* the player isn't ready */ }
    document.dispatchEvent(new CustomEvent('subtitle-overlay-yt-tracks', { detail: JSON.stringify(detail) }));
  });

  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    const promise = origFetch.apply(this, arguments);
    const url = typeof input === 'string' ? input : input && input.url;
    if (isCaptions(url)) promise.then((r) => r.clone().text()).then((t) => emit(url, t), () => {});
    return promise;
  };

  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    if (isCaptions(url)) {
      this.addEventListener('load', () => {
        try {
          let t = this.response;
          if (this.responseType === '' || this.responseType === 'text') t = this.responseText;
          else if (this.responseType === 'json') t = JSON.stringify(t);
          else if (t instanceof ArrayBuffer) t = new TextDecoder().decode(t);
          if (typeof t === 'string') emit(url, t);
        } catch (e) { /* not readable */ }
      });
    }
    return open.apply(this, arguments);
  };
})();

// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// On the page of a video sent as a link (subs.cleedek.com/v/<id>): tells it the
// extension is here, and "Open on YouTube" opens the video with those subtitles over it.
(function () {
  'use strict';
  document.documentElement.dataset.subtitleOverlay = '1';
  document.addEventListener('click', (e) => {
    const a = e.target instanceof Element && e.target.closest('[data-open-youtube]');
    if (!a || !e.isTrusted) return;
    e.preventDefault();
    chrome.runtime.sendMessage({ type: 'link-open' }).catch(() => { location.href = a.href; }); // the extension was just updated: the plain link
  }, true);
})();

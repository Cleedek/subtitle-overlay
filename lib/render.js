// SPDX-License-Identifier: GPL-3.0-only
// SPDX-FileCopyrightText: 2026 Cleedek

// Turns settings into CSS and cue text into DOM. Shared by the content
// script (real overlay) and the popup (live preview).
(function (root) {
  'use strict';

  const FONTS = {
    sans: 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
    serif: 'Georgia, "Times New Roman", Times, serif',
    mono: 'ui-monospace, Menlo, Consolas, "Courier New", monospace',
  };

  // Settings store a Google font as "g:Family Name". It is installed under a
  // prefixed name so it never clashes with a font the website itself uses.
  const isGoogle = (font) => typeof font === 'string' && font.startsWith('g:');
  const googleName = (font) => font.slice(2);

  function fontStack(font) {
    if (isGoogle(font)) return '"SO ' + googleName(font).replace(/"/g, '') + '", ' + FONTS.sans;
    return FONTS[font] || FONTS.sans;
  }

  // Asks the background worker for the font files and adds them to this
  // document. Resolves true once the font is usable.
  const installed = new WeakMap(); // document -> Map(family -> Promise)
  function ensureFont(doc, font) {
    if (!isGoogle(font)) return Promise.resolve(true);
    const family = googleName(font);
    if (!installed.has(doc)) installed.set(doc, new Map());
    const map = installed.get(doc);
    if (!map.has(family)) {
      map.set(family, chrome.runtime.sendMessage({ type: 'load-font', family }).then((res) => {
        if (!res || !res.ok) throw new Error(res ? res.error : 'Font failed to load.');
        return Promise.all(res.faces.map((f) => {
          const face = new FontFace('SO ' + family, root.SubLib.base64ToBytes(f.b64).buffer, {
            weight: f.weight, style: f.style, unicodeRange: f.unicodeRange || 'U+0-10FFFF',
          });
          return face.load().then(() => doc.fonts.add(face));
        })).then(() => true);
      }).catch((e) => { map.delete(family); throw e; }));
    }
    return map.get(family);
  }

  // Styles for the subtitle block. Everything visual is driven by CSS variables
  // set in applyStyle, so a settings change never rebuilds the DOM.
  const CSS = `
    .subs {
      position: absolute; left: 50%; bottom: var(--bottom);
      /* --lift: extra room while a player's own controls are showing (YouTube) */
      transform: translate(-50%, calc(-1 * var(--lift, 0px))); width: var(--maxw);
      transition: transform .25s cubic-bezier(.25, 1, .5, 1);
      display: flex; flex-direction: column; align-items: center; gap: 0.15em;
      text-align: center; pointer-events: none;
      font-family: var(--font); font-size: var(--size); font-weight: var(--weight);
      line-height: 1.3; color: var(--color);
      white-space: pre-line; overflow-wrap: break-word;
      -webkit-font-smoothing: antialiased; font-style: normal; letter-spacing: normal;
    }
    /* --drop: room for the overlay's own button at the top while it shows */
    .subs[data-place=top] { bottom: auto; top: var(--bottom); transform: translate(-50%, var(--drop, 0px)); }
    .subs[data-place=middle] { bottom: auto; top: 50%; transform: translate(-50%, -50%); }
    .subs.hidden { display: none; }
    .line {
      padding: var(--pad-y) var(--pad-x); border-radius: 0.12em;
      -webkit-box-decoration-break: clone; box-decoration-break: clone;
    }
    /* The background box is a copy of the text underneath, painted solid, and
       the whole copy is made see-through at once. Where the boxes of two
       wrapped lines overlap they merge instead of doubling the darkness. */
    .block { display: grid; }
    .block > div { grid-area: 1 / 1; }
    .back { opacity: var(--box-alpha); }
    /* Drop shadow, then the outline, then the text: each a copy of the text.
       The shadow copy is painted in the shadow colour, grown by the spread,
       then blurred, moved and faded as one layer, the way Figma does it.
       Not called .drop: the content script's file drop box has that name. */
    .shade { display: none; filter: var(--shade-filter); transform: translate(var(--shade-x), var(--shade-y)); opacity: var(--shade-alpha); }
    .subs[data-shade=on] .shade { display: block; }
    .shade .line { color: var(--shade-color); text-shadow: var(--spread); }
    /* The outline copy has see-through letters, so only its shadows show. */
    .edge .line { color: transparent; }
    .edge .line * { text-decoration-color: transparent; }
    .edge { opacity: var(--edge-alpha); }
    .edge .line { text-shadow: var(--edge); }
    .front { position: relative; } /* a see-through layer paints above plain text, so lift the text */
    /* Blur needs its own layer: under .back's opacity it would only see .back itself. */
    .blur { display: none; }
    .subs[data-blur=on] .blur { display: block; }
    .blur .line { color: transparent; text-shadow: none; -webkit-backdrop-filter: blur(var(--blur)); backdrop-filter: blur(var(--blur)); }
    .blur .line * { text-decoration-color: transparent; }
    .back .line { background: var(--box-solid); color: transparent; text-shadow: none; }
    .back .line * { text-decoration-color: transparent; }
    .line i { font-style: italic; }
    .line b { font-weight: 800; }
    .line u { text-decoration: underline; }
  `;

  function hexToRgba(hex, opacityPercent) {
    const h = String(hex || '#000000').replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16) || 0;
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + (opacityPercent / 100) + ')';
  }

  // Outline = a ring of hard text shadows (works for any font, unlike text-stroke).
  // It is drawn solid on its own layer and that layer is made see-through at once,
  // so the overlapping shadows never add up to darker spots.
  function outlineShadow(s, k) {
    if (!s.outline || !(s.outlineWidth > 0)) return 'none';
    const w = Math.max(0.5, s.outlineWidth * k);
    const steps = 16;
    const parts = [];
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      parts.push((Math.cos(a) * w).toFixed(2) + 'px ' + (Math.sin(a) * w).toFixed(2) + 'px 0 ' + s.outlineColor);
    }
    return parts.join(', ');
  }

  // Spread = the letters grown by a filled circle: rings of hard text shadows
  // about 2 px apart. Counted at 1080 px, so the shape is the same at any size.
  function spreadShadow(s, k) {
    const r = s.shadowSpread;
    if (!s.shadow || !(r > 0)) return 'none';
    const parts = [];
    const rings = Math.ceil(r / 2.5);
    for (let j = 1; j <= rings; j++) {
      const rr = (r * j) / rings;
      const steps = Math.max(8, Math.ceil((2 * Math.PI * rr) / 2));
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        parts.push((Math.cos(a) * rr * k).toFixed(2) + 'px ' + (Math.sin(a) * rr * k).toFixed(2) + 'px 0 ' + s.shadowColor);
      }
    }
    return parts.join(', ');
  }

  // el: the .subs element. playerHeight/playerWidth: size of the picture in px.
  function applyStyle(el, s, playerHeight, playerWidth) {
    const k = s.scale && playerHeight > 0 ? playerHeight / 1080 : 1;
    const st = el.style;
    st.setProperty('--bottom', (s.bottom * k).toFixed(1) + 'px');
    st.setProperty('--size', Math.max(10, s.size * k).toFixed(1) + 'px');
    st.setProperty('--font', fontStack(s.font));
    st.setProperty('--weight', String(s.weight));
    st.setProperty('--color', s.color);
    st.setProperty('--spread', spreadShadow(s, k));
    st.setProperty('--shade-color', s.shadowColor);
    // A shadow blur of 2 px, as CSS text-shadow counts it, is a Gaussian blur of 1 px.
    st.setProperty('--shade-filter', s.shadowBlur > 0 ? 'blur(' + (s.shadowBlur * k / 2).toFixed(2) + 'px)' : 'none');
    st.setProperty('--shade-x', (s.shadowX * k).toFixed(2) + 'px');
    st.setProperty('--shade-y', (s.shadowY * k).toFixed(2) + 'px');
    st.setProperty('--shade-alpha', String(s.shadowOpacity / 100));
    st.setProperty('--edge', outlineShadow(s, k));
    st.setProperty('--edge-alpha', String((s.outlineOpacity == null ? 100 : s.outlineOpacity) / 100));
    st.setProperty('--box-solid', s.box ? hexToRgba(s.boxColor, 100) : 'transparent');
    st.setProperty('--box-alpha', s.box ? String(s.boxOpacity / 100) : '0');
    st.setProperty('--pad-y', s.box ? (s.boxPaddingY * k).toFixed(1) + 'px' : '0px');
    st.setProperty('--pad-x', s.box ? (s.boxPaddingX * k).toFixed(1) + 'px' : '0px');
    st.setProperty('--blur', s.box && s.boxBlur > 0 ? (s.boxBlur * k).toFixed(1) + 'px' : '0px');
    // Only the second subtitles have one: the whole layer faded at once, so outline and box fade with the text.
    st.opacity = s.layerOpacity != null && s.layerOpacity < 100 ? String(s.layerOpacity / 100) : '';
    el.dataset.place = s.place;
    el.dataset.blur = s.box && s.boxBlur > 0 ? 'on' : '';
    el.dataset.shade = s.shadow ? 'on' : '';
    st.setProperty('--maxw', playerWidth > 0 ? (playerWidth * s.maxWidth / 100).toFixed(0) + 'px' : s.maxWidth + '%');
  }

  // Builds one block per active cue. Built with DOM nodes, never innerHTML,
  // so nothing inside a subtitle file can run as code.
  function renderCues(el, cues) {
    const doc = el.ownerDocument;
    el.replaceChildren();
    for (const cue of cues) {
      const line = doc.createElement('span');
      line.className = 'line';
      line.dir = 'auto'; // each cue finds its own direction: Arabic reads right to left
      for (const run of root.SubLib.toRuns(cue.text)) {
        let node = doc.createTextNode(run.text);
        for (const tag of ['u', 'b', 'i']) {
          if (!run[tag]) continue;
          const wrap = doc.createElement(tag);
          wrap.appendChild(node);
          node = wrap;
        }
        line.appendChild(node);
      }
      // The same text in several layers of one grid cell, so all wrap identically: box, shadow, outline, text.
      const back = doc.createElement('div');
      back.className = 'back';
      back.setAttribute('aria-hidden', 'true');
      back.appendChild(line.cloneNode(true));
      const blur = doc.createElement('div');
      blur.className = 'blur';
      blur.setAttribute('aria-hidden', 'true');
      blur.appendChild(line.cloneNode(true));
      const shade = doc.createElement('div');
      shade.className = 'shade';
      shade.setAttribute('aria-hidden', 'true');
      shade.appendChild(line.cloneNode(true));
      const edge = doc.createElement('div');
      edge.className = 'edge';
      edge.setAttribute('aria-hidden', 'true');
      edge.appendChild(line.cloneNode(true));
      const front = doc.createElement('div');
      front.className = 'front';
      front.appendChild(line);
      const block = doc.createElement('div');
      block.className = 'block';
      block.append(blur, back, shade, edge, front);
      el.appendChild(block);
    }
  }

  root.SubRender = { CSS, applyStyle, renderCues, hexToRgba, fontStack, ensureFont, isGoogle, googleName };
})(globalThis);

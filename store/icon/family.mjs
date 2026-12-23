// The quiet gradient (picked by Filip on 23 Dec 2026) on the icons of all four extensions.
// Shapes stay as they were; only the background changes. Writes to store/icon/out/<name>/; copy from there into each icons/ folder.
import { createRequire } from "node:module"; import { fileURLToPath } from "node:url"; import path from "node:path"; import fs from "node:fs";
const here = path.dirname(fileURLToPath(import.meta.url)), home = path.join(here, "../../..");
const pp = (await import(createRequire(path.join(here, "../../promo-video/x.js")).resolve("puppeteer-core"))).default;
const BG = '<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8f52f7"/><stop offset="1" stop-color="#6a28dc"/></linearGradient></defs>\n  <rect width="128" height="128" rx="27" fill="url(#g)"/>';
const so = (rects, note) => `<!-- ${note} -->\n<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">\n  ${BG}\n  <path fill="#fff" d="${rects}"/>\n</svg>\n`;
const old = (f) => fs.readFileSync(path.join(home, f), "utf8");
const recolor = (s) => { const n = s.replace(/<rect width="128" height="128" rx="27" fill="#7c3aed"\/>/, BG); if (n === s && !s.includes('url(#g)')) throw new Error("background not found"); return n; };
const br = await pp.launch({ executablePath: "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true, args: ["--mute-audio", "--force-color-profile=srgb"] });
await Promise.all(["subtitle-overlay", "snap-translate", "edge-trim", "meet-stage"].map(async (name) => {
  const out = path.join(here, "out", name); fs.mkdirSync(out, { recursive: true });
  let big, small, bySize = {};
  if (name === "subtitle-overlay") {
    big = so("M26 67h76v15H26zM38 92h52v16H38z", "Source of icon128.png. icon48 and icon32 are the same with the bars on whole pixels.");
    small = so("M24 64h80v16H24zM40 96h48v16H40z", "Source of icon16.png: both bars exactly 2 px high.");
    bySize = { 48: so("M24 66.667h80v16H24zM37.333 93.333h53.334v16H37.333z", ""), 32: so("M24 68h80v12H24zM40 92h48v16H40z", "") };
  } else { big = recolor(old(`${name}/icons/icon.svg`)); small = recolor(old(`${name}/icons/icon-small.svg`)); }
  fs.writeFileSync(path.join(out, "icon.svg"), big); fs.writeFileSync(path.join(out, "icon-small.svg"), small);
  const p = await br.newPage();
  for (const s of [16, 32, 48, 128]) {
    const svg = (s === 16 ? small : bySize[s] || big).replace('width="128" height="128" viewBox', `width="${s}" height="${s}" viewBox`);
    await p.setViewport({ width: s, height: s });
    await p.setContent(`<body style="margin:0;background:transparent"><style>svg{display:block}</style>${svg}`);
    await p.screenshot({ path: path.join(out, `icon${s}.png`), omitBackground: true });
  }
}));
await br.close();

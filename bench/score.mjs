// Scores a run of bench/run.mjs against human subtitles in the target language.
// Usage: node bench/score.mjs <result.json> <reference.srt> [windowSeconds]
// The reference has its own line breaks and is shorter (subtitlers condense),
// so text is compared in time windows, with chrF (character 1-6 grams, beta 2).
// Song lines (♪) are left out: the reference usually doesn't translate lyrics.
import fs from 'node:fs';

const [resFile, refFile, winArg = '30'] = process.argv.slice(2);
const WIN = +winArg;
const res = JSON.parse(fs.readFileSync(resFile, 'utf8'));

function parseSrt(text) {
  return text.replace(/\r/g, '').trim().split(/\n\n+/).map((b) => {
    const rows = b.split('\n');
    const t = rows.findIndex((r) => r.includes('-->'));
    if (t < 0) return null;
    const [a, z] = rows[t].split('-->').map((s) => { const [h, m, rest] = s.trim().split(':'); return +h * 3600 + +m * 60 + parseFloat(rest.replace(',', '.')); });
    return { start: a, end: z, text: rows.slice(t + 1).join(' ') };
  }).filter(Boolean);
}
const clean = (s) => String(s || '').replace(/\{\\[^}]*\}/g, '').replace(/<br>/g, ' ').replace(/<[^>]*>/g, '').replace(/^\s*-\s*/gm, '').replace(/\s+/g, ' ').trim().toLowerCase();
const song = (s) => /♪/.test(s);
const mid = (c) => (c.start + c.end) / 2;

const from = res.lines[0].start, to = res.lines.at(-1).end;
const ref = parseSrt(fs.readFileSync(refFile, 'utf8')).filter((c) => mid(c) >= from && mid(c) <= to && !song(c.text));
const systems = ['google', 'improve', 'fix', 'fast'].filter((k) => res.lines.some((l) => l[k] != null && l[k] !== l.google));

function grams(s, n) {
  const m = new Map();
  const t = s.replace(/\s+/g, ' ');
  for (let i = 0; i + n <= t.length; i++) { const g = t.slice(i, i + n); if (g.trim().length === n || n === 1) m.set(g, (m.get(g) || 0) + 1); }
  return m;
}
// Corpus chrF: matches and totals summed over all windows, then one score.
function chrf(pairs) {
  let sumF = 0;
  for (let n = 1; n <= 6; n++) {
    let match = 0, hypT = 0, refT = 0;
    for (const [h, r] of pairs) {
      const hg = grams(h, n), rg = grams(r, n);
      for (const [g, c] of hg) { hypT += c; match += Math.min(c, rg.get(g) || 0); }
      for (const c of rg.values()) refT += c;
    }
    const p = hypT ? match / hypT : 0, rc = refT ? match / refT : 0, b2 = 4;
    sumF += p + rc ? ((1 + b2) * p * rc) / (b2 * p + rc) : 0;
  }
  return (100 * sumF) / 6;
}

const windows = [];
for (let w = from; w < to; w += WIN) {
  const r = ref.filter((c) => mid(c) >= w && mid(c) < w + WIN).map((c) => clean(c.text)).join(' ');
  const lines = res.lines.filter((l) => mid(l) >= w && mid(l) < w + WIN && !song(l.src));
  if (!r || !lines.length) continue;
  windows.push({ ref: r, sys: Object.fromEntries(systems.map((s) => [s, lines.map((l) => clean(l[s])).join(' ')])) });
}

const out = { file: resFile, windows: windows.length, lines: res.lines.length, scores: {}, wins: {} };
for (const s of systems) out.scores[s] = +chrf(windows.map((w) => [w.sys[s], w.ref])).toFixed(1);
// Window by window: which of the two AI modes is closer to the human subtitles.
let imp = 0, fix = 0, tie = 0;
for (const w of systems.includes("improve") && systems.includes("fix") ? windows : []) {
  const a = chrf([[w.sys.improve, w.ref]]), b = chrf([[w.sys.fix, w.ref]]);
  if (Math.abs(a - b) < 0.5) tie++; else if (a > b) imp++; else fix++;
}
out.wins = { improve: imp, fix, tie };
const t = res.timing;
const min = (x) => (x ? +(x.ms / 60000).toFixed(1) : null);
out.minutes = { improve: min(t.improve), fix: min(t.fix), fast: min(t.fast), notes: min(t.sheet), google: +(t.googleMs / 60000).toFixed(2) };
out.writtenTokens = { improve: t.improve && t.improve.writeTokens, fix: t.fix && t.fix.writeTokens, fast: t.fast && t.fast.writeTokens };
out.notes = res.notes;
console.log(JSON.stringify(out, null, 1));

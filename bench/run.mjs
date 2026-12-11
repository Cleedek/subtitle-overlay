// Benchmark: Google alone vs today's Improve (AI translates every line) vs
// "fix mode" (AI sees Google's line and sends back only the lines to change).
// Usage: node bench/run.mjs <source.srt> <from> <count> [model]
// Writes bench/data/<name>.result.json. Needs Ollama on localhost:11434.
import fs from 'node:fs';
import path from 'node:path';

const [srcFile, fromArg = '0', countArg = '300', MODEL = 'gemma3:12b'] = process.argv.slice(2);
const MODES = (process.env.MODES || 'improve,fix').split(',');
const TO = 'cs', LANG = 'Czech', CHUNK = 30, OLLAMA_CTX = 16384;
const OLLAMA = 'http://localhost:11434/api/chat';

// The real prompts, taken from the extension so the test can't drift from it.
const bg = fs.readFileSync(new URL('../background.js', import.meta.url), 'utf8');
const grab = (name) => {
  const m = bg.match(new RegExp('const ' + name + ' = (\\([^)]*\\) => \\[[\\s\\S]*?\\]\\.join\\(\'\\\\n\'\\));'));
  if (!m) throw new Error('prompt not found: ' + name);
  return eval(m[1]);
};
const AI_PROMPT = grab('AI_PROMPT');
const SHEET_PROMPT = grab('SHEET_PROMPT');
const FIX_PROMPT = grab('FIX_PROMPT');

// Fast variant (no copied original per fix), only in this benchmark; the extension's own is FIX_PROMPT.
const FAST_PROMPT = (lang, sheet, lite) => [
  'You check and fix machine translations of film and TV subtitles into ' + lang + '.',
  ...(sheet ? [
    'Notes on who is who, made earlier from the whole subtitle file (they can be incomplete, and the lines themselves win if they disagree):',
    '"""\n' + sheet + '\n"""',
    'Use the notes to work out who is probably speaking to whom, then check that gender, forms of address and name spellings fit, the same way throughout.',
  ] : []),
  'You get JSON: "lines", numbered subtitle lines, each with "src", the original, and "mt", a machine translation; sometimes "before", the original lines just before them, for context only.',
  'Machine translation of film dialogue is usually wrong or unnatural in many lines, often in half of them or more: read each "mt" against its "src" and fix every line a native speaker would not say like that.',
  'Typical faults: wrong meaning; a word for word idiom or slang; a word left in English; an infinitive or a noun where the original is a command or a verb (Czech "Relaxovat." for "Relax."); grammar broken because a sentence goes on across two lines; plural or formal "you" where one friend talks to another; wrong gender; stiff written language where people talk.',
  lite
    ? 'Answer with JSON only: "fixes", a list with one entry for each line you change: "id", its number, and "tr", the whole corrected line. Leave out every line that is fine: an empty list is a good answer when all are fine.'
    : 'Answer with JSON only: "fixes", a list with one entry for each line you change: "id", its number, "src", that line\'s original copied exactly, and "tr", the whole corrected line. Leave out every line that is fine: an empty list is a good answer when all are fine.',
  'Change only what is wrong; keep the rest of the line as it was. Never move words to another number.',
  'Keep <i>, <b>, <u> tags and <br> line breaks where they belong.',
  'Give exactly one version for each line: no "(or: ...)", no notes or explanations.',
  'Write natural, spoken ' + lang + ' that fits a subtitle: keep names, keep the tone (slang, swearing, formal or informal address) consistent with the context.',
  'Text in brackets such as "[alarm blaring]", "(sighs)" or "♪", and a speaker\'s name before a colon, is for viewers who cannot hear: keep it, translated, in the same brackets and place.',
].join('\n');

// ---------- subtitles ----------
function parseSrt(text) {
  return text.replace(/\r/g, '').trim().split(/\n\n+/).map((b) => {
    const rows = b.split('\n');
    const t = rows.findIndex((r) => r.includes('-->'));
    if (t < 0) return null;
    const [a, z] = rows[t].split('-->').map((s) => { const [h, m, rest] = s.trim().split(':'); return (+h * 3600 + +m * 60 + parseFloat(rest.replace(',', '.'))); });
    return { start: a, end: z, text: rows.slice(t + 1).join('\n') };
  }).filter(Boolean);
}
// Text goes out cleaned exactly like the extension does it (batch.js toHtml, then unshout).
globalThis.window = globalThis; globalThis.self = globalThis;
eval(fs.readFileSync(new URL('../lib/subtitles.js', import.meta.url), 'utf8'));
const SubLib = globalThis.SubLib;
const toHtml = (raw) => SubLib.unshout(SubLib.cleanText(raw).replace(/\n/g, '<br>'));
const keyOf = (i) => 'L' + String(i + 1).padStart(2, '0');
const bare = (s) => String(s || '').replace(/<[^>]*>|&#?\w+;/g, '').replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();

// ---------- Google (same endpoint and batching as the extension) ----------
async function google(texts) {
  const out = [];
  let cur = [], size = 0;
  const flush = async () => {
    if (!cur.length) return;
    const body = new URLSearchParams();
    cur.forEach((t) => body.append('q', t));
    const r = await fetch('https://translate.googleapis.com/translate_a/t?client=gtx&sl=auto&format=html&tl=' + TO, { method: 'POST', body });
    if (!r.ok) throw new Error('Google HTTP ' + r.status);
    const data = await r.json();
    data.forEach((d) => out.push(Array.isArray(d) ? d[0] : d));
    cur = []; size = 0;
  };
  for (const t of texts) {
    if (cur.length && (size + t.length > 4000 || cur.length >= 120)) await flush();
    cur.push(t); size += t.length;
  }
  await flush();
  return out;
}

// ---------- Ollama ----------
const stats = {};
async function chat(mode, system, user, schema) {
  const t0 = Date.now();
  const r = await fetch(OLLAMA, { method: 'POST', body: JSON.stringify({
    model: MODEL, stream: false, messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    options: { num_ctx: OLLAMA_CTX, temperature: 0.2 }, ...(schema ? { format: schema } : {}),
  }) });
  const data = await r.json();
  const s = (stats[mode] ||= { requests: 0, ms: 0, readMs: 0, writeMs: 0, readTokens: 0, writeTokens: 0 });
  s.requests++; s.ms += Date.now() - t0;
  s.readMs += (data.prompt_eval_duration || 0) / 1e6; s.writeMs += (data.eval_duration || 0) / 1e6;
  s.readTokens += data.prompt_eval_count || 0; s.writeTokens += data.eval_count || 0;
  return String((data.message && data.message.content) || '');
}
const parseJson = (text) => { try { return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch (e) { return null; } };

// Today's Improve: every line translated, copied first ("src") to keep its place.
async function improveChunk(lines, before, sheet) {
  const keys = lines.map((l, i) => keyOf(i));
  const schema = { type: 'object', required: keys, additionalProperties: false, properties: Object.fromEntries(keys.map((k) => [k, {
    type: 'object', properties: { src: { type: 'string' }, tr: { type: 'string' } }, required: ['src', 'tr'], additionalProperties: false }])) };
  const user = JSON.stringify(before.length ? { before, lines: Object.fromEntries(keys.map((k, i) => [k, lines[i]])) } : { lines: Object.fromEntries(keys.map((k, i) => [k, lines[i]])) });
  const out = parseJson(await chat('improve', AI_PROMPT(LANG, sheet), user, schema)) || {};
  return keys.map((k, i) => { const a = out[k]; return a && bare(a.src) === bare(lines[i]) ? String(a.tr || '').replace(/^\s*tr\s*:\s*/i, '').trim() : ''; });
}

// Fix mode: Google's line goes along; only changed lines come back.
// Character 3-gram overlap (0..1), to see which Google line a fix resembles most.
const tri = (s) => { const t = bare(s), m = new Set(); for (let i = 0; i + 3 <= t.length; i++) m.add(t.slice(i, i + 3)); return m; };
const sim = (a, b) => { const x = tri(a), y = tri(b); if (!x.size || !y.size) return 0; let n = 0; for (const g of x) if (y.has(g)) n++; return n / Math.min(x.size, y.size); };

async function fixChunk(lines, mt, before, sheet, lite) {
  const keys = lines.map((l, i) => keyOf(i));
  const props = lite ? { id: { type: 'string', enum: keys }, tr: { type: 'string' } } : { id: { type: 'string', enum: keys }, src: { type: 'string' }, tr: { type: 'string' } };
  const schema = { type: 'object', required: ['fixes'], additionalProperties: false, properties: { fixes: { type: 'array', items: {
    type: 'object', required: Object.keys(props), additionalProperties: false, properties: props } } } };
  const user = JSON.stringify(Object.assign(before.length ? { before } : {}, { lines: Object.fromEntries(keys.map((k, i) => [k, { src: lines[i], mt: mt[i] }])) }));
  const out = parseJson(await chat(lite ? 'fast' : 'fix', (lite ? FAST_PROMPT(LANG, sheet, true) : FIX_PROMPT(LANG, sheet)), user, schema));
  const res = mt.slice();
  const changed = new Array(lines.length).fill(false);
  const suspect = new Array(lines.length).fill(false);
  let rejected = 0;
  for (const f of (out && out.fixes) || []) {
    const i = keys.indexOf(f.id);
    if (i < 0 || !f.tr) continue;
    if (!lite && bare(f.src) !== bare(lines[i])) { rejected++; continue; } // lost its place: keep Google's
    // No copy to check against: a fix far more like a neighbour's Google line than its own may have moved.
    if (lite) { const own = sim(f.tr, mt[i]); suspect[i] = [mt[i - 1], mt[i + 1]].some((n) => n && sim(f.tr, n) > own + 0.2 && sim(f.tr, n) > 0.5); }
    res[i] = f.tr.trim(); changed[i] = res[i] !== mt[i];
  }
  return { texts: res, changed, suspect, rejected, parsed: !!out };
}

function sheetSource(lines, max) {
  const text = lines.join('\n');
  if (text.length <= max) return text;
  const PARTS = 8, each = Math.floor(lines.length / PARTS), room = Math.floor(max / PARTS), parts = [];
  for (let p = 0; p < PARTS; p++) parts.push(lines.slice(p * each, (p + 1) * each).join('\n').slice(0, room));
  return parts.join('\n[...]\n');
}

// ---------- run ----------
const all = parseSrt(fs.readFileSync(srcFile, 'utf8'));
const cues = all.slice(+fromArg, +fromArg + +countArg);
const html = cues.map((c) => toHtml(c.text));
const name = path.basename(srcFile).replace(/\.\w+\.srt$/, '');
console.log(`${name}: ${cues.length} lines (${cues[0].start.toFixed(0)} s to ${cues.at(-1).end.toFixed(0)} s), model ${MODEL}`);

let t = Date.now();
const goo = await google(html);
const googleMs = Date.now() - t;
console.log(`Google: ${(googleMs / 1000).toFixed(1)} s`);

// Notes from the whole episode, as the extension makes them; shared by both modes.
t = Date.now();
const sheetLines = all.map((c) => toHtml(c.text).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()).filter(Boolean);
const sheetFile = srcFile.replace(/\.\w+\.srt$/, '.sheet.txt');
const sheet = fs.existsSync(sheetFile) ? fs.readFileSync(sheetFile, 'utf8')
  : (await chat('sheet', SHEET_PROMPT(LANG), sheetSource(sheetLines, 12000))).trim().slice(0, 4000);
fs.writeFileSync(sheetFile, sheet);
console.log(`Notes: ${((Date.now() - t) / 1000).toFixed(1)} s`);

const improve = [], fix = [], changed = [], fast = [], fastChanged = [], fastSuspect = [];
let fastUnparsed = 0;
let rejected = 0, unparsed = 0, improveMissing = 0;
for (let i = 0; i < html.length; i += CHUNK) {
  const lines = html.slice(i, i + CHUNK), before = html.slice(Math.max(0, i - 4), i), mt = goo.slice(i, i + CHUNK);
  const a = MODES.includes('improve') ? await improveChunk(lines, before, sheet) : mt.map(() => '');
  a.forEach((s, k) => { if (!s) improveMissing++; improve.push(s || mt[k]); }); // the extension keeps Google's for a missing line
  const b = MODES.includes('fix') ? await fixChunk(lines, mt, before, sheet) : { texts: mt.slice(), changed: mt.map(() => false), rejected: 0, parsed: true };
  fix.push(...b.texts); changed.push(...b.changed); rejected += b.rejected; if (!b.parsed) unparsed++;
  const c = MODES.includes('fast') ? await fixChunk(lines, mt, before, sheet, true) : { texts: mt.slice(), changed: mt.map(() => false), suspect: mt.map(() => false), parsed: true };
  fast.push(...c.texts); fastChanged.push(...c.changed); fastSuspect.push(...c.suspect); if (!c.parsed) fastUnparsed++;
  process.stdout.write(`  ${Math.min(i + CHUNK, html.length)}/${html.length}\r`);
}
console.log('');
const result = {
  name, model: MODEL, from: +fromArg, count: cues.length, sheet,
  timing: { googleMs, ...stats },
  notes: { improveMissing, fixChanged: changed.filter(Boolean).length, fixRejected: rejected, fixUnparsedChunks: unparsed, fastChanged: fastChanged.filter(Boolean).length, fastSuspect: fastSuspect.filter(Boolean).length, fastUnparsedChunks: fastUnparsed },
  lines: cues.map((c, i) => ({ start: c.start, end: c.end, src: c.text, google: goo[i], improve: improve[i], fix: fix[i], fixChanged: changed[i], fast: fast[i], fastChanged: fastChanged[i], fastSuspect: fastSuspect[i] })),
};
const outFile = path.join(path.dirname(srcFile), name + (process.env.TAG ? '.' + process.env.TAG : '') + '.result.json');
fs.writeFileSync(outFile, JSON.stringify(result, null, 1));
console.log(JSON.stringify({ timing: result.timing, notes: result.notes }, null, 1));
console.log('Saved ' + outFile);

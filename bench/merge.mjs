// Adds the systems of one run (e.g. MODES=fast) to an earlier run of the same lines.
// Usage: node bench/merge.mjs <into.result.json> <from.result.json> <system...>
import fs from 'node:fs';
const [into, from, ...keys] = process.argv.slice(2);
const a = JSON.parse(fs.readFileSync(into, 'utf8')), b = JSON.parse(fs.readFileSync(from, 'utf8'));
if (a.lines.length !== b.lines.length || a.lines.some((l, i) => l.src !== b.lines[i].src)) throw new Error('not the same lines');
for (const k of keys) {
  a.lines.forEach((l, i) => { for (const f of Object.keys(b.lines[i]).filter((f) => f.startsWith(k))) l[f] = b.lines[i][f]; });
  if (b.timing[k]) a.timing[k] = b.timing[k];
}
Object.assign(a.notes, Object.fromEntries(Object.entries(b.notes).filter(([n]) => keys.some((k) => n.startsWith(k)))));
fs.writeFileSync(into, JSON.stringify(a, null, 1));
console.log('merged', keys.join(', '), 'into', into);

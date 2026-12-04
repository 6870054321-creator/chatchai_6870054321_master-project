#!/usr/bin/env node
// Side-by-side table of several conformance result files (e.g. prototype before / after the fixes, Resolver CE).
//   node tests/conformance/compare.js results/conformance-poc-before-*.json results/conformance-poc-after-*.json … [--out file.md]
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const out = outIdx > -1 ? args.splice(outIdx, 2)[1] : null;
const runs = args.map((f) => ({ file: f, ...JSON.parse(readFileSync(f, 'utf8')) }));
if (!runs.length) { console.error('usage: compare.js <result.json>… [--out file.md]'); process.exit(1); }

const TH = { PASS: 'ผ่าน', FAIL: 'ไม่ผ่าน', SKIP: 'ข้าม' };
const head = (r) => `${r.meta.target}/${r.meta.label}`;
const ids = [...new Set(runs.flatMap((r) => r.results.map((x) => x.id)))];
const lines = [];
lines.push('# เปรียบเทียบผลชุดทดสอบความสอดคล้อง', '');
for (const r of runs) lines.push(`- **${head(r)}**: ${r.meta.base} เมื่อ ${r.meta.finishedAt} (${r.file})`);
lines.push('', `| รหัส | การทดสอบ | ข้อกำหนด | ระดับ | ${runs.map(head).join(' | ')} |`, `|---|---|---|---|${runs.map(() => '---').join('|')}|`);
for (const id of ids) {
  const any = runs.map((r) => r.results.find((x) => x.id === id)).find(Boolean);
  const cells = runs.map((r) => { const x = r.results.find((y) => y.id === id); return x ? TH[x.verdict] : '–'; });
  lines.push(`| ${id} | ${any.name} | ${(any.reqs || []).join(', ')} | ${any.level || ''} | ${cells.join(' | ')} |`);
}
for (const [label, f] of [['N-01–N-29', (x) => x.id.startsWith('N-')], ['T/S', (x) => !x.id.startsWith('N-')]]) {
  const row = runs.map((r) => {
    const xs = r.results.filter(f);
    if (!xs.length) return '–';
    const n = (v) => xs.filter((x) => x.verdict === v).length;
    return `ผ่าน ${n('PASS')} / ไม่ผ่าน ${n('FAIL')} / ข้าม ${n('SKIP')}`;
  });
  lines.push(`| **รวม ${label}** | | | | ${row.join(' | ')} |`);
}
const shallRow = runs.map((r) => {
  const xs = r.results.filter((x) => x.id.startsWith('N-') && x.level === 'SHALL' && x.verdict !== 'SKIP');
  return `${xs.filter((x) => x.verdict === 'PASS').length}/${xs.length}`;
});
lines.push(`| **SHALL ที่ผ่าน (N, ไม่นับข้าม)** | | | | ${shallRow.join(' | ')} |`);
lines.push('');
const text = lines.join('\n');
console.log(text);
if (out) writeFileSync(out, `${text}\n`);

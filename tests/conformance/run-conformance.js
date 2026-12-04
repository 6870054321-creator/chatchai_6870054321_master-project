#!/usr/bin/env node
// Conformance suite runner: proposed cases N-01–N-29 (n-cases.js), optionally together with the existing
// T-01–T-12 and S-01–S-05 (../cases.js), against any of the three systems under test.
//
//   node tests/conformance/run-conformance.js --target poc --label before
//   node tests/conformance/run-conformance.js --target ce  --label ce-v3 --with-ts
//   BASE_URL=https://<host>/<prefix> GTIN=<permitted GTIN-14> LOT=<lot> \
//     node tests/conformance/run-conformance.js --target gs1th --label baseline
//
// Options:  --target poc|ce|gs1th  (default poc)   --label NAME   --only N-05,N-12   --with-ts
// Env:      see targets.js (BASE_URL, GTIN, LOT, GCP_LENGTH, IDENTIFIERS, INGEST, INGEST_TOKEN, …)
// Output:   table on stdout + results/conformance-<target>-<label>-<time>.json and .md
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolveTarget } from './targets.js';
import { N_CASES } from './n-cases.js';
import { request, BROWSER_ACCEPT, LINKSET_ACCEPT, short } from './lib/http.js';
import { ingestAdapter } from './lib/ingest.js';
import { schemaEngine } from './lib/schema.js';
import { buildCases } from '../cases.js';
import { collectMeta } from '../lib/meta.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i > -1 ? args[i + 1] : def; };
const TARGET = opt('target', process.env.TARGET || 'poc');
const LABEL = opt('label', 'run');
const ONLY = opt('only') ? opt('only').split(',') : null;

const t = resolveTarget(TARGET);
const get = (path, headers = {}, method = 'GET') => request(`${t.BASE_URL}${path}`, { method, headers });
const ctx = {
  t, get, raw: request, ingest: ingestAdapter(t),
  origin: (path, o) => request(`${t.ORIGIN}${path}`, o),
};
ctx.refs = {
  t01: await get(`/01/${t.GTIN}`, { Accept: BROWSER_ACCEPT }),
  t05: await get(`/01/${t.GTIN}`, { Accept: LINKSET_ACCEPT }),
  t08: t.LOT ? await get(`/01/${t.GTIN}/10/${t.LOT}`, { Accept: BROWSER_ACCEPT }) : { status: 0, headers: {} },
  rdf: await request(`${t.ORIGIN}/.well-known/gs1resolver`),
};
if (ctx.refs.t01.error) {
  console.error(`เรียก ${t.BASE_URL} ไม่ได้: ${ctx.refs.t01.error}`);
  process.exit(2);
}

const rows = [];

// Existing T/S cases (same checks as tests/run-cases.js) when asked for
if (args.includes('--with-ts')) {
  const tsCases = buildCases({
    BASE: t.BASE_URL, ORIGIN: t.ORIGIN, GTIN: t.GTIN, LOT: t.LOT || 'LOT01', OUT: t.GTIN_OUTRANGE,
    BAD: t.GTIN.slice(0, 13) + ((Number(t.GTIN[13]) + 1) % 10),
  });
  const obs = {};
  for (const c of tsCases) {
    const o = await request(c.url, { method: c.method || 'GET', headers: c.headers || {} });
    obs[c.id] = { status: o.status, location: o.headers.location || null, contentType: o.headers['content-type'],
      vary: o.headers.vary, link: o.headers.link, body: o.body };
  }
  for (const c of tsCases) {
    if (ONLY && !ONLY.includes(c.id)) continue;
    const r = obs[c.id];
    rows.push({ id: c.id, name: c.name, reqs: [], level: '', expected: '(ดู tests/cases.js)',
      verdict: c.check(r, obs['T-01']) ? 'PASS' : 'FAIL',
      observed: `${r.status}${r.location ? ` → ${short(r.location, 60)}` : ''}` });
  }
}

for (const c of N_CASES) {
  if (ONLY && !ONLY.includes(c.id)) continue;
  let res;
  try { res = await c.run(ctx); } catch (e) { res = { verdict: 'FAIL', observed: `ERROR ${e.message}` }; }
  rows.push({ id: c.id, name: c.name, reqs: c.reqs, level: c.level, expected: c.expected, ...res });
}

// ── report ───────────────────────────────────────────────────────────────
const TH = { PASS: 'ผ่าน', FAIL: 'ไม่ผ่าน', SKIP: 'ข้าม' };
const meta = collectMeta({ suite: 'conformance N-01–N-29', target: TARGET, label: LABEL, base: t.BASE_URL,
  gtin: t.GTIN, lot: t.LOT, schemaValidator: schemaEngine(), rdfStatus: ctx.refs.rdf.status,
  serverHeader: ctx.refs.t01.headers.server || null, finishedAt: new Date().toISOString() });
const count = (v, f = () => true) => rows.filter((r) => r.verdict === v && f(r)).length;
const nRows = (r) => r.id.startsWith('N-');

const md = [];
md.push(`# ผลชุดทดสอบความสอดคล้อง: ${TARGET} (${LABEL})`, '');
md.push(`- ระบบ: ${t.BASE_URL}  GTIN ${t.GTIN}${t.LOT ? `  LOT ${t.LOT}` : ''}`);
md.push(`- เวลา: ${meta.finishedAt}  ตัวตรวจ schema: ${schemaEngine()}`);
md.push(`- N-01–N-29: ผ่าน ${count('PASS', nRows)} ไม่ผ่าน ${count('FAIL', nRows)} ข้าม ${count('SKIP', nRows)} จาก ${rows.filter(nRows).length} กรณี` +
  `  (SHALL ผ่าน ${count('PASS', (r) => nRows(r) && r.level === 'SHALL')}/${rows.filter((r) => nRows(r) && r.level === 'SHALL' && r.verdict !== 'SKIP').length}` +
  `, SHOULD ผ่าน ${count('PASS', (r) => nRows(r) && r.level === 'SHOULD')}/${rows.filter((r) => nRows(r) && r.level === 'SHOULD' && r.verdict !== 'SKIP').length} ไม่นับที่ข้าม)`);
if (rows.some((r) => !nRows(r))) md.push(`- T/S: ผ่าน ${count('PASS', (r) => !nRows(r))} จาก ${rows.filter((r) => !nRows(r)).length} กรณี`);
md.push('', '| รหัส | การทดสอบ | ข้อกำหนด | ระดับ | ผลที่คาดหวัง | ผลที่สังเกตได้ | ผล | หมายเหตุ |', '|---|---|---|---|---|---|---|---|');
const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
for (const r of rows) {
  md.push(`| ${r.id} | ${cell(r.name)} | ${r.reqs.join(', ')} | ${r.level} | ${cell(r.expected)} | ${cell(r.observed)} | ${TH[r.verdict]} | ${cell(r.note)} |`);
}
const text = md.join('\n');
console.log(`\n${text}\n`);

mkdirSync('results', { recursive: true });
const stamp = meta.finishedAt.replace(/[:.]/g, '-');
const base = `results/conformance-${TARGET}-${LABEL}-${stamp}`;
writeFileSync(`${base}.json`, JSON.stringify({ meta, results: rows }, null, 2));
writeFileSync(`${base}.md`, `${text}\n`);
console.log(`บันทึกผลไว้ที่ ${base}.json และ ${base}.md`);

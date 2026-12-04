// Drives the official GS1 resolver test suite page in headless Chromium and saves the results.
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
// playwright from the project if installed, otherwise from the global npm root
let chromium;
try { ({ chromium } = await import('playwright')); } catch {
  const req = createRequire(execSync('npm root -g').toString().trim() + '/');
  ({ chromium } = req('playwright'));
}
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const here = dirname(fileURLToPath(import.meta.url));
const { dl, target, label, cache, out } = args;

// Offline copies of what the suite fetches from the web
const offline = {
  'https://ref.gs1.org/standards/resolver/description-file-schema': join(here, '../conformance/schemas/description-file-schema.json'),
  'https://gs1.github.io/linkset/gs1-linkset-schema.json': join(cache, 'linkset/gs1-linkset-schema.json'),
  'https://ref.gs1.org/voc/data/linktypes': join(cache, 'linktypes.json'),
};

const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/_proxy$/i.test(k)));
const browser = await chromium.launch({ env, args: ['--no-proxy-server', '--proxy-bypass-list=*', '--host-resolver-rules=MAP resolver.test 127.0.0.1, MAP ce.test 127.0.0.1'] });
const ctx = await browser.newContext({ ignoreHTTPSErrors: true });
const page = await ctx.newPage();
const external = [];
await page.route('**/*', (route) => {
  const u = route.request().url();
  const base = u.split('#')[0];
  if (offline[base]) return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: readFileSync(offline[base]) });
  const h = new URL(u).hostname;
  if (['127.0.0.1', 'localhost'].includes(h)) return route.continue();
  // The sandbox forces Chromium's HTTPS through a proxy that can't reach *.test, so the browser-side
  // requests to the resolver are made from Node (same method, headers and body; redirects not followed).
  if (['resolver.test', 'ce.test'].includes(h)) return passThrough(route);
  external.push(u);
  return route.abort();
});
async function passThrough(route) {
  const r = route.request();
  try {
    const res = await fetch(r.url(), { method: r.method(), headers: r.headers(), body: r.postDataBuffer() || undefined, redirect: 'manual' });
    const headers = Object.fromEntries(res.headers);
    return route.fulfill({ status: res.status, headers, body: Buffer.from(await res.arrayBuffer()) });
  } catch (e) { console.error('passThrough', r.url(), e.cause?.message || e.message); return route.abort(); }
}
const consoleLines = [];
page.on('console', (m) => consoleLines.push(`${m.type()}: ${m.text()}`));
await page.goto('http://127.0.0.1:8800/');
const started = new Date().toISOString();
await page.evaluate((u) => { testDL(u); }, dl);
const finished = await page.waitForSelector('#linkToResult', { state: 'attached', timeout: 180000 }).then(() => true, () => false);
await page.waitForTimeout(3000); // late async results (TLS check, resolver description file)
const results = await page.evaluate(() => resultsArray.map((r) => ({ id: r.id, test: r.test, status: r.status, msg: r.msg })));
const summary = await page.evaluate(() => document.getElementById('overallReport')?.innerText || '');
await browser.close();

const count = (s) => results.filter((r) => r.status === s).length;
const ts = started.replace(/[:.]/g, '-');
const base = join(out, `gs1-official-${target}-${label}-${ts}`);
const doc = { tool: 'github.com/gs1/GS1DL-resolver-testsuite@32597c1 (run locally)', target, label, dl, started,
  totals: { pass: count('pass'), fail: count('fail'), warn: count('warn'), total: results.length }, finished, summary, results, externalBlocked: external, console: consoleLines };
writeFileSync(`${base}.json`, JSON.stringify(doc, null, 2));
const md = [`# Official GS1 resolver test suite: ${target} (${label})`, '', `- DL: ${dl}`, `- Started: ${started}`,
  `- Tool: ${doc.tool}`, `- Pass ${doc.totals.pass} / fail ${doc.totals.fail} / warn ${doc.totals.warn} of ${doc.totals.total}`, '',
  `Summary from the tool: ${summary.replace(/\n+/g, ' ')}`, '', '| id | test | status | message |', '|---|---|---|---|',
  ...results.map((r) => `| ${r.id} | ${r.test.replace(/\|/g, '/')} | ${r.status} | ${String(r.msg).replace(/<[^>]+>/g, '').replace(/\|/g, '/')} |`)].join('\n');
writeFileSync(`${base}.md`, md + '\n');
console.log(`${target}/${label}: pass ${doc.totals.pass} fail ${doc.totals.fail} warn ${doc.totals.warn} of ${doc.totals.total}`);
if (external.length) console.log('blocked external requests:', external);
console.log(`${base}.md`);

// Proposed test cases N-01 – N-29 from the traceability matrix
// (เมทริกซ์การสอบทานย้อนกลับ_v1.xlsx, sheets "กรณีทดสอบ" and "ช่องว่าง"), as runnable checks.
//
// Each case:  id, name (Thai), reqs (requirement IDs in the matrix), level (strongest level among reqs),
//             expected (Thai, the "ผลที่คาดหวัง" column), run(ctx) → { verdict, observed, note? }
// verdict:    'PASS' | 'FAIL' | 'SKIP'  (SKIP = the case cannot be run on this target, with the reason)
//
// ctx: t = target settings (targets.js), get(path, headers), origin(path, opts), raw(url, opts),
//      refs = { t01, t05, t08, rdf } observations shared by several cases, ingest = adapter or null
import {
  BROWSER_ACCEPT, LINKSET_ACCEPT, GS1_VOC, is3xx, is4xx, loc, ctype, isLinksetResponse, json,
  linkTypes, allHrefs, normLocation, listHas, short,
} from './lib/http.js';
import { sgtin96Bits, toEh, toEx, selfTest as epcbSelfTest } from './lib/epcb.js';
import { validateAgainst, schemaEngine } from './lib/schema.js';

const H = { Accept: BROWSER_ACCEPT };
const DEFAULT = `${GS1_VOC}defaultLink`;
const DEFAULT_MULTI = `${GS1_VOC}defaultLinkMulti`;
const pass = (observed, note) => ({ verdict: 'PASS', observed, note });
const fail = (observed, note) => ({ verdict: 'FAIL', observed, note });
const skip = (note) => ({ verdict: 'SKIP', observed: '–', note });
const st = (o) => (o.error ? `ERROR ${o.error}` : `${o.status}${loc(o) ? ` → ${short(loc(o), 60)}` : ''}`);
const all = (list) => list.every(Boolean);

export const N_CASES = [
  {
    id: 'N-01', reqs: ['RS-01', 'RS-35'], level: 'SHALL',
    name: 'GTIN + /22 CPV, + /21 เลขลำดับ และ /22/10/21 ครบ',
    expected: '3xx ไปลิงก์ปริยาย (ไม่ใช่ 400/404) ทั้ง 3 ที่อยู่',
    async run({ t, get }) {
      const paths = [`/01/${t.GTIN}/22/2A`, `/01/${t.GTIN}/21/SN1`, `/01/${t.GTIN}/22/2A/10/${t.LOT || 'LOT01'}/21/SN1`];
      const obs = await Promise.all(paths.map((p) => get(p, H)));
      const observed = obs.map((o, i) => `${['/22', '/21', '/22/10/21'][i]}: ${st(o)}`).join('; ');
      return all(obs.map((o) => is3xx(o) && loc(o))) ? pass(observed) : fail(observed);
    },
  },
  {
    id: 'N-02', reqs: ['RS-01'], level: 'SHALL',
    name: 'GTIN + /235 TPX',
    expected: '3xx (ต้นแบบก่อนแก้ได้ 400)',
    async run({ t, get }) {
      const o = await get(`/01/${t.GTIN}/235/ABC`, H);
      return is3xx(o) && loc(o) ? pass(st(o)) : fail(st(o));
    },
  },
  {
    id: 'N-03', reqs: ['RS-04'], level: 'SHALL',
    name: 'คำขอ OPTIONS',
    expected: '2xx พร้อม Allow (หรือ Access-Control-Allow-Methods) ที่มี GET, HEAD, OPTIONS',
    async run({ t, get }) {
      const o = await get(`/01/${t.GTIN}`, {}, 'OPTIONS');
      const allow = o.headers.allow || o.headers['access-control-allow-methods'] || '';
      const observed = `${o.status}; Allow: ${o.headers.allow || '–'}; ACAM: ${o.headers['access-control-allow-methods'] || '–'}`;
      const ok = o.status >= 200 && o.status < 300 && ['GET', 'HEAD', 'OPTIONS'].every((m) => listHas(allow, m));
      return ok ? pass(observed) : fail(observed);
    },
  },
  {
    id: 'N-04', reqs: ['RS-06'], level: 'SHALL',
    name: 'CORS (GET และ preflight OPTIONS พร้อม Origin)',
    expected: 'มี Access-Control-Allow-Origin ทั้งสองคำขอ และ preflight มี Access-Control-Allow-Methods ที่มี GET',
    async run({ t, get }) {
      const origin = 'https://app.example';
      const g = await get(`/01/${t.GTIN}`, { ...H, Origin: origin });
      const p = await get(`/01/${t.GTIN}`, { Origin: origin, 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'accept-language' }, 'OPTIONS');
      const acao = (o) => o.headers['access-control-allow-origin'];
      const okOrigin = (v) => v === '*' || v === origin;
      const observed = `GET ${g.status} ACAO=${acao(g) || '–'}; OPTIONS ${p.status} ACAO=${acao(p) || '–'} ACAM=${p.headers['access-control-allow-methods'] || '–'}`;
      const ok = okOrigin(acao(g)) && okOrigin(acao(p)) && p.status < 300 && listHas(p.headers['access-control-allow-methods'], 'GET');
      return ok ? pass(observed) : fail(observed);
    },
  },
  {
    id: 'N-05', reqs: ['RS-11', 'RS-13'], level: 'SHALL',
    name: 'EPC binary แบบบีบอัด (eh… และ ex…) ของ GTIN + เลขลำดับเดียวกัน',
    expected: 'สถานะและ Location เหมือนที่อยู่ไม่บีบอัด และ anchor ของชุดลิงก์เป็นแบบไม่บีบอัด',
    async run({ t, get }) {
      if (!t.GCP_LENGTH) return skip('ไม่ได้ตั้ง GCP_LENGTH (จำนวนหลักของเลขประจำตัวบริษัท) จึงสร้าง EPC binary ไม่ได้');
      if (!epcbSelfTest()) return fail('–', 'ตัวเข้ารหัสทดสอบไม่ตรงกับตัวอย่างในมาตรฐาน EPCB §4.2');
      const bits = sgtin96Bits(t.GTIN, Number(t.GCP_LENGTH), t.SERIAL);
      const plainPath = `/01/${t.GTIN}/21/${t.SERIAL}`;
      const [plain, eh, ex] = await Promise.all([plainPath, `/${toEh(bits)}`, `/${toEx(bits)}`].map((p) => get(p, H)));
      const ls = await get(`/${toEh(bits)}`, { Accept: LINKSET_ACCEPT });
      const anchor = json(ls)?.linkset?.[0]?.anchor;
      const sameAsPlain = (o) => o.status === plain.status && loc(o) === loc(plain);
      const anchorOk = !!anchor && anchor.endsWith(plainPath) && !/\/e[hx]/.test(anchor);
      const observed = `ไม่บีบอัด ${st(plain)}; ${toEh(bits)} ${st(eh)}; ${toEx(bits)} ${st(ex)}; anchor=${short(anchor, 60)}`;
      return is3xx(plain) && sameAsPlain(eh) && sameAsPlain(ex) && anchorOk ? pass(observed) : fail(observed);
    },
  },
  {
    id: 'N-06', reqs: ['RS-54'], level: 'SHALL',
    name: 'ส่งต่อสตริงสอบถามเมื่อเปลี่ยนเส้นทาง',
    expected: 'Location มี 17=261231 และ foo=bar',
    async run({ t, get }) {
      const o = await get(`/01/${t.GTIN}?17=261231&foo=bar`, H);
      let q = null;
      try { q = new URL(loc(o)).searchParams; } catch { /* no Location */ }
      const ok = is3xx(o) && q?.get('17') === '261231' && q?.get('foo') === 'bar';
      const observed = `${o.status} → ${loc(o) || '–'}`;
      return ok ? pass(observed) : fail(observed);
    },
  },
  {
    id: 'N-07', reqs: ['RS-28', 'RS-29', 'RS-47'], level: 'SHALL',
    name: 'ชุดลิงก์ผ่าน linkset-schema ของ GS1',
    expected: 'ชุดลิงก์ของทุกตัวระบุในข้อมูลทดสอบผ่าน schema',
    async run({ t, get }) {
      const lines = [];
      let ok = true;
      for (const id of t.IDENTIFIERS) {
        const o = await get(`/${id}`, { Accept: LINKSET_ACCEPT });
        const doc = json(o);
        const errors = o.status !== 200 || !doc ? [`HTTP ${o.status}${doc ? '' : ' ไม่ใช่ JSON'}`] : validateAgainst('linkset', doc);
        if (errors.length) ok = false;
        lines.push(`${id}: ${errors.length ? `${errors.length} ข้อผิด (${short(errors[0], 80)})` : 'ผ่าน'}`);
      }
      return (ok ? pass : fail)(lines.join('; '), `ตัวตรวจ: ${schemaEngine()}`);
    },
  },
  {
    id: 'N-08', reqs: ['RS-60'], level: 'SHALL',
    name: 'แฟ้มพรรณนารีโซลเวอร์ผ่าน description-file-schema ของ GS1',
    expected: 'ผ่าน schema',
    async run({ refs }) {
      const o = refs.rdf;
      const doc = json(o);
      const errors = o.status !== 200 || !doc ? [`HTTP ${o.status}${doc ? '' : ' ไม่ใช่ JSON'}`] : validateAgainst('description', doc);
      const observed = errors.length ? `${errors.length} ข้อผิด: ${short(errors.join(' | '), 120)}` : `HTTP 200 ผ่าน`;
      return (errors.length ? fail : pass)(observed, `ตัวตรวจ: ${schemaEngine()}`);
    },
  },
  {
    id: 'N-09', reqs: ['RS-48', 'RS-49', 'RS-50'], level: 'SHOULD',
    name: 'ส่วนหัว Link ไปยัง JSON-LD context และ jsonLdContextLocation',
    expected: 'Link: <…linkset-context>; rel="http://www.w3.org/ns/json-ld#context"; type="application/ld+json" และแฟ้มพรรณนามี jsonLdContextLocation',
    async run({ refs }) {
      const link = refs.t05.headers.link || '';
      const part = link.split(/,(?=\s*<)/).find((p) => p.includes('http://www.w3.org/ns/json-ld#context'));
      const headerOk = !!part && /type="?application\/ld\+json"?/.test(part);
      const rdfCtx = json(refs.rdf)?.jsonLdContextLocation;
      const observed = `Link context: ${part ? short(part.trim(), 90) : 'ไม่มี'}; jsonLdContextLocation: ${rdfCtx || 'ไม่มี'}`;
      return headerOk && rdfCtx ? pass(observed) : fail(observed);
    },
  },
  {
    id: 'N-10', reqs: ['RS-51', 'RS-52'], level: 'SHOULD',
    name: 'รูปแบบชุดลิงก์ตาม Accept (HTML และ JSON-LD)',
    expected: '?linkType=linkset + text/html → หน้า HTML ที่มีลิงก์ทั้งหมด; + application/ld+json → JSON-LD ที่มี @context',
    async run({ t, get, refs }) {
      const hrefs = allHrefs(json(refs.t05));
      const h = await get(`/01/${t.GTIN}?linkType=linkset`, { Accept: 'text/html' });
      const j = await get(`/01/${t.GTIN}?linkType=linkset`, { Accept: 'application/ld+json' });
      const htmlOk = h.status === 200 && ctype(h).includes('text/html') && hrefs.size > 0 && [...hrefs].every((x) => h.body.includes(x.replace(/&/g, '&amp;')) || h.body.includes(x));
      const jd = json(j);
      const ldOk = j.status === 200 && !!jd && ('@context' in jd || (Array.isArray(jd) && jd.some((x) => '@context' in x)));
      const observed = `text/html: ${h.status} ${short(ctype(h), 30)} ${htmlOk ? 'ครบทุกลิงก์' : ''}; ld+json: ${j.status} ${short(ctype(j), 30)} ${ldOk ? 'มี @context' : 'ไม่มี @context'}`;
      return htmlOk && ldOk ? pass(observed) : fail(observed);
    },
  },
  {
    id: 'N-11', reqs: ['RS-46'], level: 'SHOULD',
    name: 'Accept: application/json',
    expected: 'ได้ชุดลิงก์เหมือน T-05',
    async run({ t, get, refs }) {
      const o = await get(`/01/${t.GTIN}`, { Accept: 'application/json' });
      const same = o.status === 200 && JSON.stringify(json(o)) === JSON.stringify(json(refs.t05)) && json(o) !== null;
      const observed = `${o.status} ${short(ctype(o), 40)}${same ? ' เหมือน T-05' : ' ต่างจาก T-05'}`;
      return same ? pass(observed) : fail(observed);
    },
  },
  {
    id: 'N-12', reqs: ['RS-40'], level: 'SHALL',
    name: 'ชุดลิงก์ของที่อยู่ที่มีตัวขยายเป็นยูเนียนทุกระดับ',
    expected: 'ชุดลิงก์ของ /10/{lot} มีทั้งลิงก์ระดับรุ่นการผลิตและลิงก์ระดับ GTIN',
    async run({ t, get, refs }) {
      if (!t.LOT) return skip('ไม่ได้ตั้ง LOT ที่มีลิงก์ระดับรุ่นการผลิต');
      const lot = await get(`/01/${t.GTIN}/10/${t.LOT}?linkType=linkset`, {});
      const gtinHrefs = allHrefs(json(refs.t05));
      const lotHrefs = allHrefs(json(lot));
      // The GTIN-level default link may be legitimately replaced by the lot-level one, so leave defaults out.
      const gtinNonDefault = new Set();
      for (const e of json(refs.t05)?.linkset || []) {
        for (const [rel, list] of Object.entries(linkTypes(e))) if (rel !== DEFAULT && rel !== DEFAULT_MULTI) list.forEach((l) => gtinNonDefault.add(l.href));
      }
      const missing = [...gtinNonDefault].filter((h) => !lotHrefs.has(h));
      const lotOnly = [...lotHrefs].filter((h) => !gtinHrefs.has(h));
      const observed = `${lot.status}; ลิงก์ระดับ GTIN ที่ขาด ${missing.length}/${gtinNonDefault.size}; ลิงก์เฉพาะระดับรุ่น ${lotOnly.length}`;
      return lot.status === 200 && missing.length === 0 && lotOnly.length > 0 ? pass(observed) : fail(observed);
    },
  },
  {
    id: 'N-13', reqs: ['RS-43'], level: 'SHOULD',
    name: 'หลายลิงก์ประเภทเดียวกันที่เลือกไม่ได้ (gs1:pip + Accept-Language: vi)',
    expected: '300 พร้อมรายการลิงก์ (ถ้าเลือกตามลำดับ ให้บันทึกเหตุผลใน ADR-010)',
    async run({ t, get }) {
      const o = await get(`/01/${t.GTIN}?linkType=gs1:pip`, { ...H, 'Accept-Language': 'vi' });
      return o.status === 300 ? pass(st(o)) : fail(st(o), 'ถ้าคงการเลือกตามลำดับไว้ ให้อ้าง ADR-010 ในรายงาน');
    },
  },
  {
    id: 'N-14', reqs: ['RS-31', 'RS-32', 'RS-33', 'RS-34'], level: 'SHALL',
    name: 'กฎลิงก์ปริยายในข้อมูล',
    expected: 'gs1:defaultLink มี 1 ลิงก์ มีแค่ href+title และ href เดียวกันอยู่ใต้ประเภทอื่นด้วย (defaultLinkMulti ก็ต้องมีประเภทบรรยาย)',
    async run({ t, get }) {
      const problems = [];
      for (const id of t.IDENTIFIERS) {
        const o = await get(`/${id}`, { Accept: LINKSET_ACCEPT });
        const entry = json(o)?.linkset?.[0];
        if (!entry) { problems.push(`${id}: อ่านชุดลิงก์ไม่ได้ (${o.status})`); continue; }
        const types = linkTypes(entry);
        const defaults = types[DEFAULT] || [];
        const describing = new Set(Object.entries(types).filter(([k]) => k !== DEFAULT && k !== DEFAULT_MULTI).flatMap(([, l]) => l.map((x) => x.href)));
        if (defaults.length !== 1) problems.push(`${id}: defaultLink ${defaults.length} ลิงก์`);
        const extra = defaults.flatMap((l) => Object.keys(l).filter((k) => !['href', 'title'].includes(k)));
        if (extra.length) problems.push(`${id}: defaultLink มี ${[...new Set(extra)].join(',')}`);
        if (defaults.some((l) => !l.title)) problems.push(`${id}: defaultLink ไม่มี title`);
        for (const l of [...defaults, ...(types[DEFAULT_MULTI] || [])]) {
          if (!describing.has(l.href)) problems.push(`${id}: ${short(l.href, 50)} ไม่มีประเภทบรรยาย`);
        }
      }
      return problems.length ? fail(short(problems.join('; '), 400)) : pass(`ตรวจ ${t.IDENTIFIERS.length} ตัวระบุ ผ่านทั้งหมด`);
    },
  },
  {
    id: 'N-15', reqs: ['RS-26'], level: 'SHALL',
    name: 'นำเข้าลิงก์ที่ไม่มี title',
    expected: 'ถูกปฏิเสธ 422 (ระบบอื่นยอมรับ 4xx ใดก็ได้)',
    async run({ t, ingest }) {
      if (!ingest) return skip('เป้าหมายนี้ไม่ได้ตั้ง API นำเข้าข้อมูล (INGEST)');
      const key = `01/${t.INGEST_GTIN}`;
      const o = await ingest.put(key, {
        'gs1:defaultLink': [{ href: 'https://n15.example/p' }],
        'gs1:pip': [{ href: 'https://n15.example/p', title: 'Product page' }],
      });
      if (o.status >= 200 && o.status < 300) await ingest.del(key);
      const observed = o.error ? `ไม่ได้คำตอบ HTTP ที่ใช้ได้ (${o.error})` : `${o.status} ${short(o.body.replace(/\s+/g, ' '), 90)}`;
      return is4xx(o) ? pass(observed, o.status === 422 ? undefined : 'ปฏิเสธด้วย 4xx อื่นที่ไม่ใช่ 422') : fail(observed);
    },
  },
  {
    id: 'N-16', reqs: ['RS-39'], level: 'SHALL',
    name: 'กฎการผูก AI ตอนนำเข้า (§2.5.10 ข้อ 2: เลขลำดับห้ามผูกกับ /22 หรือ /10)',
    expected: 'PUT …/22/2A/21/SN1 และ …/10/LOT01/21/SN1 ถูกปฏิเสธ 422',
    async run({ t, ingest }) {
      if (!ingest) return skip('เป้าหมายนี้ไม่ได้ตั้ง API นำเข้าข้อมูล (INGEST)');
      const links = {
        'gs1:defaultLink': [{ href: 'https://n16.example/p', title: 'Product page' }],
        'gs1:pip': [{ href: 'https://n16.example/p', title: 'Product page' }],
      };
      const keys = [`01/${t.INGEST_GTIN}/22/2A/21/SN1`, `01/${t.INGEST_GTIN}/10/LOT01/21/SN1`];
      const obs = [];
      for (const k of keys) {
        const o = await ingest.put(k, links);
        if (o.status >= 200 && o.status < 300) await ingest.del(k);
        obs.push(o);
      }
      const observed = obs.map((o, i) => `${['/22/21', '/10/21'][i]}: ${o.error ? `ERROR ${o.error}` : o.status}`).join('; ');
      return obs.every(is4xx) ? pass(observed) : fail(observed);
    },
  },
  {
    id: 'N-17', reqs: ['RS-18'], level: 'SHALL',
    name: 'กุญแจหลักที่ถูกไวยากรณ์แต่ไม่รองรับ (/414/{gln})',
    expected: '404 (ต้นแบบก่อนแก้ตอบ 400 ต้องตัดสินใจใน ADR)',
    async run({ t, get }) {
      const o = await get(`/414/${t.GLN}`, H);
      return o.status === 404 ? pass(st(o)) : fail(st(o));
    },
  },
  {
    id: 'N-18', reqs: ['RS-16', 'RS-17', 'DL-05', 'ISO-01'], level: 'SHALL',
    name: 'ตัวขยายสลับลำดับ (/21 ก่อน /10)',
    expected: '400',
    async run({ t, get }) {
      const o = await get(`/01/${t.GTIN}/21/SN1/10/LOT01`, H);
      return o.status === 400 ? pass(st(o)) : fail(st(o));
    },
  },
  {
    id: 'N-19', reqs: ['RS-16', 'RS-17', 'DL-04'], level: 'SHALL',
    name: 'ค่าตัวขยายยาวเกิน 20 อักขระ หรือมีอักขระนอกชุด 82 ตัว',
    expected: '400 ทั้งสองคำขอ',
    async run({ t, get }) {
      const a = await get(`/01/${t.GTIN}/10/${'A'.repeat(21)}`, H);
      const b = await get(`/01/${t.GTIN}/10/LOT%7C01`, H); // "|" is not in the 82-character set
      const observed = `21 อักขระ: ${st(a)}; มี "|": ${st(b)}`;
      return a.status === 400 && b.status === 400 ? pass(observed) : fail(observed);
    },
  },
  {
    id: 'N-20', reqs: ['RS-16', 'DL-08', 'ISO-07'], level: 'SHALL',
    name: 'ค่าตัวขยายที่เข้ารหัส %XX (/10/AB%2F12)',
    expected: 'ถอดรหัสเป็น AB/12 ก่อนค้น: ได้ 3xx (ไม่ใช่ 400/404) และ anchor ของชุดลิงก์ลงท้าย /10/AB%2F12',
    async run({ t, get }) {
      const o = await get(`/01/${t.GTIN}/10/AB%2F12`, H);
      const ls = await get(`/01/${t.GTIN}/10/AB%2F12`, { Accept: LINKSET_ACCEPT });
      const anchor = json(ls)?.linkset?.[0]?.anchor;
      const observed = `${st(o)}; anchor=${short(anchor, 70)}`;
      return is3xx(o) && !!anchor && /\/10\/AB%2F12$/i.test(anchor) ? pass(observed) : fail(observed);
    },
  },
  {
    id: 'N-21', reqs: ['DL-02'], level: 'SHOULD',
    name: 'คำย่อแบบเดิม /gtin/{gtin}',
    expected: 'ผลเหมือน T-01 (ถ้ารองรับ) หรือ 400 พร้อม ADR (ระบบใหม่ไม่ต้องรองรับรูปแบบเดิม)',
    async run({ t, get, refs }) {
      const o = await get(`/gtin/${t.GTIN}`, H);
      if (is3xx(o) && loc(o) === loc(refs.t01)) return pass(st(o), 'รองรับคำย่อแบบเดิม');
      if (o.status === 400) return pass(st(o), 'ไม่รองรับคำย่อ ต้องมีเหตุผลใน ADR');
      return fail(st(o));
    },
  },
  {
    id: 'N-22', reqs: ['DL-01', 'DL-02'], level: 'SHOULD',
    name: 'GTIN-8 และ GTIN-12 ได้ผลเหมือนรูป 14 หลัก',
    expected: 'สถานะและ Location ของ /01/{gtin8} และ /01/{gtin12} เท่ากับของรูป 14 หลัก',
    async run({ t, get }) {
      const pairs = [[t.GTIN8, t.GTIN8.padStart(14, '0')], [t.GTIN12, t.GTIN12.padStart(14, '0')]];
      const lines = [];
      let ok = true;
      for (const [s, l] of pairs) {
        const a = await get(`/01/${s}`, H);
        const b = await get(`/01/${l}`, H);
        const same = a.status === b.status && loc(a) === loc(b) && a.status !== 400;
        if (!same) ok = false;
        lines.push(`${s.length} หลัก ${st(a)} / 14 หลัก ${st(b)}`);
      }
      return (ok ? pass : fail)(lines.join('; '));
    },
  },
  {
    id: 'N-23', reqs: ['ISO-02'], level: 'SHALL',
    name: 'ลำดับพารามิเตอร์ไม่เปลี่ยนผล',
    expected: '?17=261231&10=X กับ ?10=X&17=261231 ได้สถานะและ Location เท่ากัน (ไม่สนลำดับพารามิเตอร์ใน Location)',
    async run({ t, get }) {
      const a = await get(`/01/${t.GTIN}?17=261231&10=X`, H);
      const b = await get(`/01/${t.GTIN}?10=X&17=261231`, H);
      const observed = `${st(a)} | ${st(b)}`;
      return a.status === b.status && normLocation(loc(a)) === normLocation(loc(b)) ? pass(observed) : fail(observed);
    },
  },
  {
    id: 'N-24', reqs: ['RS-17', 'DL-07', 'ISO-04'], level: 'SHALL',
    name: 'ตัวระบุตัวที่สองในสตริงสอบถาม และกุญแจหลักสองตัวในเส้นทาง',
    expected: '/01/{gtin}?8004=X → 3xx; /01/{gtin}/414/{gln} → 400',
    async run({ t, get }) {
      const a = await get(`/01/${t.GTIN}?8004=X`, H);
      const b = await get(`/01/${t.GTIN}/414/${t.GLN}`, H);
      const observed = `?8004: ${st(a)}; /414 ในเส้นทาง: ${st(b)}`;
      return is3xx(a) && b.status === 400 ? pass(observed) : fail(observed);
    },
  },
  {
    id: 'N-25', reqs: ['RS-16', 'RS-17', 'DL-03'], level: 'SHALL',
    name: 'GTIN มีตัวอักษร',
    expected: '400',
    async run({ t, get }) {
      const o = await get(`/01/${t.GTIN.slice(0, 13)}A`, H);
      return o.status === 400 ? pass(st(o)) : fail(st(o));
    },
  },
  {
    id: 'N-26', reqs: ['RS-30'], level: 'SHOULD',
    name: 'พารามิเตอร์ context และการประกาศค่าในแฟ้มพรรณนา',
    expected: 'แฟ้มพรรณนาประกาศ supportedContextValuesEnumerated/External และ ?linkType=gs1:pip&context=<ค่าที่ประกาศ> ได้ 3xx',
    async run({ t, get, refs }) {
      const rdf = json(refs.rdf) || {};
      const values = rdf.supportedContextValuesEnumerated || [];
      const external = rdf.supportedContextValuesExternal || [];
      if (!values.length && !external.length) return fail('แฟ้มพรรณนาไม่ได้ประกาศค่า context', 'ถ้าระบบรับ context แต่ไม่ประกาศ ถือว่าไม่ทำตาม RS-30');
      const value = values[0] || 'TH';
      const o = await get(`/01/${t.GTIN}?linkType=gs1:pip&context=${encodeURIComponent(value)}`, H);
      const observed = `ประกาศ ${values.length || external.length} ค่า; context=${value}: ${st(o)}`;
      return is3xx(o) ? pass(observed) : fail(observed);
    },
  },
  {
    id: 'N-27', reqs: ['RS-05'], level: 'SHALL',
    name: 'HTTPS และไม่ลด scheme เป็น http',
    expected: 'https:// ใช้งานได้ และ Location ไม่ลดเป็น http:// (http:// ถ้ามี ควรเปลี่ยนไป https)',
    async run({ t, raw, refs }) {
      if (!t.BASE_URL.startsWith('https://')) return skip('BASE_URL ไม่ใช่ https:// ทดสอบได้เฉพาะเมื่อมี TLS ข้างหน้า (เช่นระบบจริง)');
      const host = new URL(t.BASE_URL).host;
      const downgrade = (o) => (loc(o) || '').startsWith(`http://${host}`); // resolver sends the client back to itself over plain http
      const o = refs.t01;
      const http = await raw(`${t.HTTP_BASE_URL || t.BASE_URL.replace(/^https:/, 'http:')}/01/${t.GTIN}`, { headers: H });
      const observed = `https: ${st(o)}; http: ${st(http)}`;
      const ok = !o.error && o.status > 0 && !downgrade(o);
      return (ok ? pass : fail)(observed, downgrade(http) ? 'http:// เปลี่ยนเส้นทางกลับมาที่ http:// ของตัวเอง' : undefined);
    },
  },
  {
    id: 'N-28', reqs: ['RS-07'], level: 'SHALL',
    name: 'ภาษาที่ไม่มีในข้อมูล (Accept-Language: de)',
    expected: '3xx ไปลิงก์ปริยาย (ที่เดียวกับ T-01)',
    async run({ t, get, refs }) {
      const o = await get(`/01/${t.GTIN}`, { ...H, 'Accept-Language': 'de' });
      return is3xx(o) && loc(o) === loc(refs.t01) ? pass(st(o)) : fail(`${st(o)} (T-01 ${st(refs.t01)})`);
    },
  },
  {
    id: 'N-29', reqs: ['RS-55'], level: 'SHOULD',
    name: 'ทับปิดท้ายหลังตัวขยาย (/10/{lot}/)',
    expected: 'ผลเหมือน T-08',
    async run({ t, get, refs }) {
      if (!t.LOT) return skip('ไม่ได้ตั้ง LOT');
      const o = await get(`/01/${t.GTIN}/10/${t.LOT}/`, H);
      return o.status === refs.t08.status && loc(o) === loc(refs.t08) && is3xx(o) ? pass(st(o)) : fail(`${st(o)} (T-08 ${st(refs.t08)})`);
    },
  },
];

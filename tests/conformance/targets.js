// Systems under test. Pick one with --target (or TARGET=…); every value can be overridden by an
// environment variable of the same name, e.g. BASE_URL=https://host/catalog/resolver GTIN=… --target gs1th
//
//   poc    Linkset Management Layer prototype (this repository), started with INGEST_TOKEN=demo-secret
//   ce     GS1 DigitalLink Resolver CE v3.0, loaded with this repository's data by scripts/export-ce.js
//   gs1th  the current GS1 Thailand resolver (Smart Catalog). BASE_URL and GTIN have no defaults on
//          purpose: use the endpoint and a real GTIN you are permitted to test with.

const POC_DATA_IDS = [
  '01/08859999000018', '01/08859999000018/10/LOT01', '01/08859999000025',
  '01/08859999000049', '01/08859999000049/10/DPP2024',
];

export const TARGETS = {
  poc: {
    BASE_URL: 'http://localhost:8080', GTIN: '08859999000018', LOT: 'LOT01', GCP_LENGTH: '7',
    IDENTIFIERS: POC_DATA_IDS.join(','),
    INGEST: 'poc', INGEST_TOKEN: 'demo-secret', INGEST_GTIN: '08859999000032',
  },
  ce: {
    BASE_URL: 'http://localhost:8080', GTIN: '08859999000018', LOT: 'LOT01', GCP_LENGTH: '7',
    IDENTIFIERS: POC_DATA_IDS.join(','),
    INGEST: 'ce', INGEST_TOKEN: 'secret', INGEST_GTIN: '08859999000032',
  },
  gs1th: {
    BASE_URL: '', GTIN: '', LOT: '', GCP_LENGTH: '',
    IDENTIFIERS: '', INGEST: '', INGEST_TOKEN: '', INGEST_GTIN: '',
  },
};

const KEYS = ['BASE_URL', 'GTIN', 'LOT', 'GCP_LENGTH', 'IDENTIFIERS', 'INGEST', 'INGEST_TOKEN', 'INGEST_GTIN',
  'GTIN_OUTRANGE', 'GLN', 'GTIN8', 'GTIN12', 'SERIAL', 'HTTP_BASE_URL'];

export function resolveTarget(name, env = process.env) {
  const base = TARGETS[name];
  if (!base) throw new Error(`unknown target "${name}" (poc | ce | gs1th)`);
  const t = { name };
  for (const k of KEYS) t[k] = env[k] ?? base[k] ?? '';
  if (!t.BASE_URL) throw new Error(`target ${name}: set BASE_URL`);
  if (!t.GTIN) throw new Error(`target ${name}: set GTIN (a GTIN-14 that has links in the target)`);
  t.BASE_URL = t.BASE_URL.replace(/\/$/, '');
  t.ORIGIN = new URL(t.BASE_URL).origin;
  t.IDENTIFIERS = (t.IDENTIFIERS || `01/${t.GTIN}${t.LOT ? `,01/${t.GTIN}/10/${t.LOT}` : ''}`).split(',').map((s) => s.trim()).filter(Boolean);
  t.GTIN_OUTRANGE ||= '09506000134352';
  t.GLN ||= '8859999000001';        // syntactically valid GLN (AI 414), not served by any target
  t.GTIN8 ||= '95012346';           // valid GTIN-8
  t.GTIN12 ||= '012345678905';      // valid GTIN-12 (UPC-A)
  t.SERIAL ||= '12345';
  return t;
}

// Small HTTP helper: one request, no redirect following, everything the checks need in one object.
export const BROWSER_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8';
export const LINKSET_ACCEPT = 'application/linkset+json';
export const GS1_VOC = 'https://gs1.org/voc/';

export async function request(url, { method = 'GET', headers = {}, body } = {}) {
  const t0 = performance.now();
  try {
    const res = await fetch(url, { method, headers, body, redirect: 'manual' });
    const text = await res.text();
    return {
      method, url, requestHeaders: headers, status: res.status,
      headers: Object.fromEntries(res.headers), body: text, ms: Math.round((performance.now() - t0) * 10) / 10,
    };
  } catch (e) {
    return { method, url, requestHeaders: headers, status: 0, headers: {}, body: '', error: e.cause?.message || e.message };
  }
}

export const is3xx = (o) => o.status >= 300 && o.status < 400;
export const is4xx = (o) => o.status >= 400 && o.status < 500;
export const loc = (o) => o.headers.location || null;
export const ctype = (o) => (o.headers['content-type'] || '').toLowerCase();
export const isLinksetResponse = (o) => o.status === 200 && ctype(o).includes('application/linkset+json');

export function json(o) {
  try { return JSON.parse(o.body); } catch { return null; }
}

// Link types in a linkset object, keyed by full GS1 Web Vocabulary URI ("gs1:x" and bare "x" are expanded)
export function linkTypes(entry) {
  const out = {};
  for (const [k, v] of Object.entries(entry || {})) {
    if (['anchor', 'itemDescription', 'description'].includes(k) || !Array.isArray(v)) continue;
    const full = k.startsWith('http') ? k : k.startsWith('gs1:') ? GS1_VOC + k.slice(4) : GS1_VOC + k;
    out[full] = (out[full] || []).concat(v);
  }
  return out;
}

export function allHrefs(linksetDoc) {
  const set = new Set();
  for (const entry of linksetDoc?.linkset || []) {
    for (const list of Object.values(linkTypes(entry))) for (const l of list) if (l.href) set.add(l.href);
  }
  return set;
}

// Location compared without caring about query parameter order (for ISO-02 / N-23)
export function normLocation(u) {
  if (!u) return u;
  try {
    const x = new URL(u);
    const params = [...x.searchParams].sort(([a, b], [c, d]) => (a + b).localeCompare(c + d));
    x.search = new URLSearchParams(params).toString();
    return x.toString();
  } catch { return u; }
}

// Header value contains a token list member, e.g. Allow: GET, HEAD, OPTIONS
export const listHas = (value, token) => (value || '').toUpperCase().split(/\s*,\s*/).includes(token.toUpperCase());

export function short(s, n = 70) {
  if (s == null) return '–';
  s = String(s);
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}

// Stage 4 — Content Negotiator
// Chooses one link among candidates using Accept (vs link.type) and Accept-Language (vs link.hreflang),
// and records which request headers influenced the response (→ Vary).
// For the default link: a gs1:defaultLinkMulti link is used only when it matches the request's media type
// or language; otherwise the single gs1:defaultLink is used (§2.5.8, RS-31–RS-33).
// DPP: one gs1:dpp link type can hold a passport page per language and a JSON-LD passport for machines;
// this stage decides which one the caller gets.

import { DEFAULT_LINK } from './03_linksetResolver.js';

function parseQList(header) {
  if (!header) return [];
  return header.split(',').map((part) => {
    const [value, ...params] = part.trim().split(';');
    const q = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
    return { value: value.trim().toLowerCase(), q: q ? Number(q.slice(2)) : 1 };
  }).filter((x) => x.value && x.q > 0).sort((a, b) => b.q - a.q);
}

// → { score, exact }  exact = the media type is named in Accept (not only matched by a wildcard)
function typeMatch(linkType, accepts) {
  if (accepts.length === 0) return { score: 0.001, exact: false };
  for (const a of accepts) {
    if (linkType && a.value === linkType.toLowerCase()) return { score: a.q, exact: true };
  }
  for (const a of accepts) {
    if (a.value === '*/*') return { score: a.q * 0.01, exact: false };
    if (linkType && a.value.endsWith('/*') && linkType.startsWith(a.value.slice(0, -1))) return { score: a.q * 0.1, exact: false };
  }
  return { score: 0, exact: false };
}

function langScore(hreflang = [], langs) {
  if (langs.length === 0) return 0;
  for (const l of langs) {
    if (hreflang.some((h) => h.toLowerCase() === l.value || h.toLowerCase().split('-')[0] === l.value.split('-')[0])) return l.q;
  }
  return 0;
}

function rank(candidates, accepts, langs) {
  const scored = candidates.map((link, i) => { const m = typeMatch(link.type, accepts); return { link, i, t: m.score, exact: m.exact, l: langScore(link.hreflang, langs) }; });
  const acceptable = scored.filter((s) => s.t > 0);
  // Keep candidates whose media type is acceptable; if none, fall back to all (the default link must still work).
  const pool = acceptable.length ? acceptable : scored;
  pool.sort((a, b) => (b.t - a.t) || (b.l - a.l) || (a.i - b.i));
  return pool;
}
const best = (candidates, accepts, langs) => rank(candidates, accepts, langs)[0];

export function negotiate(res) {
  const vary = ['Accept', 'Accept-Language'];
  if (res.mode === 'linkset') return { ...res, vary };

  const accepts = parseQList(res.headers.accept);
  const langs = parseQList(res.headers['accept-language']);

  if (res.multi?.length) {
    const m = best(res.multi, accepts, langs);
    if (m.exact || m.l > 0) return { ...res, chosen: m.link, vary };
  }
  if (res.relation === DEFAULT_LINK) return { ...res, chosen: best(res.candidates, accepts, langs).link, vary };

  // ADR-010 (revised 2026-12-04), §2.6.3 step 7 (RS-43): when the requested link type has several links that
  // the request cannot tell apart (same media type score and same language score), list them with
  // 300 Multiple Choices instead of picking one by registration order. The default link is always redirected.
  const pool = rank(res.candidates, accepts, langs);
  const ties = pool.filter((s) => s.t === pool[0].t && s.l === pool[0].l);
  if (ties.length > 1) return { ...res, choices: ties.map((s) => s.link), vary };
  return { ...res, chosen: pool[0].link, vary };
}

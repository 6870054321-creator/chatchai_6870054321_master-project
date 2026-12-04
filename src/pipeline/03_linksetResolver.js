// Stage 3 — Linkset Resolver
// Looks up the linksets of every level of the GTIN hierarchy that the request URI touches
// (GS1-Conformant Resolver 1.2.1 §2.5.10 rule 4, RS-40) and decides whether the caller wants the whole
// linkset (the union of those levels) or a single link type (taken from the most specific level that has it).
// DPP: ?linkType=gs1:dpp selects the passport; gs1:sustainabilityInfo, gs1:certificationInfo, gs1:safetyInfo
// and gs1:traceability select one part of it. A batch- or serial-level link is preferred (ADR-009).

export const GS1_VOC = 'https://gs1.org/voc/';
export const DEFAULT_LINK = `${GS1_VOC}defaultLink`;
export const DEFAULT_LINK_MULTI = `${GS1_VOC}defaultLinkMulti`;

export class NotFoundError extends Error {
  constructor(title, detail) { super(detail); this.status = 404; this.title = title; }
}

export function expandLinkType(linkType) {
  if (!linkType) return null;
  if (linkType.startsWith('gs1:')) return GS1_VOC + linkType.slice(4);
  return linkType;
}

// Store key, e.g. "01/08859999000018/10/LOT01" (values unencoded, same as the Link Ingest API)
export function keyFor(gtin14, qualifiers) {
  return ['01', gtin14, ...qualifiers.flatMap((q) => [q.ai, q.value])].join('/');
}

// The request URI path in canonical, uncompressed form: used as the linkset anchor (RS-13)
export function anchorPathFor(gtin14, qualifiers) {
  return `/${['01', gtin14, ...qualifiers.flatMap((q) => [q.ai, encodeURIComponent(q.value)])].join('/')}`;
}

// §2.5.10 rule 4: the levels whose registered links belong to the request, most specific first
//   a. 01+21   b. 01+235   c. 01+22+10   d. 01+10   e. 01+22   f. 01
export function levelsFor(qualifiers) {
  const q = Object.fromEntries(qualifiers.map((x) => [x.ai, x]));
  const levels = [];
  if (q['21']) levels.push([q['21']]);
  if (q['235']) levels.push([q['235']]);
  if (q['22'] && q['10']) levels.push([q['22'], q['10']]);
  if (q['10']) levels.push([q['10']]);
  if (q['22']) levels.push([q['22']]);
  levels.push([]);
  return levels;
}

const sameLink = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const contextMatches = (link, context) => {
  if (!context || link.context === undefined) return true;
  return (Array.isArray(link.context) ? link.context : [link.context]).includes(context);
};
const hasContext = (link, context) => link.context !== undefined
  && (Array.isArray(link.context) ? link.context : [link.context]).includes(context);

// §2.6.3 step 2 (RS-30): with ?context=X, links registered for X win; links with no context remain the fallback
export function filterByContext(list = [], context) {
  const usable = list.filter((l) => contextMatches(l, context));
  if (!context) return usable;
  const specific = usable.filter((l) => hasContext(l, context));
  return specific.length ? specific : usable;
}

// Union of the levels' linksets. The default link (gs1:defaultLink + gs1:defaultLinkMulti) comes from the
// most specific level that has one, so the result still has exactly one default link (RS-31).
export function unionLinks(found) {
  const links = {};
  const defaultLevel = found.find((f) => f.record.links[DEFAULT_LINK]);
  for (const { record } of found) {
    for (const [rel, list] of Object.entries(record.links)) {
      if (rel === DEFAULT_LINK || rel === DEFAULT_LINK_MULTI) continue;
      const merged = links[rel] || (links[rel] = []);
      for (const l of list) if (!merged.some((m) => sameLink(m, l))) merged.push(l);
    }
  }
  if (defaultLevel) {
    links[DEFAULT_LINK] = defaultLevel.record.links[DEFAULT_LINK];
    if (defaultLevel.record.links[DEFAULT_LINK_MULTI]) links[DEFAULT_LINK_MULTI] = defaultLevel.record.links[DEFAULT_LINK_MULTI];
  }
  return links;
}

// store: anything with get(key) → record | null  (see src/store/linksetStore.js)
export function resolve(req, store) {
  const found = [];
  for (const level of levelsFor(req.qualifiers)) {
    const key = keyFor(req.gtin14, level);
    const record = store.get(key);
    if (record) found.push({ key, record });
  }
  const anchorPath = anchorPathFor(req.gtin14, req.qualifiers);
  if (!found.length) throw new NotFoundError('No linkset for identifier', `No links registered for ${keyFor(req.gtin14, req.qualifiers)}`);

  // ADR-004: Accept: application/json is treated as a linkset request (same as Resolver CE)
  const wantsLinkset =
    req.linkType === 'all' || req.linkType === 'linkset' ||
    /application\/linkset\+json|application\/json/.test(req.headers.accept || '');

  if (wantsLinkset) {
    return { ...req, mode: 'linkset', anchorPath, links: unionLinks(found), matchedKeys: found.map((f) => f.key) };
  }

  const relation = expandLinkType(req.linkType) || DEFAULT_LINK;
  // Most specific level that has this link type (ADR-009, updated for §2.5.10)
  for (const { key, record } of found) {
    if (relation === DEFAULT_LINK) {
      const defaults = filterByContext(record.links[DEFAULT_LINK], req.context);
      if (!defaults.length) continue;
      const multi = filterByContext(record.links[DEFAULT_LINK_MULTI], req.context);
      return { ...req, mode: 'link', relation, candidates: defaults, multi, anchorPath, matchedKey: key };
    }
    const candidates = filterByContext(record.links[relation], req.context);
    if (candidates.length) return { ...req, mode: 'link', relation, candidates, multi: [], anchorPath, matchedKey: key };
  }
  throw new NotFoundError('Requested link type not available', `No link of type ${req.linkType || 'gs1:defaultLink'} for this identifier`);
}

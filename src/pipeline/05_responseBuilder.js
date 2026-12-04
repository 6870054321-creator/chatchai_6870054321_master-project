// Stage 5 — Response Builder
// Turns the decision into HTTP: redirect, linkset document, or a meaningful error status.
// DPP: the linkset document lists every passport-related link of the product, for apps that want to choose.

export const JSONLD_CONTEXT_REL = 'http://www.w3.org/ns/json-ld#context';
const GS1_LINKSET_CONTEXT = 'https://ref.gs1.org/standards/resolver/linkset-context';

// RFC 9264 linkset; the anchor is the request URI in uncompressed form (RS-13), the links are the union of
// all levels of the GTIN hierarchy that the request touches (RS-40)
export function buildLinkset(res, resolverRoot) {
  return { linkset: [{ anchor: `${resolverRoot}${res.anchorPath}`, ...res.links }] };
}

// §2.12 (RS-54): by default the whole query string of the request goes to the target.
// A link registered with "fwqs": false opts out.
export function forwardQuery(href, query, link = {}) {
  if (!query || link.fwqs === false) return href;
  const [base, hash = ''] = href.split('#');
  return `${base}${base.includes('?') ? '&' : '?'}${query}${hash ? `#${hash}` : ''}`;
}

// §2.9 (RS-51, RS-52): the linkset is served as JSON (RFC 9264) by default, as an HTML page for a browser
// that asks for text/html, and as JSON-LD (with @context) for application/ld+json
export function linksetFormat(accept = '') {
  const a = accept.toLowerCase();
  if (/application\/linkset\+json|application\/json/.test(a)) return 'json';
  if (/text\/html/.test(a)) return 'html';
  if (/application\/ld\+json/.test(a)) return 'jsonld';
  return 'json';
}

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const shortRel = (rel) => rel.replace('https://gs1.org/voc/', 'gs1:');

export function linksetHtml(doc, heading = 'Links') {
  const [entry] = doc.linkset;
  const rows = Object.entries(entry).filter(([k, v]) => k !== 'anchor' && Array.isArray(v)).flatMap(([rel, list]) =>
    list.map((l) => `<tr><td>${esc(shortRel(rel))}</td><td><a href="${esc(l.href)}">${esc(l.title || l.href)}</a></td>`
      + `<td>${esc((l.hreflang || []).join(', '))}</td><td>${esc(l.type || '')}</td><td>${esc(l.href)}</td></tr>`));
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${esc(heading)}</title></head><body>\n`
    + `<h1>${esc(heading)}</h1>\n<p>Anchor: <a href="${esc(entry.anchor)}">${esc(entry.anchor)}</a></p>\n`
    + `<table><thead><tr><th>Link type</th><th>Title</th><th>Language</th><th>Media type</th><th>URL</th></tr></thead>\n<tbody>\n${rows.join('\n')}\n</tbody></table>\n</body></html>\n`;
}

function serialiseLinkset(doc, format, jsonLdContext, heading) {
  if (format === 'html') return { type: 'text/html; charset=utf-8', body: linksetHtml(doc, heading) };
  if (format === 'jsonld') return { type: 'application/ld+json', body: JSON.stringify({ '@context': jsonLdContext || GS1_LINKSET_CONTEXT, ...doc }, null, 2) };
  return { type: 'application/linkset+json', body: JSON.stringify(doc, null, 2) };
}

export function build(res, { resolverRoot, redirectStatus, jsonLdContext }) {
  const linksetHeader = `<${resolverRoot}${res.anchorPath}?linkType=linkset>; rel="linkset"; type="application/linkset+json"`;
  const headers = { Vary: res.vary.join(', '), Link: linksetHeader };
  // §2.10 (RS-48, RS-49): Link header to the JSON-LD context so the JSON can be read as Linked Data
  const contextHeader = jsonLdContext ? `, <${jsonLdContext}>; rel="${JSONLD_CONTEXT_REL}"; type="application/ld+json"` : '';
  const format = linksetFormat(res.headers?.accept);

  if (res.mode === 'linkset') {
    const out = serialiseLinkset(buildLinkset(res, resolverRoot), format, jsonLdContext, 'Linkset');
    return { status: 200, headers: { ...headers, Link: linksetHeader + contextHeader, 'Content-Type': out.type }, body: out.body };
  }
  if (res.choices) {
    // ADR-010 / §2.6.3 (RS-43): 300 with the links the request could not choose between
    const doc = buildLinkset({ anchorPath: res.anchorPath, links: { [res.relation]: res.choices } }, resolverRoot);
    const out = serialiseLinkset(doc, format, jsonLdContext, `Multiple choices for ${shortRel(res.relation)}`);
    const alternates = res.choices.map((l) => `<${l.href}>; rel="alternate"`
      + `${l.type ? `; type="${l.type}"` : ''}${l.hreflang?.length ? `; hreflang="${l.hreflang.join(' ')}"` : ''}`).join(', ');
    return { status: 300, headers: { ...headers, Link: `${linksetHeader}, ${alternates}`, 'Content-Type': out.type }, body: out.body };
  }
  return { status: redirectStatus, headers: { ...headers, Location: forwardQuery(res.chosen.href, res.query, res.chosen) }, body: '' };
}

export function buildError(err) {
  return {
    status: err.status || 500,
    headers: { 'Content-Type': 'application/problem+json' },
    body: JSON.stringify({ status: err.status || 500, title: err.title || 'Internal error', detail: err.message }),
  };
}

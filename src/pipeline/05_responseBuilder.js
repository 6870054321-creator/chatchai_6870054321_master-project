// Stage 5 — Response Builder
// Turns the decision into HTTP: redirect, linkset document, or a meaningful error status.
// DPP: the linkset document lists every passport-related link of the product, for apps that want to choose.

export const JSONLD_CONTEXT_REL = 'http://www.w3.org/ns/json-ld#context';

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

export function build(res, { resolverRoot, redirectStatus, jsonLdContext }) {
  const linksetHeader = `<${resolverRoot}${res.anchorPath}?linkType=linkset>; rel="linkset"; type="application/linkset+json"`;
  const headers = { Vary: res.vary.join(', '), Link: linksetHeader };

  if (res.mode === 'linkset') {
    // §2.10 (RS-48, RS-49): Link header to the JSON-LD context so the JSON can be read as Linked Data
    const contextHeader = jsonLdContext ? `, <${jsonLdContext}>; rel="${JSONLD_CONTEXT_REL}"; type="application/ld+json"` : '';
    return {
      status: 200,
      headers: { ...headers, Link: linksetHeader + contextHeader, 'Content-Type': 'application/linkset+json' },
      body: JSON.stringify(buildLinkset(res, resolverRoot), null, 2),
    };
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

// Linkset Management Layer — proof of concept (§4.2)
//
//   Read path : URI Parser → Identifier Validator → Linkset Resolver → Content Negotiator → Response Builder
//   Write path: Link Ingest API → (same parser + validator) → Linkset Store
//   Discovery : /.well-known/gs1resolver (Resolver Description File)
//
// Role for a Digital Product Passport (DPP): this layer is the entry point from the QR code on a product to its
// passport data. The passports themselves live in another system (../dpp-mockup in this project).
import { parse } from './pipeline/01_parser.js';
import { validate } from './pipeline/02_validator.js';
import { resolve } from './pipeline/03_linksetResolver.js';
import { negotiate } from './pipeline/04_contentNegotiator.js';
import { build, buildError } from './pipeline/05_responseBuilder.js';
import { handleIngest, INGEST_PREFIX } from './ingest/ingestApi.js';

export function resolverDescription(config) {
  return {
    name: 'GS1 Thailand Linkset Management Layer (PoC)',
    resolverRoot: config.resolverRoot,
    supportedPrimaryKeys: ['01'],
    linkTypeDefaultCanBeLinkset: false,
    // §2.6.3 step 2 (RS-30): context values that links in this resolver's data may be registered for
    supportedContextValuesEnumerated: config.contextValues,
    ...(config.jsonLdContext ? { jsonLdContextLocation: config.jsonLdContext } : {}),
  };
}

// §2.2 (RS-04, RS-06): GET, HEAD and OPTIONS, with CORS so browser apps on other origins can call the resolver
const METHODS = 'GET, HEAD, OPTIONS';
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Expose-Headers': 'Location, Link, Vary, Content-Type',
};
const withCors = (out) => ({ ...out, headers: { ...CORS, ...out.headers } });

// req = { method, url: URL, headers: lower-cased object, body?: string }
// returns { status, headers, body }
export function createApp({ config, store }) {
  const description = JSON.stringify(resolverDescription(config), null, 2);

  function handle(req) {
    const { method, url, headers } = req;

    if (url.pathname === INGEST_PREFIX || url.pathname.startsWith(`${INGEST_PREFIX}/`)) {
      return handleIngest(req, { config, store });
    }
    if (method === 'OPTIONS') {
      return withCors({
        status: 204, body: '',
        headers: {
          Allow: METHODS, 'Access-Control-Allow-Methods': METHODS,
          'Access-Control-Allow-Headers': headers['access-control-request-headers'] || 'Accept, Accept-Language',
          'Access-Control-Max-Age': '86400',
        },
      });
    }
    if (method !== 'GET' && method !== 'HEAD') {
      return { status: 405, headers: { Allow: METHODS }, body: '' };
    }
    if (url.pathname === '/.well-known/gs1resolver') {
      return withCors({ status: 200, headers: { 'Content-Type': 'application/json' }, body: description });
    }
    if (url.pathname === '/health') {
      const s = store.stats();
      return { status: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: 'ok', links_loaded: s.links }) };
    }
    try {
      const parsed = parse(url.pathname, url.searchParams, url.search); // 1
      const valid = validate(parsed, config);                          // 2
      const resolved = resolve({ ...valid, headers }, store);           // 3
      const negotiated = negotiate(resolved);                           // 4
      return withCors(build(negotiated, config));                       // 5
    } catch (err) {
      if (!err.status) console.error(err);
      return withCors(buildError(err));
    }
  }

  return { handle };
}

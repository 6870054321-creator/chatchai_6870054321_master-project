// Write-path adapters for N-15 / N-16. Each system has its own registration API, so the test data is the
// same but the call differs. Returns null when the target has no ingest API configured (cases are SKIP).
import { request } from './http.js';

const GS1 = (rel) => (rel.startsWith('gs1:') ? rel : `gs1:${rel}`);

export function ingestAdapter(t) {
  if (t.INGEST === 'poc') {
    // Link Ingest API of the prototype: PUT /api/v1/linksets/{key}  (README, ADR-007/008)
    const url = (key) => `${t.ORIGIN}/api/v1/linksets/${key}`;
    const auth = { Authorization: `Bearer ${t.INGEST_TOKEN}` };
    return {
      put: (key, links) => request(url(key), {
        method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ links }),
      }),
      del: (key) => request(url(key), { method: 'DELETE', headers: auth }),
    };
  }
  if (t.INGEST === 'ce') {
    // Resolver CE v3 data entry API: POST /api/new, DELETE /api/{anchor}  (data_entry_namespace.py @ bf885fd)
    const auth = { Authorization: `Bearer ${t.INGEST_TOKEN}` };
    const toDoc = (key, links) => {
      const [, gtin, ...rest] = key.split('/');
      const qualifiers = [];
      for (let i = 0; i < rest.length; i += 2) qualifiers.push({ [rest[i]]: rest[i + 1] });
      return {
        anchor: `/01/${gtin}`, itemDescription: 'conformance test', defaultLinktype: 'gs1:defaultLink',
        ...(qualifiers.length ? { qualifiers } : {}),
        links: Object.entries(links).flatMap(([rel, list]) => list.map((l) => ({
          linktype: GS1(rel), href: l.href, ...(l.title !== undefined ? { title: l.title } : {}), type: 'text/html', hreflang: ['en'],
        }))),
      };
    };
    return {
      put: (key, links) => request(`${t.ORIGIN}/api/new`, {
        method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(toDoc(key, links)),
      }),
      // CE deletes a whole anchor document (DELETE with qualifiers in the path gives 405), so the scratch
      // INGEST_GTIN must not be a GTIN with real data
      del: (key) => request(`${t.ORIGIN}/api/${key.split('/').slice(0, 2).join('/')}`, { method: 'DELETE', headers: auth }),
    };
  }
  return null;
}

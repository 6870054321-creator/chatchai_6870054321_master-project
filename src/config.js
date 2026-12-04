// Runtime configuration (all from environment variables; see README)
import { fileURLToPath } from 'node:url';

export function loadConfig(env = process.env) {
  return {
    port: Number(env.PORT || 8080),
    resolverRoot: (env.RESOLVER_ROOT || 'http://localhost:8080').replace(/\/$/, ''),
    allowedPrefixes: (env.ALLOWED_PREFIXES || '885').split(',').map((s) => s.trim()).filter(Boolean),
    redirectStatus: Number(env.REDIRECT_STATUS || 307), // ADR-002
    dataFile: env.DATA_FILE || fileURLToPath(new URL('../data/linksets.json', import.meta.url)),
    ingestToken: env.INGEST_TOKEN || '',   // empty → Link Ingest API disabled (ADR-008)
    persist: env.PERSIST === '1',          // write ingested changes back to DATA_FILE
    logRequests: env.LOG_REQUESTS !== '0', // turn off during latency measurement
    // JSON-LD context for linksets (§2.10, RS-48–RS-50); GS1's published file is the recommended one
    // ?context= values declared in /.well-known/gs1resolver (RS-30)
    contextValues: (env.CONTEXT_VALUES ?? 'retail').split(',').map((s) => s.trim()).filter(Boolean),
    jsonLdContext: env.JSONLD_CONTEXT ?? 'https://ref.gs1.org/standards/resolver/linkset-context',
  };
}

// JSON Schema check for N-07 (linkset-schema) and N-08 (description-file-schema).
// The two schemas are GS1's published files (ref.gs1.org/standards/resolver/…), saved in ../schemas/
// on 2026-12-04 so the suite runs offline. Uses ajv when it is installed (npm i -D ajv ajv-formats);
// otherwise a small built-in validator that covers every keyword the two schemas use
// (type, properties, patternProperties, additionalProperties, required, items, enum, pattern, format: uri).
import { readFileSync } from 'node:fs';

const load = (name) => JSON.parse(readFileSync(new URL(`../schemas/${name}.json`, import.meta.url), 'utf8'));
export const SCHEMAS = { linkset: load('linkset-schema'), description: load('description-file-schema') };

let ajvValidate = null;
let engine = 'built-in (draft-07 subset)';
try {
  const { default: Ajv } = await import('ajv');
  const { default: addFormats } = await import('ajv-formats');
  const ajv = new Ajv({ allErrors: true, strict: false });
  addFormats(ajv);
  const compiled = Object.fromEntries(Object.entries(SCHEMAS).map(([k, s]) => [k, ajv.compile(s)]));
  ajvValidate = (which, data) => {
    const ok = compiled[which](data);
    return ok ? [] : compiled[which].errors.map((e) => `${e.instancePath || '$'} ${e.message}`);
  };
  engine = 'ajv';
} catch { /* ajv not installed → built-in */ }

export const schemaEngine = () => engine;

const typeOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : Number.isInteger(v) ? 'integer' : typeof v);
const isUri = (s) => { try { new URL(s); return true; } catch { return false; } };

function check(schema, data, path, errors) {
  if (schema.type) {
    const t = typeOf(data);
    const ok = schema.type === t || (schema.type === 'number' && t === 'integer');
    if (!ok) { errors.push(`${path} should be ${schema.type}`); return; }
  }
  if (schema.enum && !schema.enum.includes(data)) errors.push(`${path} should be one of ${schema.enum.join(', ')}`);
  if (typeof data === 'string') {
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(data)) errors.push(`${path} does not match ${schema.pattern}`);
    if (schema.format === 'uri' && !isUri(data)) errors.push(`${path} is not a URI`);
  }
  if (Array.isArray(data) && schema.items) data.forEach((x, i) => check(schema.items, x, `${path}[${i}]`, errors));
  if (typeOf(data) === 'object') {
    for (const r of schema.required || []) if (!(r in data)) errors.push(`${path} missing required "${r}"`);
    for (const [k, v] of Object.entries(data)) {
      let matched = false;
      if (schema.properties && k in schema.properties) { matched = true; check(schema.properties[k], v, `${path}.${k}`, errors); }
      for (const [re, sub] of Object.entries(schema.patternProperties || {})) {
        if (new RegExp(re, 'u').test(k)) { matched = true; check(sub, v, `${path}["${k}"]`, errors); }
      }
      if (!matched && schema.additionalProperties === false) errors.push(`${path} has additional property "${k}"`);
    }
  }
}

// which: 'linkset' | 'description'  → array of error strings (empty = valid)
export function validateAgainst(which, data) {
  if (ajvValidate) return ajvValidate(which, data);
  const errors = [];
  check(SCHEMAS[which], data, '$', errors);
  return errors;
}

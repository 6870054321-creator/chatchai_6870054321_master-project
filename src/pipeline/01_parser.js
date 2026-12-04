// Stage 1 — URI Parser
// Splits a GS1 Digital Link URI path into primary key, key qualifiers and query parameters
// (GS1 Digital Link URI Syntax: key qualifiers live in the path, data attributes in the query string).
// A compressed URI that carries an EPC binary string (/eh… or /ex…) is decompressed first (§2.3, RS-11).
// DPP: /10 (batch) and /21 (serial) carry the passport level; without them the request is for the model level.
import { isEpcBinarySegment, decompressEpcBinary } from './epcBinary.js';

// Key qualifiers allowed after AI 01 (GTIN): any of CPV, batch/lot, serial in this order,
// or a third-party serialised extension (TPX, AI 235) on its own (RS-01, GS1 Digital Link URI Syntax).
const GTIN_QUALIFIERS = ['22', '10', '21'];
const TPX = '235';

export class ParseError extends Error {
  constructor(detail) { super(detail); this.status = 400; this.title = 'Malformed GS1 Digital Link URI'; }
}

// A primary key that is valid GS1 Digital Link syntax but not served here → 404, not 400 (§2.4, RS-18)
export class UnsupportedKeyError extends Error {
  constructor(detail) { super(detail); this.status = 404; this.title = 'Primary key not supported by this resolver'; }
}

// GS1 AI encodable character set 82 (GS1 General Specifications §7.11, Figure 7.11-1)
export const CSET82 = /^[!"%&'()*+,\-./0-9:;<=>?A-Z_a-z]+$/;

// Key qualifier value formats for GTIN (GS1 General Specifications): CPV X..20, batch/lot X..20, serial X..20, TPX X..28
export const QUALIFIER_MAX = { 22: 20, 10: 20, 21: 20, 235: 28 };

// Primary keys of GS1 Digital Link URI Syntax 1.7 with their value format (N = digits, X = CSET 82),
// used only to tell "valid but not served" (404) from "malformed" (400). Only 01 is resolved by this PoC.
const PRIMARY_KEYS = {
  '00': { n: 18 }, '01': { n: 14 }, 253: { n: 13, x: 17 }, 255: { n: 13, nmax: 25 }, 401: { x: 30 }, 402: { n: 17 },
  414: { n: 13 }, 417: { n: 13 }, 8003: { n: 14, x: 16 }, 8004: { x: 30 }, 8006: { n: 18 }, 8010: { x: 30 },
  8013: { x: 25 }, 8017: { n: 18 }, 8018: { n: 18 },
};
const SUPPORTED_PRIMARY = ['01'];

function checkPrimaryKey(ai, value) {
  const f = PRIMARY_KEYS[ai];
  if (!f) throw new ParseError(`${ai} is not a GS1 Digital Link primary key`);
  if (SUPPORTED_PRIMARY.includes(ai)) return;
  const lead = f.n ? value.slice(0, f.n) : '';
  const tail = f.n ? value.slice(f.n) : value;
  const ok = (!f.n || /^\d+$/.test(lead) && lead.length === f.n)
    && (f.x ? tail.length <= f.x && (tail === '' || CSET82.test(tail)) && (f.n || tail.length >= 1)
      : f.nmax ? /^\d*$/.test(tail) && lead.length + tail.length <= f.nmax : tail === '');
  if (!ok) throw new ParseError(`Value "${value}" is not valid for primary key AI ${ai}`);
  throw new UnsupportedKeyError(`Primary key AI ${ai} is valid but not served by this resolver (supported: ${SUPPORTED_PRIMARY.join(', ')})`);
}

// §2.4 / DL-04: key qualifier values are 1..max characters from CSET 82
function checkQualifier(ai, value) {
  const max = QUALIFIER_MAX[ai];
  if (!value || value.length > max) throw new ParseError(`AI ${ai} value must be 1–${max} characters (got ${value.length})`);
  if (!CSET82.test(value)) throw new ParseError(`AI ${ai} value contains a character outside GS1 character set 82`);
}

function decodeSegment(seg) {
  try { return decodeURIComponent(seg); } catch { throw new ParseError(`Invalid percent-encoding in "${seg}"`); }
}

export function parse(pathname, searchParams, rawQuery = '') {
  let path = pathname.replace(/\/+$/, '');
  let compressed = null;
  const only = path.split('/').filter(Boolean);
  if (only.length === 1 && isEpcBinarySegment(only[0])) {
    compressed = only[0];
    path = decompressEpcBinary(compressed);
  }

  const segments = path.split('/').filter(Boolean).map(decodeSegment);
  if (segments.length < 2 || segments.length % 2 !== 0) {
    throw new ParseError('Path must contain AI/value pairs, e.g. /01/{gtin}');
  }
  const [primaryAi, primaryValue, ...rest] = segments;
  checkPrimaryKey(primaryAi, primaryValue);

  const qualifiers = [];
  let lastIndex = -1;
  for (let i = 0; i < rest.length; i += 2) {
    const ai = rest[i];
    if (ai === TPX) {
      if (rest.length !== 2) throw new ParseError('AI 235 (TPX) cannot be combined with other key qualifiers');
      checkQualifier(ai, rest[i + 1]);
      qualifiers.push({ ai, value: rest[i + 1] });
      break;
    }
    const idx = GTIN_QUALIFIERS.indexOf(ai);
    if (idx === -1) throw new ParseError(`AI ${ai} is not a key qualifier of GTIN; data attributes belong in the query string`);
    if (idx <= lastIndex) throw new ParseError(`Key qualifier AI ${ai} is out of order (required order: 22, 10, 21)`);
    lastIndex = idx;
    checkQualifier(ai, rest[i + 1]);
    qualifiers.push({ ai, value: rest[i + 1] });
  }

  const linkType = searchParams.get('linkType');
  const context = searchParams.get('context');
  const attributes = {};
  for (const [k, v] of searchParams) {
    if (k !== 'linkType' && k !== 'context') attributes[k] = v;
  }

  return {
    primary: { ai: '01', value: primaryValue }, qualifiers, linkType, context, attributes,
    query: rawQuery.replace(/^\?/, ''), compressed,
  };
}

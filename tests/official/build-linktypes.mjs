// Builds the ratified link type list ({name: {title}}) the suite expects from ref.gs1.org/voc/data/linktypes,
// from the GS1 Web Vocabulary JSON-LD (every property whose rdfs:subPropertyOf is gs1:linkType).
import { readFileSync } from 'node:fs';
const doc = JSON.parse(readFileSync(process.argv[2], 'utf8').replace(/^﻿/, ''));
const ids = (x) => (x == null ? [] : (Array.isArray(x) ? x : [x]).map((i) => (typeof i === 'object' ? i['@id'] : i)));
const out = {};
for (const n of doc['@graph']) {
  if (!ids(n['rdfs:subPropertyOf']).includes('gs1:linkType')) continue;
  let lab = n['rdfs:label']; if (Array.isArray(lab)) lab = lab.find((l) => l['@language'] === 'en') || lab[0];
  out[n['@id'].split(':')[1]] = { title: typeof lab === 'object' ? lab['@value'] : lab };
}
process.stdout.write(JSON.stringify(out, null, 1));

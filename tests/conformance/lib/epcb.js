// Test-side ENCODER for EPC binary compressed GS1 Digital Link URIs
// (GS1 Digital Link URI: Compression Technical Standard for EPC binary strings 1.0.0, Jul 2025).
// Kept separate from the resolver's decoder (src/pipeline/epcBinary.js) so the test does not
// check the decoder against itself. Covers SGTIN-96 (header 0x30), which is what the test needs.
//
//   eh + lower-case hex of the EPC binary string        (option A)
//   ex + base64url (RFC 4648 §5, no padding)            (option B)
//
// Reference vector from the standard (§4.2): urn:epc:id:sgtin:9528765.012345.123456789123
//   → https://example.com/eh30164596f40c0e5cbe991a83 = https://example.com/exMBZFlvQMDly-mRqD

// TDS SGTIN partition table: partition → [company prefix bits, digits, item reference bits, digits]
const PARTITION = [[40, 12, 4, 1], [37, 11, 7, 2], [34, 10, 10, 3], [30, 9, 14, 4], [27, 8, 17, 5], [24, 7, 20, 6], [20, 6, 24, 7]];
const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const bits = (value, width) => BigInt(value).toString(2).padStart(width, '0');

// gtin14: 14 digits; gcpLength: digits of the GS1 Company Prefix (6–12); serial: numeric, no leading zero, < 2^38
export function sgtin96Bits(gtin14, gcpLength, serial, filter = 0) {
  const p = PARTITION.findIndex((row) => row[1] === gcpLength);
  if (p < 0) throw new Error(`no SGTIN partition for a ${gcpLength}-digit company prefix`);
  if (!/^[1-9]\d*$|^0$/.test(serial) || BigInt(serial) >= 2n ** 38n) throw new Error('SGTIN-96 serial must be numeric, no leading zero, < 2^38');
  const [cpBits, cpDigits, irBits] = PARTITION[p];
  const companyPrefix = gtin14.slice(1, 1 + cpDigits);
  const itemRef = gtin14[0] + gtin14.slice(1 + cpDigits, 13); // indicator digit first, check digit dropped
  return '00110000' + bits(filter, 3) + bits(p, 3) + bits(companyPrefix, cpBits) + bits(itemRef, irBits) + bits(serial, 38);
}

export function toEh(bitString) {
  let out = '';
  for (let i = 0; i < bitString.length; i += 4) out += parseInt(bitString.slice(i, i + 4).padEnd(4, '0'), 2).toString(16);
  return `eh${out}`;
}

export function toEx(bitString) {
  let out = '';
  for (let i = 0; i < bitString.length; i += 6) out += B64URL[parseInt(bitString.slice(i, i + 6).padEnd(6, '0'), 2)];
  return `ex${out}`;
}

// Self-check against the standard's worked example; the runner calls this before using the encoder.
export function selfTest() {
  const b = sgtin96Bits('09528765123457', 7, '123456789123');
  return toEh(b) === 'eh30164596f40c0e5cbe991a83' && toEx(b) === 'exMBZFlvQMDly-mRqD';
}

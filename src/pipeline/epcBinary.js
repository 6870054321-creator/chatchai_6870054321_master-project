// EPC binary decompression (GS1-Conformant Resolver 1.2.1 §2.3, SHALL; RS-11 / RS-13)
// Format: GS1 Digital Link URI: Compression Technical Standard for EPC binary strings 1.0.0 (Jul 2025)
//   /eh<lower-case hex>   option A, 4 bits per character
//   /ex<base64url>        option B, 6 bits per character (RFC 4648 §5 alphabet, no padding)
// The bit string is an EPC binary encoding from the GS1 Tag Data Standard (TDS). This resolver only
// serves GTINs, so the GTIN schemes are decoded: SGTIN-96 (header 0x30) and SGTIN-198 (0x36).
// Other headers (SSCC, SGLN, … and the TDS 2.x "+" schemes such as SGTIN+ 0xF7) give 400 with a reason.
import { checkDigit } from './02_validator.js';

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
// TDS SGTIN partition table: partition → [company prefix bits, digits, item reference bits, digits]
const PARTITION = [[40, 12, 4, 1], [37, 11, 7, 2], [34, 10, 10, 3], [30, 9, 14, 4], [27, 8, 17, 5], [24, 7, 20, 6], [20, 6, 24, 7]];

export class EpcError extends Error {
  constructor(detail) { super(detail); this.status = 400; this.title = 'Cannot decompress EPC binary string'; }
}

export const isEpcBinarySegment = (s) => /^e[hx][A-Za-z0-9_-]+$/.test(s);

function toBits(segment) {
  const body = segment.slice(2);
  if (segment.startsWith('eh')) {
    if (!/^[0-9a-f]+$/.test(body)) throw new EpcError('eh… must be followed by lower-case hexadecimal');
    return [...body].map((c) => parseInt(c, 16).toString(2).padStart(4, '0')).join('');
  }
  return [...body].map((c) => {
    const v = B64URL.indexOf(c);
    if (v < 0) throw new EpcError('ex… must be followed by base64url characters');
    return v.toString(2).padStart(6, '0');
  }).join('');
}

const num = (bits) => BigInt(`0b${bits || '0'}`);

function sgtinGtin(bits) {
  const partition = Number(num(bits.slice(11, 14)));
  if (!PARTITION[partition]) throw new EpcError(`invalid SGTIN partition value ${partition}`);
  const [cpBits, cpDigits, irBits, irDigits] = PARTITION[partition];
  const cp = num(bits.slice(14, 14 + cpBits)).toString().padStart(cpDigits, '0');
  const ir = num(bits.slice(14 + cpBits, 14 + cpBits + irBits)).toString().padStart(irDigits, '0');
  if (cp.length > cpDigits || ir.length > irDigits) throw new EpcError('company prefix or item reference out of range');
  const body = ir[0] + cp + ir.slice(1); // indicator digit, company prefix, item reference
  return body + checkDigit(body);
}

// Returns the uncompressed path, e.g. "/01/09528765123457/21/123456789123"
export function decompressEpcBinary(segment) {
  const bits = toBits(segment);
  const header = bits.slice(0, 8);
  if (header === '00110000') {                       // SGTIN-96
    if (bits.length < 96) throw new EpcError('SGTIN-96 needs 96 bits');
    const serial = num(bits.slice(58, 96)).toString();
    return `/01/${sgtinGtin(bits)}/21/${serial}`;
  }
  if (header === '00110110') {                       // SGTIN-198
    if (bits.length < 198) throw new EpcError('SGTIN-198 needs 198 bits');
    let serial = '';
    for (let i = 58; i + 7 <= 198; i += 7) {
      const code = Number(num(bits.slice(i, i + 7)));
      if (code === 0) break;
      serial += String.fromCharCode(code);
    }
    if (!serial) throw new EpcError('empty serial number');
    return `/01/${sgtinGtin(bits)}/21/${encodeURIComponent(serial)}`;
  }
  throw new EpcError(`EPC header 0x${parseInt(header, 2).toString(16).padStart(2, '0')} is not supported (this resolver decodes SGTIN-96 and SGTIN-198)`);
}

// Grocery barcodes (INV-3): EAN-13, EAN-8, UPC-A and UPC-E, put in one form so the same product always has the
// same key. Open Food Facts files US products as 13 digits (UPC-A with a leading 0), so that's the form used here.

/** GS1 check digit for the digits before it. */
function checkDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const d = Number(body[body.length - 1 - i]);
    sum += i % 2 === 0 ? d * 3 : d;
  }
  return (10 - (sum % 10)) % 10;
}

const valid = (code: string) => checkDigit(code.slice(0, -1)) === Number(code[code.length - 1]);

/** UPC-E (8 digits, number system 0 or 1) written out in full as UPC-A. */
function expandUpcE(e: string): string {
  const ns = e[0]!, d = e.slice(1, 7), check = e[7]!;
  const last = d[5]!;
  const body = last <= '2' ? `${d[0]}${d[1]}${last}0000${d[2]}${d[3]}${d[4]}`
    : last === '3' ? `${d[0]}${d[1]}${d[2]}00000${d[3]}${d[4]}`
    : last === '4' ? `${d[0]}${d[1]}${d[2]}${d[3]}00000${d[4]}`
    : `${d[0]}${d[1]}${d[2]}${d[3]}${d[4]}0000${last}`;
  return `${ns}${body}${check}`;
}

/**
 * The barcode's digits in their stored form, or undefined if they aren't a valid grocery barcode (a misread, or a
 * typo). UPC-A becomes 13 digits; UPC-E is expanded first. EAN-8 stays 8 digits. Eight digits typed by hand are
 * read as EAN-8 when they check out as one, else as UPC-E; a scanner says which it saw (`upcE`).
 */
export function normalizeBarcode(raw: string, upcE = false): string | undefined {
  const digits = raw.replace(/[\s-]/g, '');
  if (!/^\d+$/.test(digits)) return undefined;
  if (digits.length === 13) return valid(digits) ? digits : undefined;
  if (digits.length === 12) return valid(digits) ? `0${digits}` : undefined;
  if (digits.length === 8) {
    if (!upcE && valid(digits)) return digits;              // EAN-8
    if (digits[0] === '0' || digits[0] === '1') {
      const upcA = expandUpcE(digits);
      return valid(upcA) ? `0${upcA}` : undefined;
    }
  }
  return undefined;
}

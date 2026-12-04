import { describe, expect, it } from 'vitest';
import { normalizeBarcode } from './barcode';

describe('barcodes', () => {
  it('keeps a valid EAN-13 and refuses one with a wrong check digit', () => {
    expect(normalizeBarcode('3017624010701')).toBe('3017624010701');
    expect(normalizeBarcode('3017624010702')).toBeUndefined();
  });

  it('writes UPC-A as 13 digits, the way Open Food Facts files it', () => {
    expect(normalizeBarcode('078742351865')).toBe('0078742351865');
    expect(normalizeBarcode(' 0 78742 35186 5 ')).toBe('0078742351865');
  });

  it('expands UPC-E to the full code', () => {
    // UPC-E 04252614 is UPC-A 042100005264
    expect(normalizeBarcode('04252614', true)).toBe('0042100005264');
    expect(normalizeBarcode('04252614')).toBe('0042100005264');   // not a valid EAN-8, so read as UPC-E
  });

  it('keeps EAN-8', () => {
    expect(normalizeBarcode('96385074')).toBe('96385074');
  });

  it('refuses anything that is not a grocery barcode', () => {
    for (const bad of ['', 'abc', '12345', '0123456789', '96385075']) expect(normalizeBarcode(bad), bad).toBeUndefined();
  });
});

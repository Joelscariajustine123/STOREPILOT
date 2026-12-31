import { describe, expect, it } from 'vitest';
import { purchaseLine, sumDecimals, toPaise } from '../../src/common/money/invoice-math.js';
import { isoDate } from '../../src/common/validation/dates.js';

describe('invoice maths', () => {
  it('rounds half up to paise', () => {
    expect(toPaise('10.005').toFixed(2)).toBe('10.01');
    expect(toPaise('10.004').toFixed(2)).toBe('10.00');
  });

  it('applies GST after the discount and rounds the tax to paise', () => {
    // 3 x 33.33 = 99.99; discount 0; GST 5% of 99.99 = 4.9995 -> 5.00
    const line = purchaseLine({ quantity: '3', unitCost: '33.33', discount: '0', gstRate: '5' });
    expect(line.gross.toFixed(2)).toBe('99.99');
    expect(line.taxAmount.toFixed(2)).toBe('5.00');
    expect(line.lineTotal.toFixed(2)).toBe('104.99');
  });

  it('sums line values exactly without float drift', () => {
    const total = sumDecimals([purchaseLine({ quantity: '1', unitCost: '0.10', discount: '0', gstRate: '0' }).lineTotal, purchaseLine({ quantity: '1', unitCost: '0.20', discount: '0', gstRate: '0' }).lineTotal]);
    expect(total.toFixed(2)).toBe('0.30');
  });
});

describe('isoDate', () => {
  it('accepts real calendar dates', () => {
    expect(isoDate.safeParse('2028-02-29').success).toBe(true);
  });

  it('rejects impossible dates and bad formats', () => {
    expect(isoDate.safeParse('2026-02-30').success).toBe(false);
    expect(isoDate.safeParse('2026-13-01').success).toBe(false);
    expect(isoDate.safeParse('01/02/2026').success).toBe(false);
  });
});

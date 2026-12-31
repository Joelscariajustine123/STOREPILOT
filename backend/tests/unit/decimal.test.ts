import { describe, expect, it } from 'vitest';
import { compareMoney, gstRateAmount, moneyAmount, quantityAmount, signedQuantity } from '../../src/common/validation/decimal.js';

describe('decimal validation', () => {
  it('accepts money with up to two decimals and normalises numbers to strings', () => {
    expect(moneyAmount.parse('12.5')).toBe('12.5');
    expect(moneyAmount.parse(1250)).toBe('1250');
    expect(moneyAmount.parse(' 99.99 ')).toBe('99.99');
  });

  it('rejects negative money, extra precision and non-numeric text', () => {
    expect(() => moneyAmount.parse('-1')).toThrow();
    expect(() => moneyAmount.parse('1.999')).toThrow();
    expect(() => moneyAmount.parse('abc')).toThrow();
    expect(() => moneyAmount.parse(1e-7)).toThrow();
  });

  it('allows up to three decimals for quantities, and none for negatives in quantityAmount', () => {
    expect(quantityAmount.parse('2.500')).toBe('2.500');
    expect(() => quantityAmount.parse('2.5001')).toThrow();
    expect(() => quantityAmount.parse('-2')).toThrow();
  });

  it('signed quantities may be negative but never zero', () => {
    expect(signedQuantity.parse('-3.25')).toBe('-3.25');
    expect(() => signedQuantity.parse('0')).toThrow('Quantity cannot be zero');
    expect(() => signedQuantity.parse('0.000')).toThrow('Quantity cannot be zero');
  });

  it('caps GST at 28 percent', () => {
    expect(gstRateAmount.parse('18')).toBe('18');
    expect(() => gstRateAmount.parse('28.01')).toThrow('GST rate cannot exceed 28%');
  });

  it('compares money without floating-point surprises', () => {
    expect(compareMoney('0.10', '0.20')).toBeLessThan(0);
    expect(compareMoney('1.10', '1.1')).toBe(0);
    expect(compareMoney('5.00', '4.99')).toBeGreaterThan(0);
  });
});

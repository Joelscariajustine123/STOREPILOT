import { z } from 'zod';

/**
 * Money and quantities cross the API as decimal strings (e.g. "1250.50", "2.500").
 * JSON numbers are accepted and converted to their string form so that no
 * floating-point rounding happens on the way in. Database columns are Decimal.
 */
const decimalInput = z.union([z.string(), z.number()]).transform((value) => String(value).trim());

/** Non-negative money: up to 10 whole digits and 2 decimals. */
export const moneyAmount = decimalInput.pipe(
  z.string().regex(/^\d{1,10}(\.\d{1,2})?$/, 'Must be a non-negative amount with at most two decimals'),
);

/** Non-negative quantity: up to 9 whole digits and 3 decimals. */
export const quantityAmount = decimalInput.pipe(
  z.string().regex(/^\d{1,9}(\.\d{1,3})?$/, 'Must be a non-negative quantity with at most three decimals'),
);

/** Signed quantity for adjustments: non-zero, up to 3 decimals. */
export const signedQuantity = decimalInput.pipe(
  z
    .string()
    .regex(/^-?\d{1,9}(\.\d{1,3})?$/, 'Must be a quantity with at most three decimals')
    .refine((value) => Number(value) !== 0, 'Quantity cannot be zero'),
);

/** GST rate in percent (0 to 28, two decimals). */
export const gstRateAmount = decimalInput.pipe(
  z
    .string()
    .regex(/^\d{1,2}(\.\d{1,2})?$/, 'GST rate must be a percentage with at most two decimals')
    .refine((value) => Number(value) <= 28, 'GST rate cannot exceed 28%'),
);

/** Compares two decimal strings with two places of precision. */
export function compareMoney(a: string, b: string): number {
  return Math.round(Number(a) * 100) - Math.round(Number(b) * 100);
}

export const boolQuery = z.enum(['true', 'false']).transform((value) => value === 'true');

/** Money strictly greater than zero. */
export const positiveMoney = moneyAmount.refine((value) => Number(value) > 0, 'Amount must be greater than zero');

/** Quantity strictly greater than zero. */
export const positiveQuantity = quantityAmount.refine((value) => Number(value) > 0, 'Quantity must be greater than zero');

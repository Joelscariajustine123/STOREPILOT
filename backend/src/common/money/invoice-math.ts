import { Prisma } from '@prisma/client';
import { AppError } from '../errors/app-error.js';

const D = Prisma.Decimal;
/** decimal.js rounding mode ROUND_HALF_UP (value 4), used for paise rounding. */
const ROUND_HALF_UP = 4;

/** Rounds to paise, half up. All invoice arithmetic goes through this. */
export function toPaise(value: Prisma.Decimal.Value): Prisma.Decimal {
  return new D(value).toDecimalPlaces(2, ROUND_HALF_UP);
}

export interface PurchaseLineInput {
  quantity: string;
  unitCost: string;
  discount: string;
  gstRate: string;
}

export interface PurchaseLineAmounts {
  gross: Prisma.Decimal;
  discount: Prisma.Decimal;
  taxable: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
}

/**
 * Supplier invoices quote a base price and add GST on top (exclusive pricing).
 * gross = quantity x unit cost; taxable = gross - discount; tax = taxable x rate.
 */
export function purchaseLine(input: PurchaseLineInput): PurchaseLineAmounts {
  const gross = toPaise(new D(input.quantity).mul(input.unitCost));
  const discount = toPaise(input.discount);
  if (discount.gt(gross)) throw AppError.badRequest('Line discount cannot exceed the line value');
  const taxable = gross.minus(discount);
  const taxAmount = toPaise(taxable.mul(input.gstRate).div(100));
  return { gross, discount, taxable, taxAmount, lineTotal: taxable.plus(taxAmount) };
}

export function sumDecimals(values: Prisma.Decimal[]): Prisma.Decimal {
  return values.reduce((sum, v) => sum.plus(v), new D(0));
}

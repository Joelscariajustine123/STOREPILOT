import { z } from 'zod';

/** A calendar date as YYYY-MM-DD. Impossible dates such as 2026-02-30 are rejected. */
export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the YYYY-MM-DD format')
  .refine((value) => {
    // Date.parse rolls over impossible days (02-30 becomes 03-02), so round-trip the value instead.
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }, 'Not a valid calendar date');

/** Converts a validated YYYY-MM-DD string to a UTC midnight Date (for @db.Date columns). */
export function toDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

/** Inclusive date range for reports: from/to are YYYY-MM-DD, at most 366 days apart. */
export const reportRange = z
  .object({ from: isoDate, to: isoDate })
  .refine((r) => r.from <= r.to, { message: '"from" must be on or before "to"', path: ['from'] })
  .refine(
    (r) => (toDateOnly(r.to).getTime() - toDateOnly(r.from).getTime()) / 86_400_000 <= 365,
    { message: 'A report covers at most 366 days', path: ['to'] },
  );

/** Half-open UTC timestamp window for a validated inclusive date range. */
export function timestampWindow(range: { from: string; to: string }): { start: Date; end: Date } {
  return {
    start: toDateOnly(range.from),
    end: new Date(toDateOnly(range.to).getTime() + 86_400_000),
  };
}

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

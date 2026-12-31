/**
 * Pulls a suggested invoice number, date and total out of OCR text.
 *
 * These are suggestions only. Each field is null when the text does not make it clear,
 * and the user confirms every value before a purchase is recorded.
 */
export interface InvoiceSuggestion {
  invoiceNumber: string | null;
  /** YYYY-MM-DD */
  invoiceDate: string | null;
  /** Decimal string with two places, as the purchase API expects. */
  total: string | null;
  warnings: string[];
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function validDate(year: number, month: number, day: number): string | null {
  if (year < 2000 || year > 2100 || month < 1 || month > 12 || day < 1) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Finds the first date in [text]; formats: dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy, yyyy-mm-dd, dd Mon yyyy. */
export function findInvoiceDate(text: string): string | null {
  const patterns: Array<{ re: RegExp; pick: (m: RegExpMatchArray) => string | null }> = [
    { re: /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g, pick: (m) => validDate(+m[1]!, +m[2]!, +m[3]!) },
    { re: /\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})\b/g, pick: (m) => validDate(+m[3]!, +m[2]!, +m[1]!) },
    {
      re: /\b(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -,]+(\d{4})\b/g,
      pick: (m) => {
        const month = MONTHS[m[2]!.toLowerCase()];
        return month ? validDate(+m[3]!, month, +m[1]!) : null;
      },
    },
  ];
  // Prefer a date on a line labelled "date" (but not "due date").
  for (const line of text.split(/\r?\n/)) {
    if (!/\bdate\b/i.test(line) || /due\s*date/i.test(line)) continue;
    const found = firstDate(line, patterns);
    if (found) return found;
  }
  return firstDate(text, patterns);
}

function firstDate(text: string, patterns: Array<{ re: RegExp; pick: (m: RegExpMatchArray) => string | null }>): string | null {
  for (const { re, pick } of patterns) {
    for (const m of text.matchAll(re)) {
      const d = pick(m);
      if (d) return d;
    }
  }
  return null;
}

/** Finds an invoice number on a line labelled invoice / bill number. */
export function findInvoiceNumber(text: string): string | null {
  const re = /\b(?:invoice|inv|bill)\s*(?:no|num|number|#)\.?\s*[:#.-]?\s*([A-Za-z0-9][A-Za-z0-9\/-]{1,39})/i;
  const m = re.exec(text);
  if (!m) return null;
  const value = m[1]!.replace(/[-\/]+$/, '');
  // "Invoice No. Date" with no number after it would otherwise return the word "Date".
  if (!/\d/.test(value)) return null;
  return value;
}

function money(raw: string): string | null {
  const n = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(n) || n <= 0) return null;
  return n.toFixed(2);
}

/**
 * Finds the invoice total. Labels are ranked: grand total, amount payable, net amount, total amount, then
 * a bare "total". Lines about subtotal, tax and GST are skipped, so their figures are never taken as the total.
 */
export function findInvoiceTotal(text: string): string | null {
  const ranked: RegExp[] = [
    /grand\s*total/i,
    /amount\s*(?:payable|due)/i,
    /net\s*(?:amount|payable)/i,
    /total\s*amount/i,
    /\btotal\b/i,
  ];
  const lines = text.split(/\r?\n/);
  for (const label of ranked) {
    for (const line of lines) {
      if (!label.test(line)) continue;
      if (/sub\s*total|tax|gst|cgst|sgst|igst|discount/i.test(line)) continue;
      const amounts = [...line.matchAll(/\d+(?:,\d{2,3})*(?:\.\d{1,2})?/g)].map((m) => m[0]);
      const last = amounts.at(-1);
      if (!last) continue;
      const value = money(last);
      if (value) return value;
    }
  }
  return null;
}

export function parseInvoiceText(text: string): InvoiceSuggestion {
  const invoiceNumber = findInvoiceNumber(text);
  const invoiceDate = findInvoiceDate(text);
  const total = findInvoiceTotal(text);
  const warnings: string[] = [];
  if (!invoiceNumber) warnings.push('Invoice number not found');
  if (!invoiceDate) warnings.push('Invoice date not found');
  if (!total) warnings.push('Invoice total not found');
  return { invoiceNumber, invoiceDate, total, warnings };
}

/** True when the bytes start with a PNG or JPEG signature. */
export function hasImageSignature(bytes: Buffer): boolean {
  const png = bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpeg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  return png || jpeg;
}

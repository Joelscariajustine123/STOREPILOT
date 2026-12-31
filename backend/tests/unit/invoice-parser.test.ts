import { describe, expect, it } from 'vitest';
import { parseInvoiceText, hasImageSignature } from '../../src/modules/ocr/invoice-parser.js';
import { OcrUnavailableError, TesseractEngine } from '../../src/modules/ocr/ocr.engine.js';

const SAMPLE_TEXT = `Sri Balaji Wholesale Traders
GSTIN 29ABCDE1234F1Z5
Invoice No: SBW/2026/0457
Date: 14/03/2026
Item Qty Rate Amount
Basmati rice 5kg 10 540.00 5400.00
Sub total 5400.00
CGST 2.5% 135.00
SGST 2.5% 135.00
Grand Total 5670.00`;

describe('parseInvoiceText', () => {
  it('reads number, date and grand total from a typical supplier invoice', () => {
    expect(parseInvoiceText(SAMPLE_TEXT)).toEqual({
      invoiceNumber: 'SBW/2026/0457',
      invoiceDate: '2026-03-14',
      total: '5670.00',
      warnings: [],
    });
  });

  it('never takes the subtotal or a tax line as the total', () => {
    const text = 'Invoice No 77\nDate 01-02-2026\nSub total 900.00\nGST 18% 162.00\nTotal 1,062.00';
    expect(parseInvoiceText(text).total).toBe('1062.00');
  });

  it('prefers grand total over a bare total label', () => {
    const text = 'Total 1000.00\nGrand Total 1180.00';
    expect(parseInvoiceText(text).total).toBe('1180.00');
  });

  it('reads Indian grouped amounts with commas', () => {
    expect(parseInvoiceText('Amount Payable 1,23,450.50').total).toBe('123450.50');
  });

  it('reads a date written with the month name', () => {
    expect(parseInvoiceText('Invoice Date: 5 Jun 2026').invoiceDate).toBe('2026-06-05');
  });

  it('ignores a due date and uses the invoice date', () => {
    const text = 'Due Date: 30/04/2026\nInvoice Date: 01/04/2026';
    expect(parseInvoiceText(text).invoiceDate).toBe('2026-04-01');
  });

  it('rejects impossible calendar dates', () => {
    expect(parseInvoiceText('Date 31/02/2026').invoiceDate).toBeNull();
  });

  it('does not return the word after an empty invoice-number label', () => {
    expect(parseInvoiceText('Invoice No. Date: 14/03/2026').invoiceNumber).toBeNull();
  });

  it('reports what it could not find', () => {
    const result = parseInvoiceText('Thank you for your business');
    expect(result.invoiceNumber).toBeNull();
    expect(result.invoiceDate).toBeNull();
    expect(result.total).toBeNull();
    expect(result.warnings).toEqual(['Invoice number not found', 'Invoice date not found', 'Invoice total not found']);
  });
});

describe('hasImageSignature', () => {
  it('accepts PNG and JPEG and rejects anything else', () => {
    expect(hasImageSignature(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]))).toBe(true);
    expect(hasImageSignature(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(true);
    expect(hasImageSignature(Buffer.from('%PDF-1.7'))).toBe(false);
    expect(hasImageSignature(Buffer.alloc(0))).toBe(false);
  });
});

describe('TesseractEngine', () => {
  it('reports a missing OCR program as unavailable rather than crashing', async () => {
    const engine = new TesseractEngine('storepilot-no-such-binary');
    await expect(engine.recognise(Buffer.from([0x89, 0x50]))).rejects.toBeInstanceOf(OcrUnavailableError);
    await expect(engine.recognise(Buffer.from([0x89, 0x50]))).rejects.toThrow(/not installed/);
  });
});

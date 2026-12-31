import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { PrismaClient } from '@prisma/client';
import { seedSystemRbac } from '../../prisma/seed.js';
import { truncateAll } from './helpers.js';
import { buildFixture, createTenant, tokenFor, type Tenant } from './fixtures.js';
import { OcrUnavailableError, TesseractEngine, type OcrEngine } from '../../src/modules/ocr/ocr.engine.js';
import { MAX_INVOICE_IMAGE_BYTES } from '../../src/modules/ocr/ocr.routes.js';
import { sampleImage } from '../fixtures/sample-image.js';

const PNG_HEADER = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
const api = '/api/v1/ocr/purchase-invoice';

const fixedText = 'Invoice No: FX-9\nDate: 02/02/2026\nGrand Total 99.50';
const fakeEngine: OcrEngine = { recognise: async () => fixedText };

const tesseractInstalled = (() => {
  try {
    execFileSync('tesseract', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const { prisma, app } = buildFixture({ ocr: fakeEngine }) as { prisma: PrismaClient; app: ReturnType<typeof buildFixture>['app'] };
let tenant: Tenant;
let manager: string;
let cashier: string;

beforeAll(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
});

beforeEach(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
  tenant = await createTenant(prisma, 'ocr-mart');
  manager = await tokenFor(app, tenant, 'manager');
  cashier = await tokenFor(app, tenant, 'cashier');
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('POST /ocr/purchase-invoice', () => {
  it('requires a signed-in user', async () => {
    const res = await request(app).post(api).set('Content-Type', 'image/png').send(PNG_HEADER);
    expect(res.status).toBe(401);
  });

  it('is limited to purchase managers', async () => {
    const res = await request(app).post(api).set('Authorization', `Bearer ${cashier}`).set('Content-Type', 'image/png').send(PNG_HEADER);
    expect(res.status).toBe(403);
  });

  it('refuses a body that is not an image', async () => {
    const res = await request(app).post(api).set('Authorization', `Bearer ${manager}`).set('Content-Type', 'application/pdf').send(Buffer.from('%PDF-1.7'));
    expect(res.status).toBe(400);
  });

  it('refuses an image type whose bytes are not PNG or JPEG', async () => {
    const res = await request(app).post(api).set('Authorization', `Bearer ${manager}`).set('Content-Type', 'image/png').send(randomBytes(64));
    expect(res.status).toBe(400);
    expect(res.body.error.message).toMatch(/not a PNG or JPEG/);
  });

  it('returns the recognised text and suggestions', async () => {
    const res = await request(app).post(api).set('Authorization', `Bearer ${manager}`).set('Content-Type', 'image/png').send(PNG_HEADER);
    expect(res.status).toBe(200);
    expect(res.body.text).toBe(fixedText);
    expect(res.body.suggestion).toEqual({ invoiceNumber: 'FX-9', invoiceDate: '2026-02-02', total: '99.50', warnings: [] });
  });

  it('does not save anything: no purchase is created from a scan', async () => {
    await request(app).post(api).set('Authorization', `Bearer ${manager}`).set('Content-Type', 'image/png').send(PNG_HEADER);
    expect(await prisma.purchase.count()).toBe(0);
  });

  it('rejects an image above the size limit', async () => {
    const big = Buffer.concat([PNG_HEADER, Buffer.alloc(MAX_INVOICE_IMAGE_BYTES)]);
    const res = await request(app).post(api).set('Authorization', `Bearer ${manager}`).set('Content-Type', 'image/png').send(big);
    expect(res.status).toBe(413);
  });

  it('answers 503 when the OCR program is not available', async () => {
    const unavailable = buildFixture({
      ocr: { recognise: async () => { throw new OcrUnavailableError('The OCR program (tesseract) is not installed'); } },
    }) as { app: ReturnType<typeof buildFixture>['app'] };
    const res = await request(unavailable.app).post(api).set('Authorization', `Bearer ${manager}`).set('Content-Type', 'image/png').send(PNG_HEADER);
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('OCR_UNAVAILABLE');
  });
});

describe.skipIf(!tesseractInstalled)('real Tesseract on a sample supplier invoice', () => {
  it('reads the invoice number, date and grand total', async () => {
    const result = await new TesseractEngine().recognise(sampleImage());
    const realApp = buildFixture({ ocr: new TesseractEngine() }).app;
    const res = await request(realApp).post(api).set('Authorization', `Bearer ${manager}`).set('Content-Type', 'image/png').send(sampleImage());
    expect(result).toMatch(/Invoice No/);
    expect(res.status).toBe(200);
    expect(res.body.suggestion).toEqual({ invoiceNumber: 'SBW/2026/0457', invoiceDate: '2026-03-14', total: '5670.00', warnings: [] });
  });
});

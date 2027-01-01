import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';
import { seedSystemRbac } from '../../prisma/seed.js';
import { truncateAll } from './helpers.js';
import { buildFixture, createTenant, tokenFor, type Tenant } from './fixtures.js';

const { prisma, app } = buildFixture() as { prisma: PrismaClient; app: Express };
const api = '/api/v1';

let tenant: Tenant;
let manager: string;
let cashier: string;
let scoped: string;
let cashierId: string;
let productId: string;

async function createProduct(extra: Record<string, unknown> = {}): Promise<string> {
  const res = await request(app)
    .post(`${api}/products`)
    .set('Authorization', `Bearer ${manager}`)
    .send({ sku: `SY-${randomUUID().slice(0, 6)}`, name: 'Rice', mrp: '130', sellingPrice: '118', purchasePrice: '90', gstRate: '18', barcodes: [], ...extra });
  expect(res.status).toBe(201);
  return res.body.product.id as string;
}

async function opening(product: string, qty: string, batchNumber?: string, expiryDate?: string) {
  const res = await request(app)
    .post(`${api}/inventory/adjustments`)
    .set('Authorization', `Bearer ${manager}`)
    .send({ branchId: tenant.mainBranchId, productId: product, type: 'OPENING', quantityDelta: qty, batchNumber, expiryDate });
  expect(res.status).toBe(201);
}

async function stockOf(product: string): Promise<string | undefined> {
  const res = await request(app).get(`${api}/inventory/stock?branchId=${tenant.mainBranchId}&q=`).set('Authorization', `Bearer ${manager}`);
  return res.body.items.find((r: { productId: string }) => r.productId === product)?.quantity;
}

function saleBody(overrides: Record<string, unknown> = {}) {
  const clientUuid = randomUUID();
  return {
    clientUuid,
    billNumber: `MAIN-${clientUuid.slice(0, 6)}`,
    branchId: tenant.mainBranchId,
    cashierId,
    customerId: null,
    deviceId: 'till-1',
    createdAt: new Date().toISOString(),
    subtotal: '200.00',
    discountTotal: '0.00',
    taxTotal: '36.00',
    roundOff: '0.00',
    grandTotal: '236.00',
    lines: [{ productId, quantity: '2.000', unitPrice: '118.00', discount: '0.00', gstRate: '18.00', taxAmount: '36.00', lineTotal: '236.00' }],
    payments: [{ method: 'CASH', amount: '236.00', reference: null }],
    ...overrides,
  };
}

function push(entries: Array<{ clientUuid: string; entityType: string; payload: unknown }>, token = cashier) {
  return request(app).post(`${api}/sync/push`).set('Authorization', `Bearer ${token}`).send({ deviceId: 'till-1', entries });
}

beforeAll(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
});

beforeEach(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
  tenant = await createTenant(prisma, 'sync-mart');
  manager = await tokenFor(app, tenant, 'manager');
  cashier = await tokenFor(app, tenant, 'cashier');
  scoped = await tokenFor(app, tenant, 'scopedManager');
  cashierId = (await prisma.user.findFirstOrThrow({ where: { email: tenant.users.cashier } })).id;
  productId = await createProduct();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('pushing sales', () => {
  it('applies a sale once: stock is deducted and a repeated push does not deduct again', async () => {
    await opening(productId, '10');
    const sale = saleBody();
    const first = await push([{ clientUuid: sale.clientUuid, entityType: 'sale', payload: sale }]);
    expect(first.body.results[0].status).toBe('SYNCED');
    expect(await stockOf(productId)).toBe('8.000');

    const again = await push([{ clientUuid: sale.clientUuid, entityType: 'sale', payload: sale }]);
    expect(again.body.results[0].status).toBe('SYNCED');
    expect(await stockOf(productId)).toBe('8.000');
    expect(await prisma.sale.count({ where: { clientUuid: sale.clientUuid } })).toBe(1);
  });

  it('keeps the offline timestamp on the sale', async () => {
    await opening(productId, '10');
    const sale = saleBody({ createdAt: '2026-02-14T09:30:00.000Z' });
    await push([{ clientUuid: sale.clientUuid, entityType: 'sale', payload: sale }]);
    const stored = await prisma.sale.findUniqueOrThrow({ where: { clientUuid: sale.clientUuid } });
    expect(stored.createdAt.toISOString()).toBe('2026-02-14T09:30:00.000Z');
  });

  it('sends a sale that stock cannot cover to review, applies nothing, and applies it after a retry once stock arrives', async () => {
    await opening(productId, '1');
    const sale = saleBody();
    const pushed = await push([{ clientUuid: sale.clientUuid, entityType: 'sale', payload: sale }]);
    expect(pushed.body.results[0].status).toBe('REQUIRES_REVIEW');
    expect(pushed.body.results[0].error).toMatch(/Not enough/);
    expect(await stockOf(productId)).toBe('1.000');
    expect(await prisma.sale.count()).toBe(0);

    const record = await prisma.syncRecord.findFirstOrThrow({ where: { clientUuid: sale.clientUuid } });
    await opening(productId, '5');
    const retry = await request(app).post(`${api}/sync/records/${record.id}/retry`).set('Authorization', `Bearer ${manager}`);
    expect(retry.status).toBe(200);
    expect(retry.body.result.status).toBe('SYNCED');
    expect(await stockOf(productId)).toBe('4.000');
  });

  it('refuses a sale whose payments do not add up to the grand total', async () => {
    await opening(productId, '10');
    const sale = saleBody({ payments: [{ method: 'CASH', amount: '200.00', reference: null }] });
    const res = await push([{ clientUuid: sale.clientUuid, entityType: 'sale', payload: sale }]);
    expect(res.body.results[0].status).toBe('REQUIRES_REVIEW');
    expect(res.body.results[0].error).toMatch(/do not add up/);
    expect(await stockOf(productId)).toBe('10.000');
  });

  it('refuses a sale that is recorded under another cashier', async () => {
    await opening(productId, '10');
    const managerId = (await prisma.user.findFirstOrThrow({ where: { email: tenant.users.manager } })).id;
    const sale = saleBody({ cashierId: managerId });
    const res = await push([{ clientUuid: sale.clientUuid, entityType: 'sale', payload: sale }]);
    expect(res.body.results[0].status).toBe('FAILED');
  });

  it('refuses a credit sale that would take the customer over their limit, and records one within it', async () => {
    await opening(productId, '10');
    const customer = await prisma.customer.create({ data: { businessId: tenant.businessId, name: 'Meera', creditLimit: '200' } });

    const over = saleBody({ customerId: customer.id, payments: [{ method: 'CREDIT', amount: '236.00', reference: null }] });
    const rejected = await push([{ clientUuid: over.clientUuid, entityType: 'sale', payload: over }]);
    expect(rejected.body.results[0].status).toBe('REQUIRES_REVIEW');
    expect(rejected.body.results[0].error).toMatch(/credit limit/);

    const within = saleBody({ customerId: customer.id, payments: [{ method: 'CREDIT', amount: '150.00', reference: null }], grandTotal: '150.00', subtotal: '150.00', taxTotal: '36.00', lineTotal: '150.00' });
    // Lines must match the payments, so keep one line whose tax equals the tax total.
    within.lines = [{ productId, quantity: '1.000', unitPrice: '150.00', discount: '0.00', gstRate: '18.00', taxAmount: '22.88', lineTotal: '150.00' }];
    within.taxTotal = '22.88';
    within.subtotal = '150.00';
    const accepted = await push([{ clientUuid: within.clientUuid, entityType: 'sale', payload: within }]);
    expect(accepted.body.results[0].status).toBe('SYNCED');

    const ledger = await prisma.customerLedger.findFirstOrThrow({ where: { customerId: customer.id } });
    expect(ledger.type).toBe('CREDIT_SALE');
    expect(ledger.balanceAfter.toFixed(2)).toBe('150.00');
  });

  it('takes batch-tracked stock earliest-expiry first and splits the line across batches', async () => {
    const batched = await createProduct({ trackBatches: true, sku: `BT-${randomUUID().slice(0, 6)}` });
    await opening(batched, '3', 'B-OLD', '2026-06-01');
    await opening(batched, '3', 'B-NEW', '2027-01-01');

    const sale = saleBody({
      lines: [{ productId: batched, quantity: '4.000', unitPrice: '118.00', discount: '0.00', gstRate: '18.00', taxAmount: '57.36', lineTotal: '472.00' }],
      subtotal: '400.00',
      taxTotal: '57.36',
      grandTotal: '472.00',
      payments: [{ method: 'CASH', amount: '472.00', reference: null }],
    });
    const res = await push([{ clientUuid: sale.clientUuid, entityType: 'sale', payload: sale }]);
    expect(res.body.results[0].status).toBe('SYNCED');

    const items = await prisma.saleItem.findMany({ where: { sale: { clientUuid: sale.clientUuid } }, include: { batch: true }, orderBy: { quantity: 'desc' } });
    expect(items.map((i) => [i.batch?.batchNumber, i.quantity.toFixed(3)])).toEqual([
      ['B-OLD', '3.000'],
      ['B-NEW', '1.000'],
    ]);
    // Split line totals still add up to the original line total
    expect(items.reduce((s, i) => s + Number(i.lineTotal), 0)).toBeCloseTo(472, 2);
    const left = await prisma.batch.findFirstOrThrow({ where: { productId: batched, batchNumber: 'B-NEW' } });
    expect(left.quantity.toFixed(3)).toBe('2.000');
  });
});

describe('pushing stock changes and permissions', () => {
  it('a manager can push a stock adjustment; a cashier cannot (FAILED)', async () => {
    await opening(productId, '5');
    const entry = (clientUuid: string) => ({
      clientUuid,
      entityType: 'stock_adjustment',
      payload: { clientUuid, productId, branchId: tenant.mainBranchId, type: 'DAMAGE', quantityDelta: '-1.000', createdAt: new Date().toISOString() },
    });
    const byCashier = await push([entry(randomUUID())], cashier);
    expect(byCashier.body.results[0].status).toBe('FAILED');

    const byManager = await push([entry(randomUUID())], manager);
    expect(byManager.body.results[0].status).toBe('SYNCED');
    expect(await stockOf(productId)).toBe('4.000');
  });

  it('refuses an entry for another branch when the till account is branch-scoped', async () => {
    const sale = saleBody({ branchId: tenant.otherBranchId });
    const res = await push([{ clientUuid: sale.clientUuid, entityType: 'sale', payload: sale }], scoped);
    expect(res.body.results[0].status).toBe('FAILED');
  });

  it('a malformed payload goes to review with the field named', async () => {
    const clientUuid = randomUUID();
    const res = await push([{ clientUuid, entityType: 'sale', payload: { clientUuid, grandTotal: 'abc' } }]);
    expect(res.body.results[0].status).toBe('REQUIRES_REVIEW');
    expect(res.body.results[0].error).toMatch(/Invalid sale payload/);
  });

  it('dismissing a record that needs review stops it, and only review records can be dismissed or retried', async () => {
    const sale = saleBody();
    await push([{ clientUuid: sale.clientUuid, entityType: 'sale', payload: sale }]);
    const record = await prisma.syncRecord.findFirstOrThrow({ where: { clientUuid: sale.clientUuid } });

    const dismissed = await request(app)
      .post(`${api}/sync/records/${record.id}/dismiss`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ reason: 'duplicate of bill 12' });
    expect(dismissed.status).toBe(200);
    expect(dismissed.body.record.status).toBe('FAILED');

    const retry = await request(app).post(`${api}/sync/records/${record.id}/retry`).set('Authorization', `Bearer ${manager}`);
    expect(retry.status).toBe(409);
  });

  it('only sync managers can list sync records', async () => {
    expect((await request(app).get(`${api}/sync/records`).set('Authorization', `Bearer ${cashier}`)).status).toBe(403);
    expect((await request(app).get(`${api}/sync/records`).set('Authorization', `Bearer ${manager}`)).status).toBe(200);
  });
});

describe('pulling the catalogue', () => {
  it('pages products by cursor without skipping or repeating, and includes barcodes and MRP', async () => {
    const ids = [productId];
    ids.push(await createProduct({ barcodes: ['BC-PULL-1'] }));
    ids.push(await createProduct());

    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const res = await request(app)
        .get(`${api}/sync/products?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`)
        .set('Authorization', `Bearer ${cashier}`);
      expect(res.status).toBe(200);
      seen.push(...res.body.items.map((p: { id: string }) => p.id));
      pages += 1;
      cursor = res.body.hasMore ? res.body.nextCursor : undefined;
    } while (cursor && pages < 10);

    expect(new Set(seen)).toEqual(new Set(ids));
    expect(seen).toHaveLength(ids.length);

    const all = await request(app).get(`${api}/sync/products?limit=50`).set('Authorization', `Bearer ${cashier}`);
    const withBarcode = all.body.items.find((p: { barcodes: string[] }) => p.barcodes.includes('BC-PULL-1'));
    expect(withBarcode).toBeDefined();
    expect(withBarcode.mrp).toBe('130.00');
    expect(withBarcode.sellingPrice).toBe('118.00');
    expect(Array.isArray(withBarcode.stock)).toBe(true);
    expect(withBarcode).toHaveProperty('brandName');
  });

  it('pulls customers with their outstanding balance', async () => {
    const customer = await prisma.customer.create({ data: { businessId: tenant.businessId, name: 'Kiran', creditLimit: '500' } });
    await prisma.customerLedger.create({ data: { customerId: customer.id, type: 'CREDIT_SALE', amount: '120', balanceAfter: '120' } });
    const res = await request(app).get(`${api}/sync/customers?limit=50`).set('Authorization', `Bearer ${cashier}`);
    const row = res.body.items.find((c: { id: string }) => c.id === customer.id);
    expect(row).toMatchObject({ name: 'Kiran', creditLimit: '500.00', outstanding: '120.00' });
  });
});

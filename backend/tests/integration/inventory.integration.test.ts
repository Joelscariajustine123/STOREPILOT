import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';
import { seedSystemRbac } from '../../prisma/seed.js';
import { truncateAll } from './helpers.js';
import { buildFixture, createTenant, tokenFor, type Tenant } from './fixtures.js';

const { prisma, app } = buildFixture() as { prisma: PrismaClient; app: Express };
const api = '/api/v1';
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

let tenant: Tenant;
let manager: string;
let scoped: string;
let cashier: string;

async function createProduct(overrides: Record<string, unknown> = {}): Promise<string> {
  const res = await request(app)
    .post(`${api}/products`)
    .set('Authorization', `Bearer ${manager}`)
    .send({ sku: `SKU-${Math.random().toString(36).slice(2, 8)}`, name: 'Item', mrp: '20', sellingPrice: '18', barcodes: [], ...overrides });
  expect(res.status).toBe(201);
  return res.body.product.id as string;
}

function adjust(body: Record<string, unknown>, token = manager) {
  return request(app).post(`${api}/inventory/adjustments`).set('Authorization', `Bearer ${token}`).send(body);
}

async function stockOf(productId: string, token = manager, branchId = tenant.mainBranchId) {
  const res = await request(app).get(`${api}/inventory/stock?branchId=${branchId}&q=`).set('Authorization', `Bearer ${token}`);
  return res.body.items.find((row: { productId: string }) => row.productId === productId);
}

beforeAll(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
});

beforeEach(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
  tenant = await createTenant(prisma, 'stock-mart');
  manager = await tokenFor(app, tenant, 'manager');
  scoped = await tokenFor(app, tenant, 'scopedManager');
  cashier = await tokenFor(app, tenant, 'cashier');
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('stock adjustments', () => {
  it('records opening stock and reports the new quantity', async () => {
    const productId = await createProduct();
    const res = await adjust({ branchId: tenant.mainBranchId, productId, type: 'OPENING', quantityDelta: '10' });
    expect(res.status).toBe(201);
    expect(res.body.movement.quantity).toBe('10.000');
    expect((await stockOf(productId))?.quantity).toBe('10.000');
  });

  it('refuses damage that would take stock below zero and leaves the quantity unchanged', async () => {
    const productId = await createProduct();
    await adjust({ branchId: tenant.mainBranchId, productId, type: 'OPENING', quantityDelta: '7' });

    const res = await adjust({ branchId: tenant.mainBranchId, productId, type: 'DAMAGE', quantityDelta: '-8' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect((await stockOf(productId))?.quantity).toBe('7.000');
  });

  it('serialises concurrent reductions: two requests for 6 against 7 leave exactly one success', async () => {
    const productId = await createProduct();
    await adjust({ branchId: tenant.mainBranchId, productId, type: 'OPENING', quantityDelta: '7' });

    const results = await Promise.all([
      adjust({ branchId: tenant.mainBranchId, productId, type: 'DAMAGE', quantityDelta: '-6' }),
      adjust({ branchId: tenant.mainBranchId, productId, type: 'DAMAGE', quantityDelta: '-6' }),
    ]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 409]);
    expect((await stockOf(productId))?.quantity).toBe('1.000');
  });

  it('enforces the sign rules for each adjustment type', async () => {
    const productId = await createProduct();
    const damageUp = await adjust({ branchId: tenant.mainBranchId, productId, type: 'DAMAGE', quantityDelta: '2' });
    expect(damageUp.status).toBe(400);
    const openingDown = await adjust({ branchId: tenant.mainBranchId, productId, type: 'OPENING', quantityDelta: '-2' });
    expect(openingDown.status).toBe(400);
  });

  it('lets a count adjustment reduce stock exactly to zero', async () => {
    const productId = await createProduct();
    await adjust({ branchId: tenant.mainBranchId, productId, type: 'OPENING', quantityDelta: '3' });
    const res = await adjust({ branchId: tenant.mainBranchId, productId, type: 'ADJUSTMENT', quantityDelta: '-3', note: 'count' });
    expect(res.status).toBe(201);
    expect((await stockOf(productId))?.quantity).toBe('0.000');
  });

  it('writes a movement ledger entry for each change, newest first', async () => {
    const productId = await createProduct();
    await adjust({ branchId: tenant.mainBranchId, productId, type: 'OPENING', quantityDelta: '5' });
    await adjust({ branchId: tenant.mainBranchId, productId, type: 'DAMAGE', quantityDelta: '-1', note: 'broken' });

    const res = await request(app).get(`${api}/inventory/movements?branchId=${tenant.mainBranchId}&productId=${productId}`).set('Authorization', `Bearer ${manager}`);
    expect(res.body.total).toBe(2);
    expect(res.body.items.map((m: { type: string }) => m.type)).toEqual(['DAMAGE', 'OPENING']);
    expect(res.body.items[0]).toMatchObject({ quantityDelta: '-1.000', note: 'broken' });
  });

  it('forbids a cashier from adjusting stock but lets them read it', async () => {
    const productId = await createProduct();
    const denied = await adjust({ branchId: tenant.mainBranchId, productId, type: 'OPENING', quantityDelta: '1' }, cashier);
    expect(denied.status).toBe(403);
    const read = await request(app).get(`${api}/inventory/stock?branchId=${tenant.mainBranchId}`).set('Authorization', `Bearer ${cashier}`);
    expect(read.status).toBe(200);
  });
});

describe('branch scope', () => {
  it('a branch-scoped manager defaults to their own branch and cannot act on another', async () => {
    const productId = await createProduct();
    const implicit = await adjust({ productId, type: 'OPENING', quantityDelta: '4' }, scoped);
    expect(implicit.status).toBe(201);
    expect(implicit.body.movement.branchId).toBe(tenant.mainBranchId);

    const elsewhere = await adjust({ branchId: tenant.otherBranchId, productId, type: 'OPENING', quantityDelta: '4' }, scoped);
    expect(elsewhere.status).toBe(403);
  });

  it('an unrestricted manager must name the branch', async () => {
    const productId = await createProduct();
    const res = await adjust({ productId, type: 'OPENING', quantityDelta: '4' });
    expect(res.status).toBe(400);
  });

  it('keeps stock separate per branch', async () => {
    const productId = await createProduct();
    await adjust({ branchId: tenant.mainBranchId, productId, type: 'OPENING', quantityDelta: '5' });
    await adjust({ branchId: tenant.otherBranchId, productId, type: 'OPENING', quantityDelta: '2' });
    expect((await stockOf(productId, manager, tenant.mainBranchId))?.quantity).toBe('5.000');
    expect((await stockOf(productId, manager, tenant.otherBranchId))?.quantity).toBe('2.000');
  });
});

describe('batches', () => {
  it('requires a batch number for batch-tracked products and rejects one for others', async () => {
    const tracked = await createProduct({ trackBatches: true });
    const untracked = await createProduct();
    const missing = await adjust({ branchId: tenant.mainBranchId, productId: tracked, type: 'OPENING', quantityDelta: '5' });
    expect(missing.status).toBe(400);
    const stray = await adjust({ branchId: tenant.mainBranchId, productId: untracked, type: 'OPENING', quantityDelta: '5', batchNumber: 'B1' });
    expect(stray.status).toBe(400);
  });

  it('tracks each batch separately and refuses to take more than a batch holds', async () => {
    const productId = await createProduct({ trackBatches: true });
    await adjust({ branchId: tenant.mainBranchId, productId, type: 'OPENING', quantityDelta: '5', batchNumber: 'B1', expiryDate: inDays(10) });
    await adjust({ branchId: tenant.mainBranchId, productId, type: 'OPENING', quantityDelta: '8', batchNumber: 'B2', expiryDate: inDays(200) });

    const tooMuch = await adjust({ branchId: tenant.mainBranchId, productId, type: 'DAMAGE', quantityDelta: '-6', batchNumber: 'B1' });
    expect(tooMuch.status).toBe(409);
    expect(tooMuch.body.error.code).toBe('INSUFFICIENT_BATCH_STOCK');

    const ok = await adjust({ branchId: tenant.mainBranchId, productId, type: 'DAMAGE', quantityDelta: '-5', batchNumber: 'B1' });
    expect(ok.status).toBe(201);
    expect((await stockOf(productId))?.quantity).toBe('8.000');
  });

  it('lists batches expiring within the window, soonest first', async () => {
    const productId = await createProduct({ trackBatches: true, name: 'Biscuits' });
    await adjust({ branchId: tenant.mainBranchId, productId, type: 'OPENING', quantityDelta: '4', batchNumber: 'SOON', expiryDate: inDays(10) });
    await adjust({ branchId: tenant.mainBranchId, productId, type: 'OPENING', quantityDelta: '4', batchNumber: 'LATER', expiryDate: inDays(200) });

    const res = await request(app)
      .get(`${api}/inventory/batches/expiring?branchId=${tenant.mainBranchId}&days=30`)
      .set('Authorization', `Bearer ${manager}`);
    expect(res.body.items.map((b: { batchNumber: string }) => b.batchNumber)).toEqual(['SOON']);
    expect(res.body.items[0].expired).toBe(false);
  });
});

describe('reorder levels and low stock', () => {
  it('flags items at or below their reorder level and filters to them', async () => {
    const low = await createProduct({ sku: 'LOW-1' });
    const fine = await createProduct({ sku: 'FINE-1' });
    await adjust({ branchId: tenant.mainBranchId, productId: low, type: 'OPENING', quantityDelta: '4' });
    await adjust({ branchId: tenant.mainBranchId, productId: fine, type: 'OPENING', quantityDelta: '50' });

    const set = await request(app)
      .put(`${api}/inventory/reorder-level`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ branchId: tenant.mainBranchId, productId: low, reorderLevel: '5' });
    expect(set.status).toBe(200);
    await request(app)
      .put(`${api}/inventory/reorder-level`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ branchId: tenant.mainBranchId, productId: fine, reorderLevel: '5' });

    const filtered = await request(app)
      .get(`${api}/inventory/stock?branchId=${tenant.mainBranchId}&lowStockOnly=true`)
      .set('Authorization', `Bearer ${manager}`);
    expect(filtered.body.items.map((r: { sku: string }) => r.sku)).toEqual(['LOW-1']);
    expect(filtered.body.items[0].lowStock).toBe(true);
  });

  it('an item with no reorder level is never flagged as low', async () => {
    const productId = await createProduct();
    await adjust({ branchId: tenant.mainBranchId, productId, type: 'OPENING', quantityDelta: '1' });
    const row = await stockOf(productId);
    expect(row.reorderLevel).toBe('0.000');
    expect(row.lowStock).toBe(false);
  });
});

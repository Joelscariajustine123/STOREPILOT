import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { PrismaClient } from '@prisma/client';
import { seedSystemRbac } from '../../prisma/seed.js';
import { truncateAll } from './helpers.js';
import { buildFixture, createTenant, tokenFor, type Tenant } from './fixtures.js';

const { prisma, app } = buildFixture() as { prisma: PrismaClient; app: ReturnType<typeof buildFixture>['app'] };
const api = '/api/v1';

let tenant: Tenant;
let owner: string;
let manager: string;
let scoped: string;
let cashier: string;

async function createProduct(extra: Record<string, unknown> = {}): Promise<string> {
  const res = await request(app)
    .post(`${api}/products`)
    .set('Authorization', `Bearer ${manager}`)
    .send({ sku: `TR-${randomUUID().slice(0, 6)}`, name: 'Sugar', mrp: '60', sellingPrice: '55', purchasePrice: '40', gstRate: '5', barcodes: [], ...extra });
  expect(res.status).toBe(201);
  return res.body.product.id as string;
}

async function stock(branchId: string, productId: string, quantityDelta: string, batchNumber?: string, expiryDate?: string) {
  const res = await request(app)
    .post(`${api}/inventory/adjustments`)
    .set('Authorization', `Bearer ${manager}`)
    .send({ branchId, productId, type: 'OPENING', quantityDelta, batchNumber, expiryDate });
  expect(res.status).toBe(201);
}

async function qty(branchId: string, productId: string): Promise<string> {
  const res = await request(app).get(`${api}/inventory/stock?branchId=${branchId}&q=`).set('Authorization', `Bearer ${manager}`);
  return res.body.items.find((r: { productId: string }) => r.productId === productId)?.quantity ?? '0.000';
}

function transfer(body: Record<string, unknown>, token = manager) {
  return request(app).post(`${api}/stock-transfers`).set('Authorization', `Bearer ${token}`).send(body);
}

beforeAll(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
});

beforeEach(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
  tenant = await createTenant(prisma, 'xfer-mart');
  owner = await tokenFor(app, tenant, 'owner');
  manager = await tokenFor(app, tenant, 'manager');
  scoped = await tokenFor(app, tenant, 'scopedManager');
  cashier = await tokenFor(app, tenant, 'cashier');
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('stock transfers between branches', () => {
  it('moves stock from one branch to the other with both legs recorded', async () => {
    const product = await createProduct();
    await stock(tenant.mainBranchId, product, '10');

    const res = await transfer({ fromBranchId: tenant.mainBranchId, toBranchId: tenant.otherBranchId, productId: product, quantity: '4' });
    expect(res.status).toBe(201);
    expect(res.body.transfer.quantity.toString()).toBe('4');
    expect(await qty(tenant.mainBranchId, product)).toBe('6.000');
    expect(await qty(tenant.otherBranchId, product)).toBe('4.000');

    const legs = await prisma.stockMovement.findMany({ where: { referenceType: 'StockTransfer', referenceId: res.body.transfer.id } });
    expect(legs.map((m) => [m.type, m.branchId, m.quantityDelta.toFixed(3)]).sort()).toEqual([
      ['TRANSFER_IN', tenant.otherBranchId, '4.000'],
      ['TRANSFER_OUT', tenant.mainBranchId, '-4.000'],
    ].sort());
  });

  it('refuses a transfer larger than the stock held, and moves nothing', async () => {
    const product = await createProduct();
    await stock(tenant.mainBranchId, product, '2');
    const res = await transfer({ fromBranchId: tenant.mainBranchId, toBranchId: tenant.otherBranchId, productId: product, quantity: '3' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
    expect(await qty(tenant.mainBranchId, product)).toBe('2.000');
    expect(await prisma.stockTransfer.count()).toBe(0);
  });

  it('refuses a transfer from a branch to itself', async () => {
    const product = await createProduct();
    await stock(tenant.mainBranchId, product, '5');
    const res = await transfer({ fromBranchId: tenant.mainBranchId, toBranchId: tenant.mainBranchId, productId: product, quantity: '1' });
    expect(res.status).toBe(400);
  });

  it('lets a branch account send only from its own branch', async () => {
    const product = await createProduct();
    await stock(tenant.otherBranchId, product, '5');
    const wrongWay = await transfer({ fromBranchId: tenant.otherBranchId, toBranchId: tenant.mainBranchId, productId: product, quantity: '1' }, scoped);
    expect(wrongWay.status).toBe(403);

    await stock(tenant.mainBranchId, product, '5');
    const rightWay = await transfer({ fromBranchId: tenant.mainBranchId, toBranchId: tenant.otherBranchId, productId: product, quantity: '1' }, scoped);
    expect(rightWay.status).toBe(201);
  });

  it('requires inventory:adjust', async () => {
    const product = await createProduct();
    await stock(tenant.mainBranchId, product, '5');
    const res = await transfer({ fromBranchId: tenant.mainBranchId, toBranchId: tenant.otherBranchId, productId: product, quantity: '1' }, cashier);
    expect(res.status).toBe(403);
  });

  it('does not move stock twice when the same request is sent again', async () => {
    const product = await createProduct();
    await stock(tenant.mainBranchId, product, '10');
    const clientUuid = randomUUID();
    const body = { clientUuid, fromBranchId: tenant.mainBranchId, toBranchId: tenant.otherBranchId, productId: product, quantity: '3' };

    const first = await transfer(body);
    const again = await transfer(body);
    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(again.body.transfer.id).toBe(first.body.transfer.id);
    expect(await qty(tenant.mainBranchId, product)).toBe('7.000');
    expect(await qty(tenant.otherBranchId, product)).toBe('3.000');
  });

  it('sends batch-tracked stock earliest-expiry first and keeps batch and expiry at the destination', async () => {
    const product = await createProduct({ trackBatches: true });
    await stock(tenant.mainBranchId, product, '3', 'LATE', '2027-06-01');
    await stock(tenant.mainBranchId, product, '3', 'SOON', '2026-07-01');

    const res = await transfer({ fromBranchId: tenant.mainBranchId, toBranchId: tenant.otherBranchId, productId: product, quantity: '4' });
    expect(res.status).toBe(201);

    const source = await prisma.batch.findMany({ where: { branchId: tenant.mainBranchId, productId: product }, orderBy: { batchNumber: 'asc' } });
    expect(source.map((b) => [b.batchNumber, b.quantity.toFixed(3)])).toEqual([
      ['LATE', '2.000'],
      ['SOON', '0.000'],
    ]);
    const dest = await prisma.batch.findMany({ where: { branchId: tenant.otherBranchId, productId: product }, orderBy: { batchNumber: 'asc' } });
    expect(dest.map((b) => [b.batchNumber, b.quantity.toFixed(3), b.expiryDate?.toISOString().slice(0, 10)])).toEqual([
      ['LATE', '1.000', '2027-06-01'],
      ['SOON', '3.000', '2026-07-01'],
    ]);
  });

  it('refuses a transfer into a closed branch', async () => {
    const product = await createProduct();
    await stock(tenant.mainBranchId, product, '5');
    await prisma.branch.update({ where: { id: tenant.otherBranchId }, data: { status: 'INACTIVE' } });
    const res = await transfer({ fromBranchId: tenant.mainBranchId, toBranchId: tenant.otherBranchId, productId: product, quantity: '1' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('BRANCH_INACTIVE');
    expect(await qty(tenant.mainBranchId, product)).toBe('5.000');
  });

  it('handles opposite transfers at the same time without deadlock or lost stock', async () => {
    const product = await createProduct();
    await stock(tenant.mainBranchId, product, '10');
    await stock(tenant.otherBranchId, product, '10');

    const results = await Promise.all([
      transfer({ fromBranchId: tenant.mainBranchId, toBranchId: tenant.otherBranchId, productId: product, quantity: '3' }),
      transfer({ fromBranchId: tenant.otherBranchId, toBranchId: tenant.mainBranchId, productId: product, quantity: '2' }),
      transfer({ fromBranchId: tenant.mainBranchId, toBranchId: tenant.otherBranchId, productId: product, quantity: '1' }),
    ]);
    expect(results.map((r) => r.status)).toEqual([201, 201, 201]);
    // 10 + 10 in total, moved around but never created or lost
    expect(Number(await qty(tenant.mainBranchId, product)) + Number(await qty(tenant.otherBranchId, product))).toBe(20);
    expect(await qty(tenant.mainBranchId, product)).toBe('8.000');
  });

  it('lists transfers, and a branch account sees only transfers touching its branch', async () => {
    const product = await createProduct();
    await stock(tenant.mainBranchId, product, '10');
    await transfer({ fromBranchId: tenant.mainBranchId, toBranchId: tenant.otherBranchId, productId: product, quantity: '1' });

    const all = await request(app).get(`${api}/stock-transfers`).set('Authorization', `Bearer ${manager}`);
    expect(all.body.total).toBe(1);
    expect(all.body.items[0].product.sku).toBeDefined();

    const otherOnly = await request(app).get(`${api}/stock-transfers?branchId=${tenant.otherBranchId}`).set('Authorization', `Bearer ${manager}`);
    expect(otherOnly.body.total).toBe(1);
    const unrelated = await request(app).get(`${api}/stock-transfers?branchId=${randomUUID()}`).set('Authorization', `Bearer ${manager}`);
    expect(unrelated.body.total).toBe(0);
  });
});

describe('branch management', () => {
  it('an owner opens a branch; a duplicate code is refused', async () => {
    const res = await request(app).post(`${api}/branches`).set('Authorization', `Bearer ${owner}`).send({ code: 'north-1', name: 'North', phone: '9800000002' });
    expect(res.status).toBe(201);
    expect(res.body.branch.code).toBe('NORTH-1');

    const dup = await request(app).post(`${api}/branches`).set('Authorization', `Bearer ${owner}`).send({ code: 'NORTH-1', name: 'Again' });
    expect(dup.status).toBe(409);
  });

  it('a manager cannot open or change branches', async () => {
    const create = await request(app).post(`${api}/branches`).set('Authorization', `Bearer ${manager}`).send({ code: 'X1', name: 'X' });
    expect(create.status).toBe(403);
    const patch = await request(app).patch(`${api}/branches/${tenant.mainBranchId}`).set('Authorization', `Bearer ${manager}`).send({ name: 'Renamed' });
    expect(patch.status).toBe(403);
  });

  it('a branch account sees only its own branch', async () => {
    const res = await request(app).get(`${api}/branches`).set('Authorization', `Bearer ${scoped}`);
    expect(res.body.items.map((b: { id: string }) => b.id)).toEqual([tenant.mainBranchId]);
    const other = await request(app).get(`${api}/branches/${tenant.otherBranchId}`).set('Authorization', `Bearer ${scoped}`);
    expect(other.status).toBe(404);
  });

  it('closing a branch stops stock changes there but keeps its history readable', async () => {
    const product = await createProduct();
    await stock(tenant.mainBranchId, product, '5');

    const closed = await request(app).patch(`${api}/branches/${tenant.mainBranchId}`).set('Authorization', `Bearer ${owner}`).send({ status: 'INACTIVE' });
    expect(closed.status).toBe(200);
    expect(closed.body.branch.status).toBe('INACTIVE');

    const adjust = await request(app)
      .post(`${api}/inventory/adjustments`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ branchId: tenant.mainBranchId, productId: product, type: 'ADJUSTMENT', quantityDelta: '1' });
    expect(adjust.status).toBe(409);
    expect(adjust.body.error.code).toBe('BRANCH_INACTIVE');

    expect(await qty(tenant.mainBranchId, product)).toBe('5.000');
  });

  it('the audit trail records branch changes', async () => {
    await request(app).patch(`${api}/branches/${tenant.otherBranchId}`).set('Authorization', `Bearer ${owner}`).send({ name: 'West Side' });
    const entry = await prisma.auditLog.findFirst({ where: { action: 'branch.update', entityId: tenant.otherBranchId } });
    expect(entry).not.toBeNull();
  });
});

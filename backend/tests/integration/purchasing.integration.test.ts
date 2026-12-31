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
let scoped: string;
let cashier: string;
let supplierId: string;

async function createProduct(overrides: Record<string, unknown> = {}): Promise<string> {
  const res = await request(app)
    .post(`${api}/products`)
    .set('Authorization', `Bearer ${manager}`)
    .send({ sku: `SKU-${Math.random().toString(36).slice(2, 8)}`, name: 'Item', mrp: '60', sellingPrice: '55', barcodes: [], ...overrides });
  expect(res.status).toBe(201);
  return res.body.product.id as string;
}

async function createSupplier(name = 'Fresh Farms'): Promise<string> {
  const res = await request(app).post(`${api}/suppliers`).set('Authorization', `Bearer ${manager}`).send({ name });
  expect(res.status).toBe(201);
  return res.body.supplier.id as string;
}

function purchase(body: Record<string, unknown>, token = manager) {
  return request(app).post(`${api}/purchases`).set('Authorization', `Bearer ${token}`).send(body);
}

function invoice(productId: string, extra: Record<string, unknown> = {}) {
  return {
    branchId: tenant.mainBranchId,
    supplierId,
    invoiceNumber: `INV-${Math.random().toString(36).slice(2, 8)}`,
    invoiceDate: '2026-03-01',
    items: [{ productId, quantity: '10', unitCost: '50', discount: '10', gstRate: '18', ...extra }],
  };
}

async function stockOf(productId: string, branchId = tenant.mainBranchId): Promise<string | undefined> {
  const res = await request(app).get(`${api}/inventory/stock?branchId=${branchId}&q=`).set('Authorization', `Bearer ${manager}`);
  return res.body.items.find((row: { productId: string }) => row.productId === productId)?.quantity;
}

async function payableOf(id: string): Promise<string> {
  const res = await request(app).get(`${api}/suppliers/${id}`).set('Authorization', `Bearer ${manager}`);
  return res.body.supplier.payable as string;
}

beforeAll(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
});

beforeEach(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
  tenant = await createTenant(prisma, 'buy-mart');
  manager = await tokenFor(app, tenant, 'manager');
  scoped = await tokenFor(app, tenant, 'scopedManager');
  cashier = await tokenFor(app, tenant, 'cashier');
  supplierId = await createSupplier();
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('purchase invoices', () => {
  it('computes line and invoice totals with GST added on top of the discounted value', async () => {
    const productId = await createProduct();
    const res = await purchase(invoice(productId));
    expect(res.status).toBe(201);
    // 10 x 50.00 = 500.00; less 10.00 discount = 490.00; GST 18% = 88.20; total 578.20
    expect(res.body.purchase.status).toBe('ORDERED');
    expect(res.body.purchase.subtotal).toBe('500.00');
    expect(res.body.purchase.discountTotal).toBe('10.00');
    expect(res.body.purchase.taxTotal).toBe('88.20');
    expect(res.body.purchase.grandTotal).toBe('578.20');
    expect(res.body.purchase.items[0].lineTotal).toBe('578.20');
  });

  it('rejects a discount larger than the line value', async () => {
    const productId = await createProduct();
    const res = await purchase(invoice(productId, { discount: '600' }));
    expect(res.status).toBe(400);
  });

  it('refuses a duplicate invoice number from the same supplier', async () => {
    const productId = await createProduct();
    const body = invoice(productId, { invoiceNumber: undefined });
    body.invoiceNumber = 'INV-DUP';
    expect((await purchase(body)).status).toBe(201);
    expect((await purchase(body)).status).toBe(409);
  });

  it('returns the same purchase when the same client UUID is sent twice', async () => {
    const productId = await createProduct();
    const clientUuid = '6f1c2e0a-1b2c-4d3e-8f90-a1b2c3d4e5f6';
    const first = await purchase({ ...invoice(productId), clientUuid });
    const second = await purchase({ ...invoice(productId), clientUuid });
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.purchase.id).toBe(first.body.purchase.id);
  });

  it('requires a batch number for batch-tracked products', async () => {
    const productId = await createProduct({ trackBatches: true });
    const res = await purchase(invoice(productId));
    expect(res.status).toBe(400);
  });

  it('does not change stock or payable until the goods are received', async () => {
    const productId = await createProduct();
    await purchase(invoice(productId));
    expect(await stockOf(productId)).toBeUndefined();
    expect(await payableOf(supplierId)).toBe('0.00');
  });
});

describe('receiving and cancelling', () => {
  it('receiving posts stock, a PURCHASE movement, and makes the invoice payable', async () => {
    const productId = await createProduct();
    const created = await purchase(invoice(productId));
    const id = created.body.purchase.id as string;

    const received = await request(app).post(`${api}/purchases/${id}/receive`).set('Authorization', `Bearer ${manager}`);
    expect(received.status).toBe(200);
    expect(received.body.purchase.status).toBe('RECEIVED');
    expect(await stockOf(productId)).toBe('10.000');
    expect(await payableOf(supplierId)).toBe('578.20');

    const movements = await prisma.stockMovement.findMany({ where: { productId } });
    expect(movements).toHaveLength(1);
    expect(movements[0]?.type).toBe('PURCHASE');
    expect(movements[0]?.referenceType).toBe('Purchase');
  });

  it('creates batches with their expiry when a batch-tracked product is received', async () => {
    const productId = await createProduct({ trackBatches: true });
    const created = await purchase(invoice(productId, { batchNumber: 'B-7', expiryDate: '2027-01-31' }));
    await request(app).post(`${api}/purchases/${created.body.purchase.id}/receive`).set('Authorization', `Bearer ${manager}`);

    const batch = await prisma.batch.findFirst({ where: { productId, batchNumber: 'B-7' } });
    expect(batch?.quantity.toFixed(3)).toBe('10.000');
    expect(batch?.expiryDate?.toISOString().slice(0, 10)).toBe('2027-01-31');
  });

  it('refuses a second receive and does not post stock twice', async () => {
    const productId = await createProduct();
    const created = await purchase(invoice(productId));
    const id = created.body.purchase.id as string;
    expect((await request(app).post(`${api}/purchases/${id}/receive`).set('Authorization', `Bearer ${manager}`)).status).toBe(200);
    expect((await request(app).post(`${api}/purchases/${id}/receive`).set('Authorization', `Bearer ${manager}`)).status).toBe(409);
    expect(await stockOf(productId)).toBe('10.000');
  });

  it('serialises concurrent receives: exactly one succeeds and stock is posted once', async () => {
    const productId = await createProduct();
    const created = await purchase(invoice(productId));
    const id = created.body.purchase.id as string;

    const results = await Promise.all([
      request(app).post(`${api}/purchases/${id}/receive`).set('Authorization', `Bearer ${manager}`),
      request(app).post(`${api}/purchases/${id}/receive`).set('Authorization', `Bearer ${manager}`),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await stockOf(productId)).toBe('10.000');
    expect(await payableOf(supplierId)).toBe('578.20');
  });

  it('cancels an order that was not received, but not a received one', async () => {
    const productId = await createProduct();
    const orderId = (await purchase(invoice(productId))).body.purchase.id as string;
    const cancelled = await request(app).post(`${api}/purchases/${orderId}/cancel`).set('Authorization', `Bearer ${manager}`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.purchase.status).toBe('CANCELLED');

    const receivedId = (await purchase(invoice(productId))).body.purchase.id as string;
    await request(app).post(`${api}/purchases/${receivedId}/receive`).set('Authorization', `Bearer ${manager}`);
    const refused = await request(app).post(`${api}/purchases/${receivedId}/cancel`).set('Authorization', `Bearer ${manager}`);
    expect(refused.status).toBe(409);
  });

  it('a scoped manager cannot receive a purchase booked to another branch', async () => {
    const productId = await createProduct();
    const created = await purchase(invoice(productId, {}), manager);
    const west = await purchase({ ...invoice(productId), branchId: tenant.otherBranchId }, manager);
    expect(created.status).toBe(201);
    const res = await request(app).post(`${api}/purchases/${west.body.purchase.id}/receive`).set('Authorization', `Bearer ${scoped}`);
    expect(res.status).toBe(404);
  });
});

describe('paying suppliers', () => {
  it('refuses a payment against an invoice that has not been received', async () => {
    const productId = await createProduct();
    const id = (await purchase(invoice(productId))).body.purchase.id as string;
    const res = await request(app)
      .post(`${api}/suppliers/${supplierId}/payments`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ amount: '100', method: 'UPI', purchaseId: id });
    expect(res.status).toBe(409);
  });

  it('caps a payment at the invoice due and reduces the payable', async () => {
    const productId = await createProduct();
    const id = (await purchase(invoice(productId))).body.purchase.id as string;
    await request(app).post(`${api}/purchases/${id}/receive`).set('Authorization', `Bearer ${manager}`);

    const over = await request(app)
      .post(`${api}/suppliers/${supplierId}/payments`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ amount: '600', method: 'CASH', purchaseId: id });
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe('PAYMENT_EXCEEDS_DUE');

    const paid = await request(app)
      .post(`${api}/suppliers/${supplierId}/payments`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ amount: '200', method: 'UPI', purchaseId: id, reference: 'UTR123' });
    expect(paid.status).toBe(201);
    expect(paid.body.payment.payable).toBe('378.20');
    expect(await payableOf(supplierId)).toBe('378.20');
  });

  it('refuses an on-account payment larger than the payable balance', async () => {
    const res = await request(app)
      .post(`${api}/suppliers/${supplierId}/payments`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ amount: '1', method: 'CASH' });
    expect(res.status).toBe(409);
  });
});

describe('purchase access and isolation', () => {
  it('a cashier cannot record purchases', async () => {
    const productId = await createProduct();
    expect((await purchase(invoice(productId), cashier)).status).toBe(403);
  });

  it("another business's purchases and suppliers are not found", async () => {
    const productId = await createProduct();
    const id = (await purchase(invoice(productId))).body.purchase.id as string;
    const other = await createTenant(prisma, 'rival-mart');
    const rival = await tokenFor(app, other, 'manager');
    expect((await request(app).get(`${api}/purchases/${id}`).set('Authorization', `Bearer ${rival}`)).status).toBe(404);
    expect((await request(app).get(`${api}/suppliers/${supplierId}`).set('Authorization', `Bearer ${rival}`)).status).toBe(404);
  });

  it('lists purchases filtered by status', async () => {
    const productId = await createProduct();
    await purchase(invoice(productId));
    const id = (await purchase(invoice(productId))).body.purchase.id as string;
    await request(app).post(`${api}/purchases/${id}/receive`).set('Authorization', `Bearer ${manager}`);
    const res = await request(app).get(`${api}/purchases?status=RECEIVED`).set('Authorization', `Bearer ${manager}`);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].status).toBe('RECEIVED');
  });
});

describe('customers and credit ledger', () => {
  it('creates a customer with a credit limit and no outstanding balance', async () => {
    const res = await request(app)
      .post(`${api}/customers`)
      .set('Authorization', `Bearer ${cashier}`)
      .send({ name: 'Asha', phone: '+919800000001', creditLimit: '5000' });
    expect(res.status).toBe(201);
    expect(res.body.customer.creditLimit).toBe('5000.00');
    expect(res.body.customer.outstanding).toBe('0.00');
  });

  it('refuses a duplicate phone number', async () => {
    await request(app).post(`${api}/customers`).set('Authorization', `Bearer ${manager}`).send({ name: 'A', phone: '9800000002' });
    const dup = await request(app).post(`${api}/customers`).set('Authorization', `Bearer ${manager}`).send({ name: 'B', phone: '9800000002' });
    expect(dup.status).toBe(409);
  });

  it('refuses a collection when nothing is outstanding', async () => {
    const id = (await request(app).post(`${api}/customers`).set('Authorization', `Bearer ${manager}`).send({ name: 'C' })).body.customer.id as string;
    const res = await request(app)
      .post(`${api}/customers/${id}/collections`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ amount: '10', method: 'CASH' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PAYMENT_EXCEEDS_DUE');
  });

  it('keeps the balance and ledger consistent across credit and collection entries', async () => {
    const id = (await request(app).post(`${api}/customers`).set('Authorization', `Bearer ${manager}`).send({ name: 'D' })).body.customer.id as string;
    // Credit entries are written by billing (later phase); seed one directly for this test.
    await prisma.customerLedger.create({
      data: { customerId: id, type: 'CREDIT_SALE', amount: '800.00', balanceAfter: '800.00' },
    });

    const partial = await request(app)
      .post(`${api}/customers/${id}/collections`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ amount: '300', method: 'UPI', reference: 'ref-1' });
    expect(partial.status).toBe(201);
    expect(partial.body.collection.outstanding).toBe('500.00');

    const customer = await request(app).get(`${api}/customers/${id}`).set('Authorization', `Bearer ${manager}`);
    expect(customer.body.customer.outstanding).toBe('500.00');

    const ledger = await request(app).get(`${api}/customers/${id}/ledger`).set('Authorization', `Bearer ${manager}`);
    expect(ledger.body.total).toBe(2);
    expect(ledger.body.items[0].type).toBe('PAYMENT_RECEIVED');
    expect(ledger.body.items[0].amount).toBe('-300.00');
    expect(ledger.body.items[0].balanceAfter).toBe('500.00');
  });

  it('refuses a collection larger than the outstanding balance', async () => {
    const id = (await request(app).post(`${api}/customers`).set('Authorization', `Bearer ${manager}`).send({ name: 'E' })).body.customer.id as string;
    await prisma.customerLedger.create({ data: { customerId: id, type: 'CREDIT_SALE', amount: '100', balanceAfter: '100' } });
    const res = await request(app)
      .post(`${api}/customers/${id}/collections`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ amount: '150', method: 'CASH' });
    expect(res.status).toBe(409);
  });

  it("another business's customers are not found", async () => {
    const id = (await request(app).post(`${api}/customers`).set('Authorization', `Bearer ${manager}`).send({ name: 'F' })).body.customer.id as string;
    const other = await createTenant(prisma, 'rival-two');
    const rival = await tokenFor(app, other, 'manager');
    expect((await request(app).get(`${api}/customers/${id}`).set('Authorization', `Bearer ${rival}`)).status).toBe(404);
  });
});

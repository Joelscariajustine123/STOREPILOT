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
const today = new Date().toISOString().slice(0, 10);

let tenant: Tenant;
let manager: string;
let scoped: string;
let cashier: string;
let cashierId: string;
let productId: string;

async function seedSale(o: {
  branchId?: string;
  grand: string;
  tax: string;
  cashAmount?: string;
  registerId?: string;
  productId?: string;
}): Promise<string> {
  const sale = await prisma.sale.create({
    data: {
      businessId: tenant.businessId,
      branchId: o.branchId ?? tenant.mainBranchId,
      cashierId,
      cashRegisterId: o.registerId ?? null,
      billNumber: `B-${randomUUID().slice(0, 8)}`,
      clientUuid: randomUUID(),
      subtotal: o.grand,
      taxTotal: o.tax,
      grandTotal: o.grand,
      items: {
        create: [
          {
            productId: o.productId ?? productId,
            quantity: '2',
            unitPrice: o.grand,
            gstRate: '18',
            taxAmount: o.tax,
            lineTotal: o.grand,
          },
        ],
      },
      payments: o.cashAmount ? { create: [{ method: 'CASH', amount: o.cashAmount }] } : undefined,
    },
  });
  return sale.id;
}

async function refund(saleId: string, amount: string): Promise<void> {
  const sale = await prisma.sale.findUniqueOrThrow({ where: { id: saleId } });
  await prisma.salesReturn.create({ data: { saleId, branchId: sale.branchId, refundAmount: amount } });
}

function report(path: string, token = manager, extra = '') {
  return request(app)
    .get(`${api}/reports/${path}?from=${today}&to=${today}${extra}`)
    .set('Authorization', `Bearer ${token}`);
}

beforeAll(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
});

beforeEach(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
  tenant = await createTenant(prisma, 'fin-mart');
  manager = await tokenFor(app, tenant, 'manager');
  scoped = await tokenFor(app, tenant, 'scopedManager');
  cashier = await tokenFor(app, tenant, 'cashier');
  cashierId = (await prisma.user.findFirstOrThrow({ where: { email: tenant.users.cashier } })).id;
  const created = await request(app)
    .post(`${api}/products`)
    .set('Authorization', `Bearer ${manager}`)
    .send({ sku: 'FIN-1', name: 'Rice', mrp: '130', sellingPrice: '118', purchasePrice: '40', gstRate: '18', barcodes: [] });
  productId = created.body.product.id as string;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('cash registers', () => {
  it('computes expected cash from opening cash, cash sales and cash refunds, and reports the difference on close', async () => {
    const open = await request(app)
      .post(`${api}/cash-registers/open`)
      .set('Authorization', `Bearer ${cashier}`)
      .send({ branchId: tenant.mainBranchId, openingCash: '500' });
    expect(open.status).toBe(201);
    const registerId = open.body.register.id as string;

    const saleId = await seedSale({ grand: '118', tax: '18', cashAmount: '118', registerId });
    await refund(saleId, '50');

    const closed = await request(app)
      .post(`${api}/cash-registers/${registerId}/close`)
      .set('Authorization', `Bearer ${cashier}`)
      .send({ closingCash: '560' });
    expect(closed.status).toBe(200);
    // 500 opening + 118 cash sales - 50 cash refund = 568 expected; counted 560 is 8 short
    expect(closed.body.register.expectedCash).toBe('568.00');
    expect(closed.body.register.difference).toBe('-8.00');
    expect(closed.body.register.status).toBe('CLOSED');
  });

  it('allows one open register per cashier and refuses a second close', async () => {
    const first = await request(app).post(`${api}/cash-registers/open`).set('Authorization', `Bearer ${cashier}`).send({ branchId: tenant.mainBranchId });
    expect(first.status).toBe(201);
    const second = await request(app).post(`${api}/cash-registers/open`).set('Authorization', `Bearer ${cashier}`).send({ branchId: tenant.mainBranchId });
    expect(second.status).toBe(409);

    const id = first.body.register.id as string;
    await request(app).post(`${api}/cash-registers/${id}/close`).set('Authorization', `Bearer ${cashier}`).send({ closingCash: '0' });
    const again = await request(app).post(`${api}/cash-registers/${id}/close`).set('Authorization', `Bearer ${cashier}`).send({ closingCash: '0' });
    expect(again.status).toBe(409);
  });

  it("a branch manager cannot close another cashier's register", async () => {
    const open = await request(app).post(`${api}/cash-registers/open`).set('Authorization', `Bearer ${cashier}`).send({ branchId: tenant.mainBranchId });
    const res = await request(app)
      .post(`${api}/cash-registers/${open.body.register.id}/close`)
      .set('Authorization', `Bearer ${scoped}`)
      .send({ closingCash: '0' });
    expect(res.status).toBe(403);
  });
});

describe('expenses', () => {
  it('forces a branch-scoped account to its own branch and totals the period', async () => {
    const created = await request(app)
      .post(`${api}/expenses`)
      .set('Authorization', `Bearer ${scoped}`)
      .send({ category: 'Electricity', amount: '1200', paidAt: today, branchId: tenant.otherBranchId });
    expect(created.status).toBe(403);

    const ok = await request(app)
      .post(`${api}/expenses`)
      .set('Authorization', `Bearer ${scoped}`)
      .send({ category: 'Electricity', amount: '1200', paidAt: today });
    expect(ok.status).toBe(201);
    expect(ok.body.expense.branchId).toBe(tenant.mainBranchId);

    await request(app).post(`${api}/expenses`).set('Authorization', `Bearer ${manager}`).send({ category: 'Rent', amount: '300.50', paidAt: today });
    const list = await request(app).get(`${api}/expenses?from=${today}&to=${today}`).set('Authorization', `Bearer ${manager}`);
    expect(list.body.total).toBe(2);
    expect(list.body.totalAmount).toBe('1500.50');
  });

  it('refuses a date range where from is after to', async () => {
    const res = await request(app).get(`${api}/expenses?from=2026-05-02&to=2026-05-01`).set('Authorization', `Bearer ${manager}`);
    expect(res.status).toBe(400);
  });

  it('refuses a cashier, who lacks expense:write', async () => {
    const res = await request(app).post(`${api}/expenses`).set('Authorization', `Bearer ${cashier}`).send({ category: 'Tea', amount: '20', paidAt: today });
    expect(res.status).toBe(403);
  });
});

describe('reports', () => {
  it('sales by day counts completed sales and nets off refunds', async () => {
    const a = await seedSale({ grand: '118', tax: '18', cashAmount: '118' });
    await seedSale({ grand: '236', tax: '36' });
    await refund(a, '50');

    const res = await report('sales');
    expect(res.status).toBe(200);
    expect(res.body.totals.bills).toBe(2);
    expect(res.body.totals.grandTotal).toBe('354.00');
    expect(res.body.totals.refunds).toBe('50.00');
    expect(res.body.totals.net).toBe('304.00');
  });

  it('leaves cancelled sales out of sales totals', async () => {
    await seedSale({ grand: '118', tax: '18' });
    await prisma.sale.create({
      data: {
        businessId: tenant.businessId,
        branchId: tenant.mainBranchId,
        cashierId,
        billNumber: 'CANCELLED-1',
        clientUuid: randomUUID(),
        status: 'CANCELLED',
        grandTotal: '999',
      },
    });
    const res = await report('sales');
    expect(res.body.totals.grandTotal).toBe('118.00');
  });

  it('GST summary groups output and input tax by rate and nets them', async () => {
    await seedSale({ grand: '118', tax: '18' });
    const created = await request(app)
      .post(`${api}/purchases`)
      .set('Authorization', `Bearer ${manager}`)
      .send({
        branchId: tenant.mainBranchId,
        supplierId: (await request(app).post(`${api}/suppliers`).set('Authorization', `Bearer ${manager}`).send({ name: 'Mills' })).body.supplier.id,
        invoiceNumber: 'GST-1',
        invoiceDate: today,
        items: [{ productId, quantity: '1', unitCost: '100', gstRate: '18' }],
      });
    await request(app).post(`${api}/purchases/${created.body.purchase.id}/receive`).set('Authorization', `Bearer ${manager}`);

    const res = await report('gst');
    expect(res.body.rows).toHaveLength(1);
    expect(res.body.rows[0]).toMatchObject({ rate: '18.00', outputTaxable: '100.00', outputTax: '18.00', inputTaxable: '100.00', inputTax: '18.00', netTax: '0.00' });
    expect(res.body.totals.netPayable).toBe('0.00');
  });

  it('profit and loss: net sales less estimated cost of goods less expenses', async () => {
    // Net sales 118 - 18 tax = 100; cost estimate 2 x 40 = 80; expenses 25 -> net profit -5
    await seedSale({ grand: '118', tax: '18' });
    await request(app).post(`${api}/expenses`).set('Authorization', `Bearer ${manager}`).send({ category: 'Misc', amount: '25', paidAt: today });

    const res = await report('profit-loss');
    expect(res.body.netSales).toBe('100.00');
    expect(res.body.costOfGoodsEstimated).toBe('80.00');
    expect(res.body.grossProfit).toBe('20.00');
    expect(res.body.expenses).toBe('25.00');
    expect(res.body.netProfit).toBe('-5.00');
  });

  it('stock valuation values on-hand stock at purchase price', async () => {
    await request(app)
      .post(`${api}/inventory/adjustments`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ branchId: tenant.mainBranchId, productId, type: 'OPENING', quantityDelta: '5' });
    const res = await request(app).get(`${api}/reports/stock-valuation?branchId=${tenant.mainBranchId}`).set('Authorization', `Bearer ${manager}`);
    expect(res.body.totalValue).toBe('200.00');
    expect(res.body.items[0].value).toBe('200.00');
  });

  it('receivables come from the latest ledger balance per customer', async () => {
    const customer = await prisma.customer.create({ data: { businessId: tenant.businessId, name: 'Ravi' } });
    await prisma.customerLedger.create({ data: { customerId: customer.id, type: 'CREDIT_SALE', amount: '400', balanceAfter: '400' } });
    await prisma.customerLedger.create({ data: { customerId: customer.id, type: 'PAYMENT_RECEIVED', amount: '-150', balanceAfter: '250' } });
    const res = await request(app).get(`${api}/reports/receivables`).set('Authorization', `Bearer ${manager}`);
    expect(res.body.totalOutstanding).toBe('250.00');
    expect(res.body.items[0].name).toBe('Ravi');
  });

  it('payables show what is still owed to each supplier', async () => {
    const supplier = await request(app).post(`${api}/suppliers`).set('Authorization', `Bearer ${manager}`).send({ name: 'Oils', openingBalance: '100' });
    const res = await request(app).get(`${api}/reports/payables`).set('Authorization', `Bearer ${manager}`);
    expect(res.body.items).toEqual([{ supplierId: supplier.body.supplier.id, name: 'Oils', payable: '100.00' }]);
    expect(res.body.totalPayable).toBe('100.00');
  });

  it('branch-scoped accounts cannot see receivables or payables', async () => {
    expect((await request(app).get(`${api}/reports/receivables`).set('Authorization', `Bearer ${scoped}`)).status).toBe(403);
    expect((await request(app).get(`${api}/reports/payables`).set('Authorization', `Bearer ${scoped}`)).status).toBe(403);
  });

  it('branch-scoped accounts see only their branch in sales', async () => {
    await seedSale({ grand: '118', tax: '18', branchId: tenant.mainBranchId });
    await seedSale({ grand: '500', tax: '76', branchId: tenant.otherBranchId });
    const res = await report('sales', scoped);
    expect(res.body.totals.grandTotal).toBe('118.00');
  });

  it('a cashier cannot read reports', async () => {
    expect((await report('sales', cashier)).status).toBe(403);
  });

  it('refuses a report range longer than 366 days', async () => {
    const res = await request(app).get(`${api}/reports/sales?from=2025-01-01&to=2026-12-31`).set('Authorization', `Bearer ${manager}`);
    expect(res.status).toBe(400);
  });
});

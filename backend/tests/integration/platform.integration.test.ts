import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';
import { buildFixture, createTenant, tokenFor, PASSWORD, type Tenant } from './fixtures.js';
import { truncateAll } from './helpers.js';
import { seedSystemRbac } from '../../prisma/seed.js';
import { hashPassword } from '../../src/common/security/password.js';

const ADMIN_EMAIL = 'ops@storepilot.test';
const ADMIN_PASSWORD = 'Operator2026!';

let prisma: PrismaClient;
let app: Express;
let tenant: Tenant;
let adminToken: string;

/** Inserts a completed sale and optionally a refund, directly, so totals can be checked exactly. */
async function addSale(t: Tenant, grandTotal: string, refund?: string) {
  const sale = await prisma.sale.create({
    data: {
      businessId: t.businessId,
      branchId: t.mainBranchId,
      cashierId: (await prisma.user.findFirstOrThrow({ where: { businessId: t.businessId, email: t.users.cashier } })).id,
      billNumber: `B-${Math.random().toString(36).slice(2, 10)}`,
      grandTotal,
      subtotal: grandTotal,
      clientUuid: crypto.randomUUID(),
    },
  });
  if (refund) {
    await prisma.salesReturn.create({ data: { saleId: sale.id, branchId: t.mainBranchId, refundAmount: refund } });
  }
  return sale;
}

beforeAll(async () => {
  const fx = buildFixture();
  prisma = fx.prisma;
  app = fx.app;
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
  await prisma.platformAdmin.create({
    data: { email: ADMIN_EMAIL, name: 'Ops', passwordHash: await hashPassword(ADMIN_PASSWORD) },
  });
  tenant = await createTenant(prisma, 'acme-stores');
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('platform administration', () => {
  it('signs a platform operator in and rejects a wrong password', async () => {
    const bad = await request(app).post('/api/v1/admin/auth/login').send({ email: ADMIN_EMAIL, password: 'wrong-password-1' });
    expect(bad.status).toBe(401);

    const ok = await request(app).post('/api/v1/admin/auth/login').send({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
    expect(ok.status).toBe(200);
    expect(ok.body.admin.email).toBe(ADMIN_EMAIL);
    adminToken = ok.body.accessToken;
  });

  it('keeps tenant tokens and platform tokens apart', async () => {
    const ownerToken = await tokenFor(app, tenant, 'owner');
    const tenantOnAdmin = await request(app).get('/api/v1/admin/businesses').set('Authorization', `Bearer ${ownerToken}`);
    expect(tenantOnAdmin.status).toBe(401);

    const adminOnTenant = await request(app).get('/api/v1/users').set('Authorization', `Bearer ${adminToken}`);
    expect(adminOnTenant.status).toBe(401);
  });

  it('lists businesses with transaction totals and no tenant operating data', async () => {
    await addSale(tenant, '120.50');
    await addSale(tenant, '79.50', '20.00');
    const res = await request(app).get('/api/v1/admin/businesses').set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);

    const item = res.body.items.find((b: { code: string }) => b.code === 'acme-stores');
    expect(item.totals).toEqual({
      bills: 2,
      grossAmount: '200.00',
      refundAmount: '20.00',
      netAmount: '180.00',
      lastSaleAt: expect.any(String),
    });
    expect(item.owners).toEqual([expect.objectContaining({ email: tenant.users.owner, isActive: true })]);

    // Each business carries only admin-scoped fields: no products, customers, stock or individual bills.
    const allowed = ['id', 'code', 'name', 'status', 'createdAt', 'owners', 'staffCount', 'totals'];
    for (const business of res.body.items) expect(Object.keys(business).sort()).toEqual([...allowed].sort());
    expect(Object.keys(item.owners[0]).sort()).toEqual(['email', 'isActive', 'name']);
  });

  it('creates a business with its owner, who can then sign in', async () => {
    const created = await request(app)
      .post('/api/v1/admin/businesses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'fresh-mart',
        name: 'Fresh Mart',
        ownerName: 'Fresh Owner',
        ownerEmail: 'owner@fresh-mart.test',
        ownerPassword: PASSWORD,
      });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe('ACTIVE');
    expect(created.body.totals.bills).toBe(0);

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ businessCode: 'fresh-mart', email: 'owner@fresh-mart.test', password: PASSWORD });
    expect(login.status).toBe(200);
  });

  it('refuses a duplicate business code', async () => {
    const res = await request(app)
      .post('/api/v1/admin/businesses')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: 'acme-stores', name: 'Again', ownerName: 'X', ownerEmail: 'x@acme.test', ownerPassword: PASSWORD });
    expect(res.status).toBe(409);
  });

  it('suspends a business: sign-in stops and existing sessions end, and restoring brings them back', async () => {
    const ownerToken = await tokenFor(app, tenant, 'owner');
    const before = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${ownerToken}`);
    expect(before.status).toBe(200);

    const list = await request(app).get('/api/v1/admin/businesses').set('Authorization', `Bearer ${adminToken}`);
    const id = list.body.items.find((b: { code: string }) => b.code === 'acme-stores').id;

    const suspended = await request(app)
      .patch(`/api/v1/admin/businesses/${id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'SUSPENDED' });
    expect(suspended.status).toBe(200);
    expect(suspended.body.status).toBe('SUSPENDED');

    const blocked = await request(app)
      .post('/api/v1/auth/login')
      .send({ businessCode: 'acme-stores', email: tenant.users.owner, password: PASSWORD });
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('BUSINESS_SUSPENDED');

    const stale = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${ownerToken}`);
    expect(stale.status).toBe(401);

    const restored = await request(app)
      .patch(`/api/v1/admin/businesses/${id}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'ACTIVE' });
    expect(restored.body.status).toBe('ACTIVE');

    const again = await request(app)
      .post('/api/v1/auth/login')
      .send({ businessCode: 'acme-stores', email: tenant.users.owner, password: PASSWORD });
    expect(again.status).toBe(200);
  });

  it('records each platform action in the business audit log', async () => {
    const business = await prisma.business.findUniqueOrThrow({ where: { code: 'acme-stores' } });
    const actions = (await prisma.auditLog.findMany({ where: { businessId: business.id }, select: { action: true } })).map(
      (a) => a.action,
    );
    expect(actions).toEqual(expect.arrayContaining(['platform.business_suspended', 'platform.business_restored']));
  });
});

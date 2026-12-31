import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { PrismaClient } from '@prisma/client';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { createLogger } from '../../src/common/logging/logger.js';
import { createTestClient, truncateAll } from './helpers.js';
import { seedSystemRbac } from '../../prisma/seed.js';
import { hashPassword } from '../../src/common/security/password.js';

const config = loadConfig({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? '',
  JWT_ACCESS_SECRET: 'users-test-secret-value-long-enough-456789',
  AUTH_RATE_LIMIT_MAX: '10000',
  RATE_LIMIT_MAX: '10000',
  ENABLE_API_DOCS: 'false',
});
const prisma: PrismaClient = createTestClient();
const app = createApp(config, createLogger({ ...config, LOG_LEVEL: 'silent' }), { db: prisma });
const PASSWORD = 'Sunshine2026!';

async function roleId(key: string) {
  return (await prisma.role.findFirstOrThrow({ where: { businessId: null, key } })).id;
}

async function tenant(code: string) {
  const business = await prisma.business.create({ data: { code, name: code } });
  const branch = await prisma.branch.create({ data: { businessId: business.id, code: 'MAIN', name: 'Main' } });
  const passwordHash = await hashPassword(PASSWORD);
  const owner = await prisma.user.create({
    data: { businessId: business.id, roleId: await roleId('OWNER'), email: 'owner@x.test', name: 'Owner', passwordHash },
  });
  const manager = await prisma.user.create({
    data: { businessId: business.id, roleId: await roleId('MANAGER'), email: 'manager@x.test', name: 'Manager', passwordHash },
  });
  const scopedManager = await prisma.user.create({
    data: { businessId: business.id, branchId: branch.id, roleId: await roleId('MANAGER'), email: 'scoped@x.test', name: 'Scoped', passwordHash },
  });
  const superAdmin = await prisma.user.create({
    data: { businessId: business.id, roleId: await roleId('SUPER_ADMIN'), email: 'root@x.test', name: 'Root', passwordHash },
  });
  return { business, branch, owner, manager, scopedManager, superAdmin };
}

async function tokenFor(businessCode: string, email: string): Promise<string> {
  const res = await request(app).post('/api/v1/auth/login').send({ businessCode, email, password: PASSWORD });
  return res.body.accessToken as string;
}

beforeAll(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('user administration', () => {
  it('lets an owner create a cashier in a branch, and the account can sign in', async () => {
    const t = await tenant('usr-create');
    const token = await tokenFor('usr-create', 'owner@x.test');
    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'new.cashier@x.test', name: 'New Cashier', password: PASSWORD, roleKey: 'CASHIER', branchId: t.branch.id });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('CASHIER');
    expect(res.body.user).not.toHaveProperty('passwordHash');

    const login = await request(app).post('/api/v1/auth/login').send({ businessCode: 'usr-create', email: 'new.cashier@x.test', password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.user.branchId).toBe(t.branch.id);
  });

  it('rejects duplicate e-mail addresses within a business', async () => {
    await tenant('usr-dup');
    const token = await tokenFor('usr-dup', 'owner@x.test');
    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'owner@x.test', name: 'Dup', password: PASSWORD, roleKey: 'CASHIER' });
    expect(res.status).toBe(409);
  });

  it('prevents a manager from granting Owner, which holds permissions they lack', async () => {
    await tenant('usr-escalate');
    const token = await tokenFor('usr-escalate', 'manager@x.test');
    const res = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'sneaky@x.test', name: 'Sneaky', password: PASSWORD, roleKey: 'OWNER' });
    expect(res.status).toBe(403);
  });

  it('allows only a Super Admin to assign the Super Admin role', async () => {
    await tenant('usr-super');
    const ownerToken = await tokenFor('usr-super', 'owner@x.test');
    const adminToken = await tokenFor('usr-super', 'root@x.test');
    const body = { email: 'admin2@x.test', name: 'Admin 2', password: PASSWORD, roleKey: 'SUPER_ADMIN' };

    expect((await request(app).post('/api/v1/users').set('Authorization', `Bearer ${ownerToken}`).send(body)).status).toBe(403);
    expect((await request(app).post('/api/v1/users').set('Authorization', `Bearer ${adminToken}`).send(body)).status).toBe(201);
  });

  it('rejects unknown roles and branches from another business', async () => {
    const a = await tenant('usr-refs-a');
    await tenant('usr-refs-b');
    const token = await tokenFor('usr-refs-a', 'owner@x.test');
    const otherBranch = await prisma.branch.findFirstOrThrow({
      where: { business: { code: 'usr-refs-b' } },
    });

    const badRole = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'r1@x.test', name: 'R', password: PASSWORD, roleKey: 'NOT_A_ROLE' });
    expect(badRole.status).toBe(400);

    const badBranch = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${token}`)
      .send({ email: 'r2@x.test', name: 'R', password: PASSWORD, roleKey: 'CASHIER', branchId: otherBranch.id });
    expect(badBranch.status).toBe(400);
    expect(a.business.id).toBeTruthy();
  });

  it('forbids branch-scoped managers from managing users', async () => {
    await tenant('usr-scoped');
    const token = await tokenFor('usr-scoped', 'scoped@x.test');
    expect((await request(app).get('/api/v1/users').set('Authorization', `Bearer ${token}`)).status).toBe(403);
  });

  it('prevents deactivating yourself and modifying a Super Admin as an owner', async () => {
    const t = await tenant('usr-self');
    const ownerToken = await tokenFor('usr-self', 'owner@x.test');
    const self = await request(app).patch(`/api/v1/users/${t.owner.id}`).set('Authorization', `Bearer ${ownerToken}`).send({ isActive: false });
    expect(self.status).toBe(403);

    const admin = await request(app).patch(`/api/v1/users/${t.superAdmin.id}`).set('Authorization', `Bearer ${ownerToken}`).send({ name: 'Renamed' });
    expect(admin.status).toBe(403);
  });

  it('does not expose users from other businesses', async () => {
    const a = await tenant('usr-iso-a');
    const b = await tenant('usr-iso-b');
    const token = await tokenFor('usr-iso-a', 'owner@x.test');
    const res = await request(app).patch(`/api/v1/users/${b.manager.id}`).set('Authorization', `Bearer ${token}`).send({ name: 'Hacked' });
    expect(res.status).toBe(404);
    const list = await request(app).get('/api/v1/users').set('Authorization', `Bearer ${token}`);
    expect(list.body.items.map((u: { id: string }) => u.id)).not.toContain(b.manager.id);
    expect(a.owner.id).toBeTruthy();
  });

  it('lists users with paging and search, and lists roles with their permissions', async () => {
    await tenant('usr-list');
    const token = await tokenFor('usr-list', 'owner@x.test');
    const page = await request(app).get('/api/v1/users?pageSize=1&page=1').set('Authorization', `Bearer ${token}`);
    expect(page.body.total).toBe(4);
    expect(page.body.items).toHaveLength(1);

    const search = await request(app).get('/api/v1/users?q=manager').set('Authorization', `Bearer ${token}`);
    expect(search.body.items.map((u: { email: string }) => u.email)).toEqual(['manager@x.test']);

    const roles = await request(app).get('/api/v1/roles').set('Authorization', `Bearer ${token}`);
    const cashier = roles.body.items.find((r: { key: string }) => r.key === 'CASHIER');
    expect(cashier.permissions).toContain('billing:create');
  });

  it('unlocks a locked account on request and audits the change', async () => {
    const t = await tenant('usr-unlock');
    await prisma.user.update({ where: { id: t.manager.id }, data: { lockedUntil: new Date(Date.now() + 60_000), failedLoginAttempts: 5 } });
    const token = await tokenFor('usr-unlock', 'owner@x.test');
    const res = await request(app).patch(`/api/v1/users/${t.manager.id}`).set('Authorization', `Bearer ${token}`).send({ unlockAccount: true });
    expect(res.status).toBe(200);
    const login = await request(app).post('/api/v1/auth/login').send({ businessCode: 'usr-unlock', email: 'manager@x.test', password: PASSWORD });
    expect(login.status).toBe(200);
    const audit = await prisma.auditLog.findFirst({ where: { businessId: t.business.id, action: 'user.update', entityId: t.manager.id } });
    expect(audit).not.toBeNull();
  });
});

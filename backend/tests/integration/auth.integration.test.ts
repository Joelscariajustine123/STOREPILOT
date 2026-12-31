import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { PrismaClient } from '@prisma/client';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { createLogger } from '../../src/common/logging/logger.js';
import { createTestClient, truncateAll } from './helpers.js';
import { seedSystemRbac } from '../../prisma/seed.js';
import { hashPassword } from '../../src/common/security/password.js';

const TEST_DB = process.env.TEST_DATABASE_URL ?? '';
const config = loadConfig({
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent',
  DATABASE_URL: TEST_DB,
  JWT_ACCESS_SECRET: 'integration-test-secret-value-long-enough-0123',
  AUTH_RATE_LIMIT_MAX: '10000',
  RATE_LIMIT_MAX: '10000',
  ENABLE_API_DOCS: 'false',
});
const logger = createLogger({ ...config, LOG_LEVEL: 'silent' });

const prisma: PrismaClient = createTestClient();
const app = createApp(config, logger, { db: prisma });

const PASSWORD = 'Sunshine2026!';

interface Tenant {
  code: string;
  owner: { email: string; id: string };
  cashier: { email: string; id: string };
  branchId: string;
}

async function role(key: string) {
  return prisma.role.findFirstOrThrow({ where: { businessId: null, key } });
}

/** Creates an isolated tenant with an owner and a cashier, so each test has its own data. */
async function createTenant(code: string): Promise<Tenant> {
  const business = await prisma.business.create({ data: { code, name: `Store ${code}` } });
  const branch = await prisma.branch.create({ data: { businessId: business.id, code: 'MAIN', name: 'Main' } });
  const passwordHash = await hashPassword(PASSWORD);
  const owner = await prisma.user.create({
    data: { businessId: business.id, roleId: (await role('OWNER')).id, email: 'owner@example.com', name: 'Owner', passwordHash },
  });
  const cashier = await prisma.user.create({
    data: { businessId: business.id, roleId: (await role('CASHIER')).id, email: 'cashier@example.com', name: 'Cashier', passwordHash, branchId: branch.id },
  });
  return { code, owner: { email: owner.email, id: owner.id }, cashier: { email: cashier.email, id: cashier.id }, branchId: branch.id };
}

async function login(businessCode: string, email: string, password = PASSWORD) {
  return request(app).post('/api/v1/auth/login').send({ businessCode, email, password });
}

beforeAll(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('login', () => {
  it('returns tokens and the user profile with permissions', async () => {
    await createTenant('login-ok');
    const res = await login('login-ok', 'owner@example.com');
    expect(res.status).toBe(200);
    expect(res.body.tokenType).toBe('Bearer');
    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.refreshToken).toEqual(expect.any(String));
    expect(res.body.expiresIn).toBe(900);
    expect(res.body.user.role).toBe('OWNER');
    expect(res.body.user.permissions).toContain('user:manage');
    expect(res.body.user).not.toHaveProperty('passwordHash');
  });

  it('is case-insensitive for business code and e-mail', async () => {
    await createTenant('case-test');
    const res = await login('CASE-TEST', 'Owner@Example.com');
    expect(res.status).toBe(200);
  });

  it('returns the same generic error for a wrong password and an unknown account', async () => {
    await createTenant('generic-err');
    const wrongPassword = await login('generic-err', 'owner@example.com', 'Wrong-password-1');
    const unknownUser = await login('generic-err', 'nobody@example.com');
    const unknownBusiness = await login('no-such-business', 'owner@example.com');
    expect(wrongPassword.status).toBe(401);
    expect(unknownUser.status).toBe(401);
    expect(unknownBusiness.status).toBe(401);
    expect(wrongPassword.body.error.message).toBe(unknownUser.body.error.message);
    expect(wrongPassword.body.error.message).toBe(unknownBusiness.body.error.message);
  });

  it('locks the account after repeated failures, even with the correct password afterwards', async () => {
    await createTenant('lockout');
    for (let i = 0; i < config.MAX_FAILED_LOGINS; i++) {
      await login('lockout', 'owner@example.com', 'Wrong-password-1');
    }
    const locked = await login('lockout', 'owner@example.com');
    expect(locked.status).toBe(423);
    expect(locked.body.error.code).toBe('ACCOUNT_LOCKED');
  });

  it('refuses deactivated accounts with the correct password', async () => {
    const tenant = await createTenant('disabled-login');
    await prisma.user.update({ where: { id: tenant.cashier.id }, data: { isActive: false } });
    const res = await login('disabled-login', 'cashier@example.com');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_DISABLED');
  });

  it('rejects malformed input with a validation error', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ businessCode: 'x', email: 'not-an-email' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('access tokens', () => {
  it('authenticates /auth/me with a valid token and rejects missing or tampered tokens', async () => {
    await createTenant('me-check');
    const { body } = await login('me-check', 'owner@example.com');

    const ok = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${body.accessToken}`);
    expect(ok.status).toBe(200);
    expect(ok.body.user.email).toBe('owner@example.com');

    expect((await request(app).get('/api/v1/auth/me')).status).toBe(401);
    const tampered = `${body.accessToken.slice(0, -2)}xx`;
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${tampered}`)).status).toBe(401);
  });
});

describe('refresh token rotation', () => {
  it('rotates on use and detects reuse, revoking the whole session chain', async () => {
    await createTenant('rotation');
    const first = (await login('rotation', 'owner@example.com')).body;

    const rotated = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: first.refreshToken });
    expect(rotated.status).toBe(200);
    expect(rotated.body.refreshToken).not.toBe(first.refreshToken);

    // Replaying the old token is a reuse: it must fail and revoke the newer token too.
    const replay = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: first.refreshToken });
    expect(replay.status).toBe(401);
    expect(replay.body.error.message).toMatch(/already used/);

    const newerAlsoRevoked = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: rotated.body.refreshToken });
    expect(newerAlsoRevoked.status).toBe(401);
  });

  it('rejects unknown and expired refresh tokens', async () => {
    const tenant = await createTenant('expired-rt');
    const session = (await login('expired-rt', 'owner@example.com')).body;
    expect((await request(app).post('/api/v1/auth/refresh').send({ refreshToken: 'a'.repeat(40) })).status).toBe(401);

    await prisma.refreshToken.updateMany({ where: { userId: tenant.owner.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const expired = await request(app).post('/api/v1/auth/refresh').send({ refreshToken: session.refreshToken });
    expect(expired.status).toBe(401);
    expect(expired.body.error.message).toMatch(/expired/);
  });

  it('stores only hashes of refresh tokens', async () => {
    await createTenant('hash-only');
    const session = (await login('hash-only', 'owner@example.com')).body;
    const rows = await prisma.refreshToken.findMany();
    expect(rows.some((r) => r.tokenHash === session.refreshToken)).toBe(false);
    expect(rows.every((r) => /^[a-f0-9]{64}$/.test(r.tokenHash))).toBe(true);
  });

  it('logout revokes the session and always answers 204', async () => {
    await createTenant('logout');
    const session = (await login('logout', 'owner@example.com')).body;
    expect((await request(app).post('/api/v1/auth/logout').send({ refreshToken: session.refreshToken })).status).toBe(204);
    expect((await request(app).post('/api/v1/auth/refresh').send({ refreshToken: session.refreshToken })).status).toBe(401);
    expect((await request(app).post('/api/v1/auth/logout').send({ refreshToken: 'b'.repeat(40) })).status).toBe(204);
  });
});

describe('change password', () => {
  it('requires the current password, then signs out other sessions', async () => {
    const tenant = await createTenant('chg-pw');
    const other = (await login('chg-pw', 'owner@example.com')).body;
    const current = (await login('chg-pw', 'owner@example.com')).body;

    const bad = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${current.accessToken}`)
      .send({ currentPassword: 'Wrong-password-1', newPassword: 'Brand-new-pass-2' });
    expect(bad.status).toBe(400);

    const changed = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${current.accessToken}`)
      .send({ currentPassword: PASSWORD, newPassword: 'Brand-new-pass-2' });
    expect(changed.status).toBe(200);

    expect((await request(app).post('/api/v1/auth/refresh').send({ refreshToken: other.refreshToken })).status).toBe(401);
    expect((await login('chg-pw', 'owner@example.com')).status).toBe(401);
    expect((await login('chg-pw', 'owner@example.com', 'Brand-new-pass-2')).status).toBe(200);
    expect(tenant.owner.id).toBeTruthy();
  });
});

describe('authorisation', () => {
  it('forbids a cashier from user administration and allows the owner', async () => {
    await createTenant('authz');
    const cashierToken = (await login('authz', 'cashier@example.com')).body.accessToken;
    const ownerToken = (await login('authz', 'owner@example.com')).body.accessToken;

    expect((await request(app).get('/api/v1/users').set('Authorization', `Bearer ${cashierToken}`)).status).toBe(403);
    expect((await request(app).get('/api/v1/users').set('Authorization', `Bearer ${ownerToken}`)).status).toBe(200);
  });

  it('revokes access immediately when an account is deactivated, even with an unexpired access token', async () => {
    const tenant = await createTenant('deact');
    const ownerToken = (await login('deact', 'owner@example.com')).body.accessToken;
    const cashierToken = (await login('deact', 'cashier@example.com')).body.accessToken;

    const res = await request(app)
      .patch(`/api/v1/users/${tenant.cashier.id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ isActive: false });
    expect(res.status).toBe(200);
    expect((await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${cashierToken}`)).status).toBe(401);
  });

  it('records security-relevant events in the audit log', async () => {
    const tenant = await createTenant('audit');
    await login('audit', 'owner@example.com', 'Wrong-password-1');
    await login('audit', 'owner@example.com');
    const business = await prisma.business.findUniqueOrThrow({ where: { code: tenant.code } });
    const actions = (await prisma.auditLog.findMany({ where: { businessId: business.id } })).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['auth.login_failed', 'auth.login']));
  });
});

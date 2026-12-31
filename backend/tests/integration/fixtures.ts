import type { OcrEngine } from '../../src/modules/ocr/ocr.engine.js';
import request from 'supertest';
import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config/env.js';
import { createLogger } from '../../src/common/logging/logger.js';
import { hashPassword } from '../../src/common/security/password.js';
import { createTestClient } from './helpers.js';

export const PASSWORD = 'Sunshine2026!';

export interface Fixture {
  prisma: PrismaClient;
  app: Express;
}

/** Builds the app against the test database. Called once per test file. */
export function buildFixture(options: { ocr?: OcrEngine } = {}): Fixture {
  const prisma = createTestClient();
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? '',
    JWT_ACCESS_SECRET: 'catalogue-test-secret-value-long-enough-123',
    AUTH_RATE_LIMIT_MAX: '10000',
    RATE_LIMIT_MAX: '10000',
    ENABLE_API_DOCS: 'false',
  });
  const app = createApp(config, createLogger({ ...config, LOG_LEVEL: 'silent' }), { db: prisma, ocr: options.ocr });
  return { prisma, app };
}

async function roleId(prisma: PrismaClient, key: string) {
  return (await prisma.role.findFirstOrThrow({ where: { businessId: null, key } })).id;
}

export interface Tenant {
  businessCode: string;
  businessId: string;
  mainBranchId: string;
  otherBranchId: string;
  users: Record<'owner' | 'manager' | 'scopedManager' | 'cashier', string>; // e-mail addresses
}

/** Creates a business with two branches and four users with different scopes and roles. */
export async function createTenant(prisma: PrismaClient, code: string): Promise<Tenant> {
  const business = await prisma.business.create({ data: { code, name: code } });
  const main = await prisma.branch.create({ data: { businessId: business.id, code: 'MAIN', name: 'Main' } });
  const other = await prisma.branch.create({ data: { businessId: business.id, code: 'WEST', name: 'West' } });
  const passwordHash = await hashPassword(PASSWORD);
  const emails = {
    owner: `owner@${code}.test`,
    manager: `manager@${code}.test`,
    scopedManager: `scoped@${code}.test`,
    cashier: `cashier@${code}.test`,
  };
  await prisma.user.create({
    data: { businessId: business.id, roleId: await roleId(prisma, 'OWNER'), email: emails.owner, name: 'Owner', passwordHash },
  });
  await prisma.user.create({
    data: { businessId: business.id, roleId: await roleId(prisma, 'MANAGER'), email: emails.manager, name: 'Manager', passwordHash },
  });
  await prisma.user.create({
    data: {
      businessId: business.id,
      branchId: main.id,
      roleId: await roleId(prisma, 'MANAGER'),
      email: emails.scopedManager,
      name: 'Scoped',
      passwordHash,
    },
  });
  await prisma.user.create({
    data: { businessId: business.id, roleId: await roleId(prisma, 'CASHIER'), email: emails.cashier, name: 'Cashier', passwordHash },
  });
  return {
    businessCode: code,
    businessId: business.id,
    mainBranchId: main.id,
    otherBranchId: other.id,
    users: emails,
  };
}

export async function tokenFor(app: Express, tenant: Tenant, which: keyof Tenant['users']): Promise<string> {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ businessCode: tenant.businessCode, email: tenant.users[which], password: PASSWORD });
  if (res.status !== 200) throw new Error(`Login failed for ${which}: ${res.status}`);
  return res.body.accessToken as string;
}

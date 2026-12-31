import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { createTestClient, truncateAll } from './helpers.js';
import { databaseHealthCheck } from '../../src/database/prisma.js';
import { seedSystemRbac } from '../../prisma/seed.js';
import { PERMISSIONS, SYSTEM_ROLES } from '../../src/database/seed-catalog.js';

const prisma: PrismaClient = createTestClient();

async function createTenant(name: string, email = 'owner@example.com') {
  const business = await prisma.business.create({ data: { name, code: name.toLowerCase().replace(/\s+/g, '-') } });
  const branch = await prisma.branch.create({ data: { businessId: business.id, code: 'MAIN', name: 'Main' } });
  const role = await prisma.role.findFirstOrThrow({ where: { businessId: null, key: 'CASHIER' } });
  const user = await prisma.user.create({
    data: { businessId: business.id, roleId: role.id, email, name: 'Cashier', passwordHash: 'x' },
  });
  return { business, branch, user };
}

beforeAll(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('database health', () => {
  it('reports up when the database answers', async () => {
    await expect(databaseHealthCheck(prisma).check()).resolves.toBe('up');
  });
});

describe('RBAC seed', () => {
  it('creates the full permission catalogue and system roles', async () => {
    expect(await prisma.permission.count()).toBe(PERMISSIONS.length);
    expect(await prisma.role.count({ where: { businessId: null } })).toBe(SYSTEM_ROLES.length);
  });

  it('is idempotent: re-running does not duplicate permissions or role links', async () => {
    const before = await prisma.rolePermission.count();
    await seedSystemRbac(prisma);
    expect(await prisma.permission.count()).toBe(PERMISSIONS.length);
    expect(await prisma.rolePermission.count()).toBe(before);
  });

  it('grants the owner role every permission and the cashier only billing-level access', async () => {
    const owner = await prisma.role.findFirstOrThrow({ where: { businessId: null, key: 'OWNER' } });
    const cashier = await prisma.role.findFirstOrThrow({ where: { businessId: null, key: 'CASHIER' } });
    expect(await prisma.rolePermission.count({ where: { roleId: owner.id } })).toBe(PERMISSIONS.length);
    const cashierPerms = await prisma.rolePermission.findMany({
      where: { roleId: cashier.id },
      include: { permission: true },
    });
    const keys = cashierPerms.map((p) => p.permission.key);
    expect(keys).toContain('billing:create');
    expect(keys).not.toContain('user:manage');
    expect(keys).not.toContain('reports:read');
  });
});

describe('idempotency and tenant isolation', () => {
  it('rejects a second sale with the same client UUID (idempotency key)', async () => {
    const { business, branch, user } = await createTenant('Idem Store', 'idem@example.com');
    const clientUuid = '8f14e45f-ceea-467a-9575-5f5b4d2b6a11';
    const sale = () =>
      prisma.sale.create({
        data: {
          businessId: business.id,
          branchId: branch.id,
          cashierId: user.id,
          billNumber: 'B-0001',
          clientUuid,
        },
      });
    await sale();
    await expect(sale()).rejects.toMatchObject({ code: 'P2002' });
  });

  it('allows the same barcode in two different businesses, but not twice in one', async () => {
    const a = await createTenant('Store A', 'a@example.com');
    const b = await createTenant('Store B', 'b@example.com');
    const product = (businessId: string, sku: string) =>
      prisma.product.create({ data: { businessId, sku, name: sku } });
    const pa = await product(a.business.id, 'SKU-A');
    const pb = await product(b.business.id, 'SKU-B');

    await prisma.barcode.create({ data: { businessId: a.business.id, productId: pa.id, code: '8901234567890' } });
    await prisma.barcode.create({ data: { businessId: b.business.id, productId: pb.id, code: '8901234567890' } });
    await expect(
      prisma.barcode.create({ data: { businessId: a.business.id, productId: pa.id, code: '8901234567890' } }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('allows the same e-mail address for different businesses only', async () => {
    await createTenant('Store C', 'shared@example.com');
    await expect(createTenant('Store D', 'shared@example.com')).resolves.toBeDefined();
    await expect(
      prisma.user.create({
        data: {
          businessId: (await prisma.business.findFirstOrThrow({ where: { name: 'Store C' } })).id,
          roleId: (await prisma.role.findFirstOrThrow({ where: { key: 'CASHIER' } })).id,
          email: 'shared@example.com',
          name: 'Duplicate',
          passwordHash: 'x',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });
});

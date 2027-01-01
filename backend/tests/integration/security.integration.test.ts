import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { PrismaClient } from '@prisma/client';
import { seedSystemRbac } from '../../prisma/seed.js';
import { truncateAll } from './helpers.js';
import { buildFixture, createTenant, tokenFor, type Tenant } from './fixtures.js';

const { prisma, app } = buildFixture() as { prisma: PrismaClient; app: ReturnType<typeof buildFixture>['app'] };
const api = '/api/v1';

/**
 * Routes that may be reached without signing in. Everything else must refuse an anonymous caller.
 * Logout is public on purpose: it revokes a session from its refresh token, not from an access token.
 */
const PUBLIC = new Set([
  'GET /health',
  'POST /auth/login',
  'POST /auth/refresh',
  'POST /auth/logout',
  'POST /admin/auth/login',
]);

/** Every route the API serves, read from the Express router so a new route cannot skip this check. */
function apiRoutes(): Array<{ method: string; path: string }> {
  const found: Array<{ method: string; path: string }> = [];
  const walk = (stack: Array<{ route?: { path: string; methods: Record<string, boolean> }; handle?: { stack?: unknown[] } }>) => {
    for (const layer of stack) {
      if (layer.route) {
        for (const method of Object.keys(layer.route.methods)) found.push({ method: method.toUpperCase(), path: layer.route.path });
      } else if (layer.handle?.stack) {
        walk(layer.handle.stack as typeof stack);
      }
    }
  };
  walk((app as unknown as { router: { stack: never[] } }).router.stack);
  return found;
}

let a: Tenant;
let b: Tenant;
let ownerA: string;
let managerA: string;
let scopedA: string;
let cashierA: string;
let ownerB: string;

beforeAll(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
});

beforeEach(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
  a = await createTenant(prisma, 'sec-a');
  b = await createTenant(prisma, 'sec-b');
  ownerA = await tokenFor(app, a, 'owner');
  managerA = await tokenFor(app, a, 'manager');
  scopedA = await tokenFor(app, a, 'scopedManager');
  cashierA = await tokenFor(app, a, 'cashier');
  ownerB = await tokenFor(app, b, 'owner');
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('authentication coverage', () => {
  it('serves at least the expected number of routes (guards against the walk finding nothing)', () => {
    expect(apiRoutes().length).toBeGreaterThanOrEqual(60);
  });

  it('every route except the public ones refuses an anonymous caller with 401', async () => {
    const failures: string[] = [];
    for (const { method, path } of apiRoutes()) {
      const key = `${method} ${path}`;
      if (PUBLIC.has(key)) continue;
      const url = api + path.replace(/:[A-Za-z]+/g, () => randomUUID()).replace(/^\/health$/, '/health');
      const res = await request(app)[method.toLowerCase() as 'get'](url).send({});
      if (res.status !== 401) failures.push(`${key} -> ${res.status}`);
    }
    expect(failures).toEqual([]);
  });

  it('a forged access token is refused', async () => {
    const res = await request(app).get(`${api}/products`).set('Authorization', 'Bearer eyJhbGciOiJub25lIn0.eyJzdWIiOiJ4In0.');
    expect(res.status).toBe(401);
  });

  it('a token with a changed signature is refused', async () => {
    const parts = ownerA.split('.');
    const tampered = `${parts[0]}.${parts[1]}.${parts[2]!.slice(0, -2)}AA`;
    const res = await request(app).get(`${api}/products`).set('Authorization', `Bearer ${tampered}`);
    expect(res.status).toBe(401);
  });
});

describe('tenant isolation', () => {
  it('another business cannot read or change this business branches, products, or suppliers by id', async () => {
    const product = await request(app)
      .post(`${api}/products`)
      .set('Authorization', `Bearer ${managerA}`)
      .send({ sku: 'ISO-1', name: 'Tea', mrp: '100', sellingPrice: '90', purchasePrice: '60', gstRate: '5', barcodes: [] });
    const productId = product.body.product.id as string;
    const supplier = await request(app).post(`${api}/suppliers`).set('Authorization', `Bearer ${ownerA}`).send({ name: 'Acme Traders' });
    const supplierId = supplier.body.supplier.id as string;

    expect((await request(app).get(`${api}/products/${productId}`).set('Authorization', `Bearer ${ownerB}`)).status).toBe(404);
    expect((await request(app).get(`${api}/suppliers/${supplierId}`).set('Authorization', `Bearer ${ownerB}`)).status).toBe(404);
    expect((await request(app).patch(`${api}/branches/${a.mainBranchId}`).set('Authorization', `Bearer ${ownerB}`).send({ name: 'Hijack' })).status).toBe(404);
    expect((await request(app).get(`${api}/branches/${a.mainBranchId}`).set('Authorization', `Bearer ${ownerB}`)).status).toBe(404);

    const unchanged = await prisma.branch.findUniqueOrThrow({ where: { id: a.mainBranchId } });
    expect(unchanged.name).toBe('Main');
  });

  it('another business cannot send stock to or from its branches', async () => {
    const res = await request(app)
      .post(`${api}/stock-transfers`)
      .set('Authorization', `Bearer ${ownerB}`)
      .send({ fromBranchId: b.mainBranchId, toBranchId: a.mainBranchId, productId: randomUUID(), quantity: '1' });
    expect([403, 404]).toContain(res.status);
  });

  it('a branch account cannot read another branch of its own business', async () => {
    const res = await request(app).get(`${api}/inventory/stock?branchId=${a.otherBranchId}&q=`).set('Authorization', `Bearer ${scopedA}`);
    expect(res.status).toBe(403);
  });
});

describe('role boundaries', () => {
  it('a cashier cannot reach management, reporting or stock adjustment', async () => {
    const attempts = [
      request(app).get(`${api}/reports/sales?from=2026-01-01&to=2026-01-31`).set('Authorization', `Bearer ${cashierA}`),
      request(app).get(`${api}/users`).set('Authorization', `Bearer ${cashierA}`),
      request(app).post(`${api}/inventory/adjustments`).set('Authorization', `Bearer ${cashierA}`).send({ branchId: a.mainBranchId, productId: randomUUID(), type: 'ADJUSTMENT', quantityDelta: '1' }),
      request(app).post(`${api}/branches`).set('Authorization', `Bearer ${cashierA}`).send({ code: 'X', name: 'X' }),
      request(app).post(`${api}/purchases`).set('Authorization', `Bearer ${cashierA}`).send({}),
    ];
    for (const res of await Promise.all(attempts)) expect(res.status).toBe(403);
  });

  it('a branch account cannot see business-wide receivables or payables', async () => {
    const r = await request(app).get(`${api}/reports/receivables`).set('Authorization', `Bearer ${scopedA}`);
    const p = await request(app).get(`${api}/reports/payables`).set('Authorization', `Bearer ${scopedA}`);
    expect(r.status).toBe(403);
    expect(p.status).toBe(403);
  });

  it('a manager cannot create users or branches', async () => {
    expect((await request(app).post(`${api}/users`).set('Authorization', `Bearer ${managerA}`).send({})).status).toBe(403);
    expect((await request(app).post(`${api}/branches`).set('Authorization', `Bearer ${managerA}`).send({ code: 'Y', name: 'Y' })).status).toBe(403);
  });
});

describe('malformed and hostile input', () => {
  it('invalid JSON gets a 400, never a 500 or a stack trace', async () => {
    const res = await request(app)
      .post(`${api}/products`)
      .set('Authorization', `Bearer ${managerA}`)
      .set('Content-Type', 'application/json')
      .send('{"sku": "broken"');
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/at .*\.js|stack/i);
  });

  it('oversized JSON is refused with 4xx', async () => {
    const big = JSON.stringify({ name: 'x'.repeat(2 * 1024 * 1024) });
    const res = await request(app).post(`${api}/products`).set('Authorization', `Bearer ${managerA}`).set('Content-Type', 'application/json').send(big);
    expect(res.status).toBe(413);
  });

  it('a search string full of SQL is treated as text and matches nothing', async () => {
    await request(app)
      .post(`${api}/products`)
      .set('Authorization', `Bearer ${managerA}`)
      .send({ sku: 'SAFE-1', name: 'Safe Rice', mrp: '100', sellingPrice: '90', purchasePrice: '60', gstRate: '5', barcodes: [] });
    const res = await request(app)
      .get(`${api}/products?q=${encodeURIComponent("' OR 1=1 --")}`)
      .set('Authorization', `Bearer ${managerA}`);
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
    expect(await prisma.product.count()).toBe(1);
  });

  it('a non-UUID path id is a 400 or 404, not a server error', async () => {
    const res = await request(app).get(`${api}/products/not-a-uuid`).set('Authorization', `Bearer ${managerA}`);
    expect(res.status).toBe(404);
  });

  it('unknown routes return a clean 404', async () => {
    const res = await request(app).get(`${api}/no-such-thing`);
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});

describe('response hardening', () => {
  it('sends security headers and hides the framework', async () => {
    const res = await request(app).get(`${api}/health`);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
  });

  it('never returns password hashes or refresh-token hashes from user endpoints', async () => {
    const res = await request(app).get(`${api}/users`).set('Authorization', `Bearer ${ownerA}`);
    expect(res.status).toBe(200);
    const text = JSON.stringify(res.body);
    expect(text).not.toMatch(/passwordHash|password_hash|\$scrypt\$/);
  });
});

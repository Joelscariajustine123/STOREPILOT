import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import type { PrismaClient } from '@prisma/client';
import { seedSystemRbac } from '../../prisma/seed.js';
import { truncateAll } from './helpers.js';
import { buildFixture, createTenant, tokenFor, type Tenant } from './fixtures.js';

const { prisma, app } = buildFixture() as { prisma: PrismaClient; app: Express };
const api = '/api/v1';

function product(overrides: Record<string, unknown> = {}) {
  return {
    sku: 'SOAP-100',
    name: 'Neem Soap 100g',
    categoryId: null,
    brandId: null,
    gstRate: 18,
    mrp: '45.00',
    sellingPrice: '40.00',
    purchasePrice: '28.50',
    barcodes: ['8901234500012'],
    ...overrides,
  };
}

let tenant: Tenant;
let manager: string;
let cashier: string;

beforeAll(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
});

beforeEach(async () => {
  await truncateAll(prisma);
  await seedSystemRbac(prisma);
  tenant = await createTenant(prisma, 'cat-mart');
  manager = await tokenFor(app, tenant, 'manager');
  cashier = await tokenFor(app, tenant, 'cashier');
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe('products', () => {
  it('creates a product with barcodes and an opening price record', async () => {
    const res = await request(app).post(`${api}/products`).set('Authorization', `Bearer ${manager}`).send(product());
    expect(res.status).toBe(201);
    expect(res.body.product).toMatchObject({
      sku: 'SOAP-100',
      gstRate: '18.00',
      mrp: '45.00',
      sellingPrice: '40.00',
      purchasePrice: '28.50',
      barcodes: ['8901234500012'],
      isActive: true,
    });
    expect(await prisma.productPrice.count({ where: { productId: res.body.product.id } })).toBe(1);
  });

  it('refuses a selling price above MRP with a field-level message', async () => {
    const res = await request(app)
      .post(`${api}/products`)
      .set('Authorization', `Bearer ${manager}`)
      .send(product({ sellingPrice: '50.00' }));
    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual([{ path: 'sellingPrice', message: 'Selling price cannot exceed MRP' }]);
  });

  it('refuses a duplicate SKU and a barcode already on another product', async () => {
    await request(app).post(`${api}/products`).set('Authorization', `Bearer ${manager}`).send(product());

    const dupSku = await request(app)
      .post(`${api}/products`)
      .set('Authorization', `Bearer ${manager}`)
      .send(product({ barcodes: ['OTHER-CODE'] }));
    expect(dupSku.status).toBe(409);

    const dupBarcode = await request(app)
      .post(`${api}/products`)
      .set('Authorization', `Bearer ${manager}`)
      .send(product({ sku: 'SOAP-200', barcodes: ['8901234500012'] }));
    expect(dupBarcode.status).toBe(409);
  });

  it('resolves a scanned barcode to its product and 404s for unknown codes', async () => {
    await request(app).post(`${api}/products`).set('Authorization', `Bearer ${manager}`).send(product());

    const hit = await request(app).get(`${api}/products/by-barcode/8901234500012`).set('Authorization', `Bearer ${cashier}`);
    expect(hit.status).toBe(200);
    expect(hit.body.product.name).toBe('Neem Soap 100g');

    const miss = await request(app).get(`${api}/products/by-barcode/0000000000000`).set('Authorization', `Bearer ${cashier}`);
    expect(miss.status).toBe(404);
  });

  it('searches by name, SKU and barcode and filters inactive products', async () => {
    const created = await request(app).post(`${api}/products`).set('Authorization', `Bearer ${manager}`).send(product());
    await request(app)
      .post(`${api}/products`)
      .set('Authorization', `Bearer ${manager}`)
      .send(product({ sku: 'RICE-5KG', name: 'Basmati Rice 5kg', barcodes: ['8901234500029'] }));

    const byName = await request(app).get(`${api}/products?q=neem`).set('Authorization', `Bearer ${cashier}`);
    expect(byName.body.items.map((p: { sku: string }) => p.sku)).toEqual(['SOAP-100']);

    const byBarcode = await request(app).get(`${api}/products?q=8901234500029`).set('Authorization', `Bearer ${cashier}`);
    expect(byBarcode.body.items.map((p: { sku: string }) => p.sku)).toEqual(['RICE-5KG']);

    await request(app).patch(`${api}/products/${created.body.product.id}`).set('Authorization', `Bearer ${manager}`).send({ isActive: false });
    const active = await request(app).get(`${api}/products?active=true`).set('Authorization', `Bearer ${cashier}`);
    expect(active.body.items.map((p: { sku: string }) => p.sku)).toEqual(['RICE-5KG']);
  });

  it('records a price history row when MRP or selling price changes, but not for other edits', async () => {
    const created = await request(app).post(`${api}/products`).set('Authorization', `Bearer ${manager}`).send(product());
    const id = created.body.product.id as string;

    await request(app).patch(`${api}/products/${id}`).set('Authorization', `Bearer ${manager}`).send({ name: 'Neem Soap' });
    expect(await prisma.productPrice.count({ where: { productId: id } })).toBe(1);

    const repriced = await request(app)
      .patch(`${api}/products/${id}`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ sellingPrice: '38.00' });
    expect(repriced.status).toBe(200);
    expect(repriced.body.product.sellingPrice).toBe('38.00');
    expect(repriced.body.product.mrp).toBe('45.00');
    expect(await prisma.productPrice.count({ where: { productId: id } })).toBe(2);
  });

  it('replaces barcodes on update and frees the old ones', async () => {
    const created = await request(app).post(`${api}/products`).set('Authorization', `Bearer ${manager}`).send(product());
    const id = created.body.product.id as string;
    const updated = await request(app)
      .patch(`${api}/products/${id}`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ barcodes: ['NEW-CODE-1'] });
    expect(updated.body.product.barcodes).toEqual(['NEW-CODE-1']);

    const old = await request(app).get(`${api}/products/by-barcode/8901234500012`).set('Authorization', `Bearer ${manager}`);
    expect(old.status).toBe(404);
  });

  it('forbids a cashier from creating or editing products but lets them read', async () => {
    const write = await request(app).post(`${api}/products`).set('Authorization', `Bearer ${cashier}`).send(product());
    expect(write.status).toBe(403);
    const read = await request(app).get(`${api}/products`).set('Authorization', `Bearer ${cashier}`);
    expect(read.status).toBe(200);
  });

  it('keeps products of another business invisible', async () => {
    const created = await request(app).post(`${api}/products`).set('Authorization', `Bearer ${manager}`).send(product());
    const outsider = await createTenant(prisma, 'other-mart');
    const outsiderToken = await tokenFor(app, outsider, 'manager');

    const res = await request(app).get(`${api}/products/${created.body.product.id}`).set('Authorization', `Bearer ${outsiderToken}`);
    expect(res.status).toBe(404);
  });
});

describe('categories and brands', () => {
  it('creates nested categories and refuses a move that would create a cycle', async () => {
    const root = await request(app).post(`${api}/categories`).set('Authorization', `Bearer ${manager}`).send({ name: 'Grocery' });
    const child = await request(app)
      .post(`${api}/categories`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ name: 'Soaps', parentId: root.body.category.id });
    expect(child.status).toBe(201);

    const cycle = await request(app)
      .patch(`${api}/categories/${root.body.category.id}`)
      .set('Authorization', `Bearer ${manager}`)
      .send({ parentId: child.body.category.id });
    expect(cycle.status).toBe(400);
  });

  it('refuses a duplicate root category name, which the database alone would allow', async () => {
    await request(app).post(`${api}/categories`).set('Authorization', `Bearer ${manager}`).send({ name: 'Dairy' });
    const dup = await request(app).post(`${api}/categories`).set('Authorization', `Bearer ${manager}`).send({ name: 'Dairy' });
    expect(dup.status).toBe(409);
  });

  it('creates brands and refuses duplicates', async () => {
    const first = await request(app).post(`${api}/brands`).set('Authorization', `Bearer ${manager}`).send({ name: 'Patanjali' });
    expect(first.status).toBe(201);
    const dup = await request(app).post(`${api}/brands`).set('Authorization', `Bearer ${manager}`).send({ name: 'Patanjali' });
    expect(dup.status).toBe(409);
  });

  it('attaches a product to a category and brand that belong to the business', async () => {
    const category = await request(app).post(`${api}/categories`).set('Authorization', `Bearer ${manager}`).send({ name: 'Personal care' });
    const brand = await request(app).post(`${api}/brands`).set('Authorization', `Bearer ${manager}`).send({ name: 'Nimcare' });
    const res = await request(app)
      .post(`${api}/products`)
      .set('Authorization', `Bearer ${manager}`)
      .send(product({ categoryId: category.body.category.id, brandId: brand.body.brand.id }));
    expect(res.status).toBe(201);
    expect(res.body.product.categoryId).toBe(category.body.category.id);
  });
});

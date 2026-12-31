import { describe, expect, it } from 'vitest';
import { productCreateSchema, productUpdateSchema } from '../../src/modules/products/products.schemas.js';
import { adjustmentSchema } from '../../src/modules/inventory/inventory.schemas.js';

const valid = {
  sku: 'SOAP-100',
  name: 'Neem Soap 100g',
  mrp: '45.00',
  sellingPrice: '40.00',
  gstRate: 18,
  barcodes: ['8901234500012'],
};

describe('product create schema', () => {
  it('applies defaults and normalises numeric GST and price input', () => {
    const parsed = productCreateSchema.parse(valid);
    expect(parsed.gstRate).toBe('18');
    expect(parsed.unit).toBe('PCS');
    expect(parsed.trackBatches).toBe(false);
    expect(parsed.purchasePrice).toBe('0');
  });

  it('refuses a selling price above MRP', () => {
    const result = productCreateSchema.safeParse({ ...valid, sellingPrice: '50.00' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.message).toBe('Selling price cannot exceed MRP');
      expect(result.error.issues[0]?.path).toEqual(['sellingPrice']);
    }
  });

  it('accepts a selling price equal to MRP', () => {
    expect(productCreateSchema.safeParse({ ...valid, sellingPrice: '45' }).success).toBe(true);
  });

  it('rejects malformed barcodes and HSN codes', () => {
    expect(productCreateSchema.safeParse({ ...valid, barcodes: ['no spaces allowed'] }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...valid, hsnCode: '12' }).success).toBe(false);
    expect(productCreateSchema.safeParse({ ...valid, hsnCode: '2106' }).success).toBe(true);
  });
});

describe('product update schema', () => {
  it('requires at least one field', () => {
    expect(productUpdateSchema.safeParse({}).success).toBe(false);
    expect(productUpdateSchema.safeParse({ isActive: false }).success).toBe(true);
  });

  it('allows clearing the category with null', () => {
    expect(productUpdateSchema.parse({ categoryId: null }).categoryId).toBeNull();
  });
});

describe('stock adjustment schema', () => {
  const base = { productId: '6f1c7a52-3c1d-4f0e-9a4b-2d6b8e1f0a11', type: 'ADJUSTMENT', quantityDelta: '-2.5' };

  it('accepts a signed count adjustment', () => {
    expect(adjustmentSchema.parse(base).quantityDelta).toBe('-2.5');
  });

  it('rejects a zero adjustment and a malformed expiry date', () => {
    expect(adjustmentSchema.safeParse({ ...base, quantityDelta: '0' }).success).toBe(false);
    expect(adjustmentSchema.safeParse({ ...base, expiryDate: '2026-02-30' }).success).toBe(false);
    expect(adjustmentSchema.safeParse({ ...base, expiryDate: '2026-12-31' }).success).toBe(true);
  });

  it('rejects movement types that are posted by other modules', () => {
    expect(adjustmentSchema.safeParse({ ...base, type: 'SALE' }).success).toBe(false);
  });
});

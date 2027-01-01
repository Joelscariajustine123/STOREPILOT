import { Prisma } from '@prisma/client';
import type { Database } from '../../database/prisma.js';
import { AppError } from '../../common/errors/app-error.js';
import { compareMoney } from '../../common/validation/decimal.js';
import type { AuthPrincipal } from '../auth/auth.types.js';
import type { AuditService } from '../audit/audit.service.js';
import type {
  ProductCreateInput,
  ProductUpdateInput,
  categoryCreateSchema,
  categoryUpdateSchema,
  listProductsQuery,
} from './products.schemas.js';
import type { z } from 'zod';

const productInclude = {
  barcodes: { select: { code: true }, orderBy: { code: 'asc' } },
  prices: {
    select: { mrp: true },
    orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }],
    take: 1,
  },
} satisfies Prisma.ProductInclude;

type ProductRow = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

/** API view of a product. Money and GST are returned as two-decimal strings. */
export function toProductView(product: ProductRow) {
  const mrp = product.prices[0]?.mrp ?? product.sellingPrice;
  return {
    id: product.id,
    sku: product.sku,
    name: product.name,
    description: product.description,
    categoryId: product.categoryId,
    brandId: product.brandId,
    hsnCode: product.hsnCode,
    gstRate: product.gstRate.toFixed(2),
    mrp: mrp.toFixed(2),
    sellingPrice: product.sellingPrice.toFixed(2),
    purchasePrice: product.purchasePrice.toFixed(2),
    unit: product.unit,
    trackBatches: product.trackBatches,
    isActive: product.isActive,
    barcodes: product.barcodes.map((b) => b.code),
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
  };
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'P2002';
}

/**
 * Catalogue management: categories, brands and products with barcodes and prices.
 * Every query is scoped to the caller's business. Prices are kept as history:
 * a new ProductPrice row is written whenever MRP or selling price changes.
 */
export class ProductsService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  // ---- Categories -------------------------------------------------------

  async listCategories(actor: AuthPrincipal) {
    const rows = await this.db.category.findMany({
      where: { businessId: actor.businessId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, parentId: true },
    });
    return { items: rows };
  }

  async createCategory(actor: AuthPrincipal, input: z.infer<typeof categoryCreateSchema>, ip?: string) {
    if (input.parentId) await this.requireCategory(actor.businessId, input.parentId);
    await this.assertCategoryNameFree(actor.businessId, input.parentId ?? null, input.name);
    const created = await this.db.category.create({
      data: { businessId: actor.businessId, name: input.name, parentId: input.parentId ?? null },
      select: { id: true, name: true, parentId: true },
    });
    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'category.create',
      entityType: 'Category',
      entityId: created.id,
      after: created,
      ipAddress: ip,
    });
    return created;
  }

  async updateCategory(actor: AuthPrincipal, id: string, input: z.infer<typeof categoryUpdateSchema>, ip?: string) {
    const current = await this.requireCategory(actor.businessId, id);
    const nextParent = input.parentId === undefined ? current.parentId : input.parentId;
    const nextName = input.name ?? current.name;

    if (nextParent) {
      if (nextParent === id) throw AppError.badRequest('A category cannot be its own parent');
      await this.requireCategory(actor.businessId, nextParent);
      await this.assertNotDescendant(actor.businessId, id, nextParent);
    }
    if (nextParent !== current.parentId || nextName !== current.name) {
      await this.assertCategoryNameFree(actor.businessId, nextParent, nextName, id);
    }

    const updated = await this.db.category.update({
      where: { id },
      data: { name: nextName, parentId: nextParent },
      select: { id: true, name: true, parentId: true },
    });
    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'category.update',
      entityType: 'Category',
      entityId: id,
      before: current,
      after: updated,
      ipAddress: ip,
    });
    return updated;
  }

  private async requireCategory(businessId: string, id: string) {
    const category = await this.db.category.findFirst({
      where: { id, businessId },
      select: { id: true, name: true, parentId: true },
    });
    if (!category) throw AppError.notFound('Category not found');
    return category;
  }

  private async assertCategoryNameFree(businessId: string, parentId: string | null, name: string, exceptId?: string) {
    // Unique indexes treat NULL parents as distinct, so check root names explicitly.
    const clash = await this.db.category.findFirst({
      where: { businessId, parentId, name, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
      select: { id: true },
    });
    if (clash) throw AppError.conflict('A category with this name already exists here');
  }

  /** Walks up from `candidateParent`; refuses if it reaches `id` (which would create a cycle). */
  private async assertNotDescendant(businessId: string, id: string, candidateParent: string) {
    let cursor: string | null = candidateParent;
    const seen = new Set<string>();
    while (cursor && !seen.has(cursor)) {
      if (cursor === id) throw AppError.badRequest('A category cannot be moved under one of its own sub-categories');
      seen.add(cursor);
      const row: { parentId: string | null } | null = await this.db.category.findFirst({
        where: { id: cursor, businessId },
        select: { parentId: true },
      });
      cursor = row?.parentId ?? null;
    }
  }

  // ---- Brands -----------------------------------------------------------

  async listBrands(actor: AuthPrincipal) {
    const rows = await this.db.brand.findMany({
      where: { businessId: actor.businessId },
      orderBy: { name: 'asc' },
      select: { id: true, name: true },
    });
    return { items: rows };
  }

  async createBrand(actor: AuthPrincipal, name: string, ip?: string) {
    try {
      const created = await this.db.brand.create({
        data: { businessId: actor.businessId, name },
        select: { id: true, name: true },
      });
      await this.audit.record({
        businessId: actor.businessId,
        userId: actor.userId,
        action: 'brand.create',
        entityType: 'Brand',
        entityId: created.id,
        after: created,
        ipAddress: ip,
      });
      return created;
    } catch (err) {
      if (isUniqueViolation(err)) throw AppError.conflict('A brand with this name already exists');
      throw err;
    }
  }

  // ---- Products ---------------------------------------------------------

  async list(actor: AuthPrincipal, query: z.infer<typeof listProductsQuery>) {
    const where: Prisma.ProductWhereInput = {
      businessId: actor.businessId,
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.brandId ? { brandId: query.brandId } : {}),
      ...(query.active === undefined ? {} : { isActive: query.active }),
      ...(query.q
        ? {
            OR: [
              { name: { contains: query.q } },
              { sku: { contains: query.q } },
              { barcodes: { some: { code: query.q } } },
            ],
          }
        : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.product.findMany({
        where,
        include: productInclude,
        orderBy: { name: 'asc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.db.product.count({ where }),
    ], { isolationLevel: 'ReadCommitted' });
    return { items: rows.map(toProductView), page: query.page, pageSize: query.pageSize, total };
  }

  async get(actor: AuthPrincipal, id: string) {
    const product = await this.db.product.findFirst({
      where: { id, businessId: actor.businessId },
      include: productInclude,
    });
    if (!product) throw AppError.notFound('Product not found');
    return toProductView(product);
  }

  async findByBarcode(actor: AuthPrincipal, code: string) {
    const link = await this.db.barcode.findFirst({
      where: { businessId: actor.businessId, code },
      select: { productId: true },
    });
    if (!link) throw AppError.notFound('No product has this barcode');
    return this.get(actor, link.productId);
  }

  async create(actor: AuthPrincipal, input: ProductCreateInput, ip?: string) {
    await this.requireReferences(actor.businessId, input.categoryId, input.brandId);
    try {
      const created = await this.db.product.create({
        data: {
          businessId: actor.businessId,
          sku: input.sku,
          name: input.name,
          description: input.description ?? null,
          categoryId: input.categoryId ?? null,
          brandId: input.brandId ?? null,
          hsnCode: input.hsnCode ?? null,
          gstRate: input.gstRate,
          purchasePrice: input.purchasePrice,
          sellingPrice: input.sellingPrice,
          unit: input.unit,
          trackBatches: input.trackBatches,
          barcodes: {
            create: input.barcodes.map((code) => ({ businessId: actor.businessId, code })),
          },
          prices: { create: { mrp: input.mrp, sellingPrice: input.sellingPrice } },
        },
        include: productInclude,
      });
      const view = toProductView(created);
      await this.audit.record({
        businessId: actor.businessId,
        userId: actor.userId,
        action: 'product.create',
        entityType: 'Product',
        entityId: created.id,
        after: view,
        ipAddress: ip,
      });
      return view;
    } catch (err) {
      if (isUniqueViolation(err)) throw AppError.conflict('The SKU or one of the barcodes is already in use');
      throw err;
    }
  }

  async update(actor: AuthPrincipal, id: string, input: ProductUpdateInput, ip?: string) {
    const existing = await this.db.product.findFirst({
      where: { id, businessId: actor.businessId },
      include: productInclude,
    });
    if (!existing) throw AppError.notFound('Product not found');
    const before = toProductView(existing);

    await this.requireReferences(actor.businessId, input.categoryId, input.brandId);

    const currentMrp = before.mrp;
    const nextMrp = input.mrp ?? currentMrp;
    const nextSelling = input.sellingPrice ?? before.sellingPrice;
    if (compareMoney(nextSelling, nextMrp) > 0) {
      throw AppError.badRequest('Selling price cannot exceed MRP', {
        path: 'sellingPrice',
      });
    }

    if (input.trackBatches !== undefined && input.trackBatches !== existing.trackBatches) {
      const moved = await this.db.stockMovement.count({ where: { productId: id } });
      if (moved > 0) throw AppError.conflict('Batch tracking cannot change after stock movements exist');
    }

    const priceChanged =
      compareMoney(nextMrp, currentMrp) !== 0 || compareMoney(nextSelling, before.sellingPrice) !== 0;

    try {
      await this.db.$transaction(async (tx) => {
        await tx.product.update({
          where: { id },
          data: {
            sku: input.sku,
            name: input.name,
            description: input.description,
            categoryId: input.categoryId,
            brandId: input.brandId,
            hsnCode: input.hsnCode,
            gstRate: input.gstRate,
            purchasePrice: input.purchasePrice,
            sellingPrice: input.sellingPrice,
            unit: input.unit,
            trackBatches: input.trackBatches,
            isActive: input.isActive,
          },
        });
        if (input.barcodes) {
          await tx.barcode.deleteMany({ where: { productId: id } });
          if (input.barcodes.length > 0) {
            await tx.barcode.createMany({
              data: input.barcodes.map((code) => ({ productId: id, businessId: actor.businessId, code })),
            });
          }
        }
        if (priceChanged) {
          await tx.productPrice.create({ data: { productId: id, mrp: nextMrp, sellingPrice: nextSelling } });
        }
      }, { isolationLevel: 'ReadCommitted' });
    } catch (err) {
      if (isUniqueViolation(err)) throw AppError.conflict('The SKU or one of the barcodes is already in use');
      throw err;
    }

    const after = await this.get(actor, id);
    await this.audit.record({
      businessId: actor.businessId,
      userId: actor.userId,
      action: 'product.update',
      entityType: 'Product',
      entityId: id,
      before,
      after,
      ipAddress: ip,
    });
    return after;
  }

  private async requireReferences(businessId: string, categoryId?: string | null, brandId?: string | null) {
    if (categoryId) await this.requireCategory(businessId, categoryId);
    if (brandId) {
      const brand = await this.db.brand.findFirst({ where: { id: brandId, businessId }, select: { id: true } });
      if (!brand) throw AppError.notFound('Brand not found');
    }
  }
}

/**
 * Creates a demo store for trying out the POS and owner apps: business, MAIN branch, owner account,
 * categories, 20 grocery products with barcodes, prices and opening stock.
 *
 * Pass the owner password through an environment variable, never on the command line:
 *   DEMO_OWNER_EMAIL=owner@demo.example DEMO_OWNER_NAME="Demo Owner" DEMO_OWNER_PASSWORD='...' \
 *   npm run demo:seed
 *
 * Optional: DEMO_BUSINESS_CODE (default "demo"), DEMO_BUSINESS_NAME (default "Demo Store").
 * The MAIN branch has a fixed id (DEMO_BRANCH_ID) so the POS build can be pointed at it.
 * Refuses to run if the business code already exists. Requires the RBAC seed (npm run db:seed).
 */
import { z } from 'zod';
import { createPrismaClient } from '../src/database/prisma-client.js';
import { hashPassword } from '../src/common/security/password.js';
import { emailSchema, passwordSchema } from '../src/modules/auth/auth.schemas.js';

/** Fixed id of the demo MAIN branch. The POS build uses this as BRANCH_ID. */
export const DEMO_BRANCH_ID = '6d3f1a2e-8b4c-4f5a-9e7d-0d3a0c0de001';

const env = z
  .object({
    DEMO_BUSINESS_CODE: z.string().trim().toLowerCase().min(2).max(40).regex(/^[a-z0-9-]+$/).default('demo'),
    DEMO_BUSINESS_NAME: z.string().trim().min(1).max(160).default('Demo Store'),
    DEMO_OWNER_EMAIL: emailSchema,
    DEMO_OWNER_NAME: z.string().trim().min(1).max(120),
    DEMO_OWNER_PASSWORD: passwordSchema,
  })
  .parse(process.env);

interface DemoProduct {
  sku: string;
  name: string;
  category: string;
  barcode: string;
  unit: string;
  gstRate: string;
  hsnCode: string;
  mrp: string;
  sellingPrice: string;
  openingStock: string;
}

const CATEGORIES = ['Grocery', 'Dairy', 'Beverages', 'Snacks', 'Personal care', 'Household'] as const;

const PRODUCTS: DemoProduct[] = [
  { sku: 'DEMO-001', name: 'Basmati Rice 5 kg', category: 'Grocery', barcode: '8900000000011', unit: 'KG', gstRate: '5', hsnCode: '1006', mrp: '450.00', sellingPrice: '420.00', openingStock: '40' },
  { sku: 'DEMO-002', name: 'Toor Dal 1 kg', category: 'Grocery', barcode: '8900000000028', unit: 'KG', gstRate: '0', hsnCode: '0713', mrp: '180.00', sellingPrice: '165.00', openingStock: '40' },
  { sku: 'DEMO-003', name: 'Sunflower Oil 1 L', category: 'Grocery', barcode: '8900000000035', unit: 'L', gstRate: '5', hsnCode: '1512', mrp: '160.00', sellingPrice: '150.00', openingStock: '30' },
  { sku: 'DEMO-004', name: 'Sugar 1 kg', category: 'Grocery', barcode: '8900000000042', unit: 'KG', gstRate: '5', hsnCode: '1701', mrp: '50.00', sellingPrice: '46.00', openingStock: '60' },
  { sku: 'DEMO-005', name: 'Wheat Flour 5 kg', category: 'Grocery', barcode: '8900000000059', unit: 'KG', gstRate: '5', hsnCode: '1101', mrp: '260.00', sellingPrice: '240.00', openingStock: '30' },
  { sku: 'DEMO-006', name: 'Iodised Salt 1 kg', category: 'Grocery', barcode: '8900000000066', unit: 'KG', gstRate: '0', hsnCode: '2501', mrp: '25.00', sellingPrice: '22.00', openingStock: '50' },
  { sku: 'DEMO-007', name: 'Tea Powder 500 g', category: 'Beverages', barcode: '8900000000073', unit: 'PCS', gstRate: '5', hsnCode: '0902', mrp: '330.00', sellingPrice: '305.00', openingStock: '25' },
  { sku: 'DEMO-008', name: 'Instant Coffee 100 g', category: 'Beverages', barcode: '8900000000080', unit: 'PCS', gstRate: '18', hsnCode: '2101', mrp: '299.00', sellingPrice: '275.00', openingStock: '20' },
  { sku: 'DEMO-009', name: 'Full Cream Milk 1 L', category: 'Dairy', barcode: '8900000000097', unit: 'L', gstRate: '0', hsnCode: '0401', mrp: '68.00', sellingPrice: '66.00', openingStock: '40' },
  { sku: 'DEMO-010', name: 'Paneer 200 g', category: 'Dairy', barcode: '8900000000103', unit: 'PCS', gstRate: '5', hsnCode: '0406', mrp: '95.00', sellingPrice: '90.00', openingStock: '15' },
  { sku: 'DEMO-011', name: 'Butter 100 g', category: 'Dairy', barcode: '8900000000110', unit: 'PCS', gstRate: '12', hsnCode: '0405', mrp: '58.00', sellingPrice: '55.00', openingStock: '25' },
  { sku: 'DEMO-012', name: 'Curd 400 g', category: 'Dairy', barcode: '8900000000127', unit: 'PCS', gstRate: '5', hsnCode: '0403', mrp: '40.00', sellingPrice: '38.00', openingStock: '25' },
  { sku: 'DEMO-013', name: 'Bread Loaf 400 g', category: 'Grocery', barcode: '8900000000134', unit: 'PCS', gstRate: '0', hsnCode: '1905', mrp: '45.00', sellingPrice: '42.00', openingStock: '20' },
  { sku: 'DEMO-014', name: 'Family Pack Biscuits', category: 'Snacks', barcode: '8900000000141', unit: 'PCS', gstRate: '18', hsnCode: '1905', mrp: '60.00', sellingPrice: '55.00', openingStock: '30' },
  { sku: 'DEMO-015', name: 'Potato Chips 100 g', category: 'Snacks', barcode: '8900000000158', unit: 'PCS', gstRate: '12', hsnCode: '2005', mrp: '20.00', sellingPrice: '20.00', openingStock: '60' },
  { sku: 'DEMO-016', name: 'Cola 750 ml', category: 'Beverages', barcode: '8900000000165', unit: 'PCS', gstRate: '28', hsnCode: '2202', mrp: '50.00', sellingPrice: '48.00', openingStock: '36' },
  { sku: 'DEMO-017', name: 'Mineral Water 1 L', category: 'Beverages', barcode: '8900000000172', unit: 'PCS', gstRate: '18', hsnCode: '2201', mrp: '20.00', sellingPrice: '20.00', openingStock: '48' },
  { sku: 'DEMO-018', name: 'Bath Soap 100 g', category: 'Personal care', barcode: '8900000000189', unit: 'PCS', gstRate: '18', hsnCode: '3401', mrp: '45.00', sellingPrice: '40.00', openingStock: '40' },
  { sku: 'DEMO-019', name: 'Dishwash Liquid 500 ml', category: 'Household', barcode: '8900000000196', unit: 'PCS', gstRate: '18', hsnCode: '3401', mrp: '120.00', sellingPrice: '110.00', openingStock: '20' },
  { sku: 'DEMO-020', name: 'Toothpaste 150 g', category: 'Personal care', barcode: '8900000000202', unit: 'PCS', gstRate: '18', hsnCode: '3306', mrp: '110.00', sellingPrice: '99.00', openingStock: '30' },
];

const REORDER_LEVEL = '10';

/** Brand ("company") of each demo product, so the brand filter has something to show. */
const BRAND_BY_SKU: Record<string, string> = {
  'DEMO-001': 'Amrit Foods', 'DEMO-002': 'Amrit Foods', 'DEMO-003': 'Sunrise Oils',
  'DEMO-004': 'Amrit Foods', 'DEMO-005': 'Amrit Foods', 'DEMO-006': 'Amrit Foods',
  'DEMO-007': 'Kettle Gold', 'DEMO-008': 'Kettle Gold', 'DEMO-009': 'Sunrise Dairy',
  'DEMO-010': 'Sunrise Dairy', 'DEMO-011': 'Sunrise Dairy', 'DEMO-012': 'Sunrise Dairy',
  'DEMO-013': 'Bakehouse', 'DEMO-014': 'Nova Snacks', 'DEMO-015': 'Nova Snacks',
  'DEMO-016': 'Fizzline', 'DEMO-017': 'Fizzline', 'DEMO-018': 'CleanCo',
  'DEMO-019': 'CleanCo', 'DEMO-020': 'CleanCo',
};
const BRANDS = [...new Set(Object.values(BRAND_BY_SKU))].sort();

async function main(): Promise<void> {
  const prisma = createPrismaClient(process.env.DATABASE_URL ?? '');
  try {
    const existing = await prisma.business.findUnique({ where: { code: env.DEMO_BUSINESS_CODE } });
    if (existing) throw new Error(`Business code "${env.DEMO_BUSINESS_CODE}" already exists; nothing changed.`);

    const ownerRole = await prisma.role.findFirst({ where: { businessId: null, key: 'OWNER' } });
    if (!ownerRole) throw new Error('System roles are missing. Run "npm run db:seed" first.');

    const passwordHash = await hashPassword(env.DEMO_OWNER_PASSWORD);
    await prisma.$transaction(async (tx) => {
      const business = await tx.business.create({ data: { code: env.DEMO_BUSINESS_CODE, name: env.DEMO_BUSINESS_NAME } });
      const branch = await tx.branch.create({
        data: { id: DEMO_BRANCH_ID, businessId: business.id, code: 'MAIN', name: 'Main branch' },
      });
      await tx.user.create({
        data: {
          businessId: business.id,
          roleId: ownerRole.id,
          email: env.DEMO_OWNER_EMAIL,
          name: env.DEMO_OWNER_NAME,
          passwordHash,
        },
      });

      const brandIds = new Map<string, string>();
      for (const name of BRANDS) {
        const brand = await tx.brand.create({ data: { businessId: business.id, name } });
        brandIds.set(name, brand.id);
      }

      const categoryIds = new Map<string, string>();
      for (const name of CATEGORIES) {
        const category = await tx.category.create({ data: { businessId: business.id, name } });
        categoryIds.set(name, category.id);
      }

      for (const item of PRODUCTS) {
        const product = await tx.product.create({
          data: {
            businessId: business.id,
            categoryId: categoryIds.get(item.category) ?? null,
            brandId: brandIds.get(BRAND_BY_SKU[item.sku] ?? '') ?? null,
            sku: item.sku,
            name: item.name,
            hsnCode: item.hsnCode,
            gstRate: item.gstRate,
            sellingPrice: item.sellingPrice,
            unit: item.unit,
            barcodes: { create: [{ businessId: business.id, code: item.barcode }] },
            prices: { create: { mrp: item.mrp, sellingPrice: item.sellingPrice } },
          },
        });
        await tx.inventory.create({
          data: { branchId: branch.id, productId: product.id, quantity: item.openingStock, reorderLevel: REORDER_LEVEL },
        });
      }
    });

    console.log(`Created demo store "${env.DEMO_BUSINESS_NAME}" (code: ${env.DEMO_BUSINESS_CODE}).`);
    console.log(`Owner account: ${env.DEMO_OWNER_EMAIL}`);
    console.log(`Products: ${PRODUCTS.length}. Main branch id: ${DEMO_BRANCH_ID}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

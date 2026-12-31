import { Router, type RequestHandler } from 'express';
import type { Request } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { requirePermissions } from '../../common/middleware/authorization.js';
import type { ProductsService } from './products.service.js';
import {
  brandCreateSchema,
  categoryCreateSchema,
  categoryUpdateSchema,
  listProductsQuery,
  productCreateSchema,
  productUpdateSchema,
} from './products.schemas.js';

function actorOf(req: Request) {
  if (!req.auth) throw AppError.unauthorized();
  return req.auth;
}

/** Catalogue endpoints: categories, brands, products, barcodes and prices. */
export function createProductsRouter(service: ProductsService, authenticate: RequestHandler): Router {
  const router = Router();
  router.use('/categories', authenticate);
  router.use('/brands', authenticate);
  router.use('/products', authenticate);

  /**
   * @openapi
   * /api/v1/categories:
   *   get:
   *     summary: List categories (flat, with parent references)
   *     tags: [Catalogue]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Categories }
   */
  router.get('/categories', requirePermissions('product:read'), async (req, res) => {
    res.json(await service.listCategories(actorOf(req)));
  });

  /**
   * @openapi
   * /api/v1/categories:
   *   post:
   *     summary: Create a category, optionally under a parent
   *     tags: [Catalogue]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       201: { description: Category created }
   *       409: { description: Name already used under this parent }
   */
  router.post('/categories', requirePermissions('product:write'), async (req, res) => {
    const category = await service.createCategory(actorOf(req), categoryCreateSchema.parse(req.body), req.ip);
    res.status(201).json({ category });
  });

  /**
   * @openapi
   * /api/v1/categories/{id}:
   *   patch:
   *     summary: Rename or move a category (cycles are refused)
   *     tags: [Catalogue]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Updated category }
   *       400: { description: Would create a cycle or self-parent }
   */
  router.patch('/categories/:id', requirePermissions('product:write'), async (req, res) => {
    const category = await service.updateCategory(
      actorOf(req),
      String(req.params['id'] ?? ''),
      categoryUpdateSchema.parse(req.body),
      req.ip,
    );
    res.json({ category });
  });

  /**
   * @openapi
   * /api/v1/brands:
   *   get:
   *     summary: List brands
   *     tags: [Catalogue]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Brands }
   */
  router.get('/brands', requirePermissions('product:read'), async (req, res) => {
    res.json(await service.listBrands(actorOf(req)));
  });

  /**
   * @openapi
   * /api/v1/brands:
   *   post:
   *     summary: Create a brand
   *     tags: [Catalogue]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       201: { description: Brand created }
   *       409: { description: Brand name already exists }
   */
  router.post('/brands', requirePermissions('product:write'), async (req, res) => {
    const { name } = brandCreateSchema.parse(req.body);
    const brand = await service.createBrand(actorOf(req), name, req.ip);
    res.status(201).json({ brand });
  });

  /**
   * @openapi
   * /api/v1/products:
   *   get:
   *     summary: Search and list products (name, SKU, barcode, category, brand, active)
   *     tags: [Catalogue]
   *     security: [{ bearerAuth: [] }]
   *     parameters:
   *       - { in: query, name: q, schema: { type: string } }
   *       - { in: query, name: categoryId, schema: { type: string, format: uuid } }
   *       - { in: query, name: brandId, schema: { type: string, format: uuid } }
   *       - { in: query, name: active, schema: { type: string, enum: [true, false] } }
   *     responses:
   *       200: { description: Paged products }
   */
  router.get('/products', requirePermissions('product:read'), async (req, res) => {
    res.json(await service.list(actorOf(req), listProductsQuery.parse(req.query)));
  });

  /**
   * @openapi
   * /api/v1/products:
   *   post:
   *     summary: Create a product with barcodes and an opening price
   *     tags: [Catalogue]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       201: { description: Product created }
   *       400: { description: Validation error (e.g. selling price above MRP) }
   *       409: { description: SKU or barcode already in use }
   */
  router.post('/products', requirePermissions('product:write'), async (req, res) => {
    const product = await service.create(actorOf(req), productCreateSchema.parse(req.body), req.ip);
    res.status(201).json({ product });
  });

  /**
   * @openapi
   * /api/v1/products/by-barcode/{code}:
   *   get:
   *     summary: Resolve a scanned barcode to its product
   *     tags: [Catalogue]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Product }
   *       404: { description: No product has this barcode }
   */
  router.get('/products/by-barcode/:code', requirePermissions('product:read'), async (req, res) => {
    const product = await service.findByBarcode(actorOf(req), String(req.params['code'] ?? ''));
    res.json({ product });
  });

  /**
   * @openapi
   * /api/v1/products/{id}:
   *   get:
   *     summary: Get one product
   *     tags: [Catalogue]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Product }
   *       404: { description: Not found in this business }
   */
  router.get('/products/:id', requirePermissions('product:read'), async (req, res) => {
    res.json({ product: await service.get(actorOf(req), String(req.params['id'] ?? '')) });
  });

  /**
   * @openapi
   * /api/v1/products/{id}:
   *   patch:
   *     summary: Update a product. Changing MRP or selling price records a price history row.
   *     tags: [Catalogue]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Updated product }
   *       400: { description: Validation error }
   *       409: { description: Conflict (SKU or barcode in use, or batch tracking locked) }
   */
  router.patch('/products/:id', requirePermissions('product:write'), async (req, res) => {
    const product = await service.update(
      actorOf(req),
      String(req.params['id'] ?? ''),
      productUpdateSchema.parse(req.body),
      req.ip,
    );
    res.json({ product });
  });

  return router;
}

import express, { Router, type Request, type RequestHandler } from 'express';
import { AppError } from '../../common/errors/app-error.js';
import { requirePermissions } from '../../common/middleware/authorization.js';
import { hasImageSignature, parseInvoiceText } from './invoice-parser.js';
import { OcrUnavailableError, type OcrEngine } from './ocr.engine.js';

/** Largest invoice photo accepted, in bytes. */
export const MAX_INVOICE_IMAGE_BYTES = 8 * 1024 * 1024;

/**
 * Reads a supplier invoice photo and returns suggested values. Nothing is saved: the user checks
 * the suggestions and then records the purchase through the normal purchase endpoint.
 */
export function createOcrRouter(engine: OcrEngine, authenticate: RequestHandler): Router {
  const router = Router();
  router.use('/ocr', authenticate);

  /**
   * @openapi
   * /api/v1/ocr/purchase-invoice:
   *   post:
   *     summary: Read a supplier invoice image and suggest invoice number, date and total
   *     description: Send the raw image bytes with Content-Type image/png or image/jpeg (max 8 MB). Requires purchase:write. Returns 503 when the OCR program is not installed.
   *     tags: [OCR]
   *     security: [{ bearerAuth: [] }]
   *     responses:
   *       200: { description: Recognised text and suggestions }
   *       400: { description: Not an image, or empty }
   *       413: { description: Image too large }
   *       503: { description: OCR program unavailable }
   */
  router.post(
    '/ocr/purchase-invoice',
    requirePermissions('purchase:write'),
    express.raw({ type: ['image/png', 'image/jpeg'], limit: MAX_INVOICE_IMAGE_BYTES }),
    async (req: Request, res) => {
      const image: unknown = req.body;
      if (!Buffer.isBuffer(image) || image.length === 0) {
        throw AppError.badRequest('Send the invoice as image/png or image/jpeg');
      }
      if (!hasImageSignature(image)) throw AppError.badRequest('The file is not a PNG or JPEG image');

      let text: string;
      try {
        text = await engine.recognise(image);
      } catch (e) {
        if (e instanceof OcrUnavailableError) {
          throw new AppError(503, 'OCR_UNAVAILABLE', e.message);
        }
        throw e;
      }
      res.json({ text, suggestion: parseInvoiceText(text) });
    },
  );

  return router;
}

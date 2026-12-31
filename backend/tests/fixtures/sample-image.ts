import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** A rendered supplier invoice (PNG) used to test real OCR. */
export const sampleImage = (): Buffer =>
  readFileSync(fileURLToPath(new URL('./supplier-invoice-sample.png', import.meta.url)));

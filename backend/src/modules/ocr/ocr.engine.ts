import { spawn } from 'node:child_process';

/** Turns an image into plain text. Kept as an interface so tests can supply a fixed result. */
export interface OcrEngine {
  recognise(image: Buffer): Promise<string>;
}

/** The OCR program is not installed or did not run. Mapped to HTTP 503 by the route. */
export class OcrUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OcrUnavailableError';
  }
}

const MAX_OUTPUT_BYTES = 1024 * 1024;

/**
 * Runs the Tesseract command-line program. The image goes in on stdin, so no temporary
 * files are written and no shell is involved. The run is killed after [timeoutMs].
 */
export class TesseractEngine implements OcrEngine {
  constructor(
    private readonly binary = 'tesseract',
    private readonly timeoutMs = 20_000,
  ) {}

  recognise(image: Buffer): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.binary, ['stdin', 'stdout', '-l', 'eng', '--psm', '6'], {
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      const out: Buffer[] = [];
      let outBytes = 0;
      let err = '';
      let settled = false;

      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn();
      };

      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        finish(() => reject(new OcrUnavailableError('Text recognition took too long')));
      }, this.timeoutMs);

      child.stdout.on('data', (chunk: Buffer) => {
        outBytes += chunk.length;
        if (outBytes > MAX_OUTPUT_BYTES) {
          child.kill('SIGKILL');
          finish(() => reject(new OcrUnavailableError('Recognised text is too large')));
          return;
        }
        out.push(chunk);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        if (err.length < 2000) err += chunk.toString('utf8');
      });
      child.on('error', (e: NodeJS.ErrnoException) => {
        finish(() =>
          reject(
            new OcrUnavailableError(
              e.code === 'ENOENT' ? 'The OCR program (tesseract) is not installed' : `OCR program failed to start: ${e.code ?? 'unknown'}`,
            ),
          ),
        );
      });
      child.on('close', (code) => {
        finish(() => {
          if (code === 0) resolve(Buffer.concat(out).toString('utf8'));
          else reject(new OcrUnavailableError(`OCR program exited with code ${code}: ${err.trim().slice(0, 200)}`));
        });
      });

      child.stdin.on('error', () => {
        // The process exited before reading all input; the close handler reports the failure.
      });
      child.stdin.end(image);
    });
  }
}

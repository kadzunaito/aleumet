// Memory-only document extraction.
import { Worker } from 'node:worker_threads';
import { MAX_FILE, PublicError, validateFilename } from './contracts.mjs';

export function extractDocument(file, signal = new AbortController().signal) {
  if (!file?.buffer?.length) throw new PublicError('EMPTY_FILE');
  if (file.buffer.length > MAX_FILE) throw new PublicError('FILE_TOO_LARGE', 413);
  const extension = validateFilename(file.originalname);
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new PublicError('CANCELLED', 499));
    const worker = new Worker(new URL('./extract-worker.mjs', import.meta.url), {
      workerData: { buffer: file.buffer, extension },
      resourceLimits: { maxOldGenerationSizeMb: 192, maxYoungGenerationSizeMb: 32 },
      stdout: true, stderr: true,
    });
    // Parser output may contain source material: discard rather than log.
    worker.stdout.resume(); worker.stderr.resume();
    let settled = false;
    const finish = (error, data) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      void worker.terminate();
      error ? reject(error) : resolve(data);
    };
    const abort = () => finish(new PublicError('CANCELLED', 499));
    const timer = setTimeout(() => finish(new PublicError('EXTRACTION_TIMEOUT', 408)), 20000);
    signal.addEventListener('abort', abort, { once: true });
    worker.once('message', result => result.ok ? finish(null, result.data) : finish(new PublicError(result.code)));
    worker.once('error', () => finish(new PublicError('INVALID_DOCUMENT')));
    worker.once('exit', () => { if (!settled) finish(new PublicError('INVALID_DOCUMENT')); });
  });
}

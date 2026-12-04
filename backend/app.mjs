import express from 'express';
import helmet from 'helmet';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { fileURLToPath } from 'node:url';
import { extractDocument } from './extract.mjs';
import { providerConfig, simplify } from './ai.mjs';
import { MAX_FILE, PublicError, validateRequest } from './contracts.mjs';

export function createApp(options = {}) {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY === '1' || process.env.VERCEL === '1') app.set('trust proxy', 1);
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"], imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"], objectSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.get('/api/status', (_req, res) => {
    try { const { provider, model } = providerConfig(); res.json({ ready: true, provider, model }); }
    catch { res.json({ ready: false, provider: ['groq', 'gemini'].includes(process.env.AI_PROVIDER) ? process.env.AI_PROVIDER : 'openai' }); }
  });
  const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: 'draft-8', legacyHeaders: false, handler: (_req, res) => res.status(429).json({ code: 'RATE_LIMIT' }) });
  app.use('/api', (req, _res, next) => {
    // Same-origin browser requests only; no permissive CORS and no credentials.
    const origin = req.get('origin');
    const allowed = process.env.WEB_ORIGIN ? [process.env.WEB_ORIGIN] : ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173'];
    // Vercel supplies exact deployment URLs. Never trust an arbitrary Host.
    if (process.env.VERCEL === '1') {
      for (const host of [process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]) {
        if (host && /^[a-z0-9.-]+$/i.test(host)) allowed.push(`https://${host}`);
      }
    }
    if (origin && !allowed.includes(origin)) return next(new PublicError('ORIGIN_DENIED', 403));
    next();
  }, limiter);
  app.use(express.json({ limit: '256kb', type: 'application/json' }));
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE, files: 1, fields: 1, parts: 2, fieldSize: 16 } });
  let active = 0;
  const capacity = (_req, res, next) => {
    if (active >= 3) return next(new PublicError('SERVER_BUSY', 503));
    active++;
    let released = false;
    const release = () => { if (!released) { released = true; active--; } };
    res.once('finish', release); res.once('close', release);
    next();
  };
  async function run(req, res, action) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 115000);
    const disconnect = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', disconnect);
    if (res.destroyed || req.aborted) controller.abort();
    try {
      const result = await action(controller.signal);
      if (controller.signal.aborted && !res.destroyed) throw new PublicError('AI_TIMEOUT', 504);
      if (!res.destroyed) res.json(result);
    } finally { clearTimeout(timeout); res.removeListener('close', disconnect); }
  }
  app.post('/api/extract', capacity, upload.single('document'), async (req, res) => {
    try {
      if (req.body?.consent !== 'true') throw new PublicError('CONSENT_REQUIRED');
      await run(req, res, signal => (options.extract || extractDocument)(req.file, signal));
    } finally {
      // No disk storage, history, analytics, or content logging.
      if (req.file?.buffer) req.file.buffer.fill(0);
      req.file = undefined;
    }
  });
  app.post('/api/simplify', capacity, async (req, res) => {
    const input = validateRequest(req.body || {});
    try { await run(req, res, signal => (options.simplify || simplify)(input, signal)); }
    finally { req.body = undefined; }
  });
  app.use('/api', (_req, res) => res.status(404).json({ code: 'NOT_FOUND' }));
  const dist = fileURLToPath(new URL('../dist', import.meta.url));
  app.use(express.static(dist));
  app.get('/', (_req, res) => res.sendFile(`${dist}/index.html`));
  app.use((error, _req, res, _next) => {
    // Never return provider payloads, filenames, extracted text, stack traces, or keys.
    const code = error instanceof PublicError ? error.code : error instanceof multer.MulterError ? (error.code === 'LIMIT_FILE_SIZE' ? 'FILE_TOO_LARGE' : 'INVALID_UPLOAD') : error.type === 'entity.too.large' ? 'TEXT_TOO_LONG' : error instanceof SyntaxError ? 'INVALID_REQUEST' : 'SERVER_ERROR';
    const status = error instanceof PublicError ? error.status : code === 'FILE_TOO_LARGE' || code === 'TEXT_TOO_LONG' ? 413 : ['INVALID_UPLOAD', 'INVALID_REQUEST'].includes(code) ? 400 : 500;
    if (!res.headersSent && !res.destroyed) res.status(status).json({ code });
  });
  return app;
}

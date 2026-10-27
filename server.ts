import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { EventEmitter } from 'events';
import apiRouter from './server/routes/api';
import { assertVqcServerIsolation } from './server/config/environmentIsolation';

dotenv.config();
EventEmitter.defaultMaxListeners = 50;

const PORT = parseInt(process.env.PORT || '3000', 10);

export async function createApp() {
  assertVqcServerIsolation();
  const isProd = process.env.NODE_ENV === 'production';
  const app = express();
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Mount API router
  app.use('/api', apiRouter);

  if (!isProd && process.env.NODE_ENV !== 'test') {
    // Development mode with Vite middleware
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else if (isProd || process.env.NODE_ENV === 'test') {
    // Production & Hermetic Test static serving
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  return app;
}

const isTestRun =
  process.env.NODE_ENV === 'test' ||
  process.argv.some((arg) => arg.includes('test')) ||
  process.env.VQC_OFFLINE_TEST_AUTH === '1';

if (!isTestRun) {
  createApp()
    .then((app) => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`[VQC Server] Running at http://0.0.0.0:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('[VQC Server Error]', err);
      process.exit(1);
    });
}

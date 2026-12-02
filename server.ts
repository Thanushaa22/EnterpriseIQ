import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createApiApp } from './server/app.ts';
import { env } from './server/config/env.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BLOCKED_PATH_PATTERNS = [
  /^\/\.(env|git|dockerignore|gitignore)/i,
  /^\/(server|workspace|drizzle)(\/|$)/i,
  /^\/(package\.json|bun\.lock|tsconfig\.json|vite\.config\.ts|Dockerfile|docker-compose\.yml|render\.yaml|metadata\.json)$/i,
];

async function startServer(): Promise<void> {
  const app = createApiApp();
  const isProd = env.NODE_ENV === 'production';

  // Explicitly block direct HTTP access to sensitive dotfiles, configs, or server code
  app.use((req, res, next) => {
    const cleanPath = req.path;
    if (BLOCKED_PATH_PATTERNS.some((pattern) => pattern.test(cleanPath))) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
      return;
    }
    next();
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir, { index: false, dotfiles: 'deny' }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const portFlagIndex = process.argv.indexOf('--port');
  const cliPortRaw =
    portFlagIndex >= 0 ? Number.parseInt(process.argv[portFlagIndex + 1] ?? '', 10) : NaN;
  const listenPort = Number.isInteger(cliPortRaw) && cliPortRaw > 0 ? cliPortRaw : env.PORT;

  app.listen(listenPort, '0.0.0.0', () => {
    console.log(
      `[EnterpriseIQ] Server listening on http://0.0.0.0:${listenPort} (${env.NODE_ENV})`,
    );
  });
}

startServer().catch((error) => {
  console.error('[EnterpriseIQ] Failed to start server:', error);
  process.exit(1);
});

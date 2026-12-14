import 'dotenv/config';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { publicRouter } from './src/server/routes/public.ts';
import { academicRouter } from './src/server/routes/academic.ts';
import { assessmentsRouter } from './src/server/routes/assessments.ts';
import { setupRealtimeServer } from './src/server/realtime.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = 3000;

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '4mb' }));

  // API routes
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'sala-virtual' });
  });

  app.use('/api/public', publicRouter);
  app.use('/api', academicRouter);
  app.use('/api', assessmentsRouter);

  const httpServer = http.createServer(app);
  setupRealtimeServer(httpServer);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`SALA VIRTUAL server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});

import path from 'path';
import { readFile } from 'node:fs/promises';
import { defineConfig, loadEnv } from 'vite';
import type { Connect } from 'vite';
import react from '@vitejs/plugin-react';

const previewCategories: Connect.NextHandleFunction = async (req, res, next) => {
    if (req.url?.split('?')[0] !== '/preview-categories.local.json') return next();
    try {
        const data = await readFile(path.resolve(__dirname, 'preview-categories.json.local'));
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(data);
    } catch {
        res.statusCode = 404;
        res.end();
    }
};

export default defineConfig(({ mode }) => {
    const env = loadEnv(mode, '.', '');
    return {
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [react(), {
        name: 'local-phone-preview-categories',
        configureServer: server => { server.middlewares.use(previewCategories); },
        configurePreviewServer: server => { server.middlewares.use(previewCategories); },
      }],
      define: {
        'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
        'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY)
      },
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});

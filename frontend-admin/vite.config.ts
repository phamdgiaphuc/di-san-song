import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

const MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'serve-shared-tour-images',
      configureServer(server) {
        const sharedImagesDir = path.resolve(__dirname, '../frontend-web/src/assets/images');
        server.middlewares.use('/src/assets/images', (req, res, next) => {
          const rawPath = (req.url || '').split('?')[0];
          const filename = path.basename(decodeURIComponent(rawPath));
          const ext = path.extname(filename).toLowerCase();
          const mime = MIME_BY_EXT[ext];
          if (!filename || !mime) {
            next();
            return;
          }
          const fullPath = path.resolve(sharedImagesDir, filename);
          if (!fullPath.startsWith(sharedImagesDir) || !fs.existsSync(fullPath)) {
            next();
            return;
          }
          res.setHeader('Content-Type', mime);
          res.setHeader('Cache-Control', 'public, max-age=3600');
          fs.createReadStream(fullPath).pipe(res);
        });
      },
    },
  ],
  server: {
    port: 3001,
    host: '0.0.0.0',
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8001',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://127.0.0.1:8001',
        changeOrigin: true,
      },
    },
  },
});

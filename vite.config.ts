import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIRS = ['assets', 'boards', 'pieces'];
const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
};

/** Раздаёт assets/, boards/ и pieces/ из корня проекта в dev и копирует их в dist при сборке. */
function rootAssetsPlugin(): Plugin {
  return {
    name: 'gambit-root-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url || '').split('?')[0]);
        for (const dir of ROOT_DIRS) {
          if (!url.startsWith(`/${dir}/`)) continue;
          const rel = url.slice(1).split('/').filter((p) => p && p !== '.' && p !== '..');
          if (rel.length !== url.slice(1).split('/').length) break;
          const filePath = path.join(server.config.root, ...rel);
          try {
            if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
              const ext = path.extname(filePath).toLowerCase();
              res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
              res.setHeader('Cache-Control', 'public, max-age=3600');
              fs.createReadStream(filePath).pipe(res);
              return;
            }
          } catch {
            /* ignore */
          }
          break;
        }
        next();
      });
    },
    closeBundle() {
      const outDir = path.resolve(process.cwd(), 'dist');
      for (const dir of ROOT_DIRS) {
        const src = path.resolve(process.cwd(), dir);
        const dest = path.join(outDir, dir);
        if (fs.existsSync(src)) {
          fs.mkdirSync(dest, { recursive: true });
          fs.cpSync(src, dest, { recursive: true });
        }
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), rootAssetsPlugin()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: '127.0.0.1',
    watch: {
      ignored: ['**/src-tauri/**', '**/legacy-ref/**', '**/legacy_ref/**', '**/boards/**', '**/pieces/**', '**/engine/**', '**/assets/**'],
    },
  },
  build: {
    target: 'chrome110',
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
  },
});

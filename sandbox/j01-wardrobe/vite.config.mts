import { defineConfig, type Plugin } from 'vite';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./', import.meta.url));
const project = fileURLToPath(new URL('../../', import.meta.url));

/** Candidate garments are opt-in; the actor and locomotion always use published assets. */
function localWardrobeAssets(): Plugin {
  const files = new Map([
    ['/wearables.glb', process.env.J01_WARDROBE_PACK],
    ['/wearables-before.glb', process.env.J01_WARDROBE_BEFORE_PACK],
  ]);
  return {
    name: 'explicit-j01-wardrobe-candidates',
    configureServer(server) {
      server.middlewares.use('/j01-assets', async (req, res) => {
        if (req.method !== 'GET' || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '')) {
          res.writeHead(404).end();
          return;
        }
        const path = req.url?.split('?')[0] ?? '';
        if (path === '/config.json') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
            .end(JSON.stringify({ wearables: !!files.get('/wearables.glb'), beforeFit: !!files.get('/wearables-before.glb') }));
          return;
        }
        const source = files.get(path);
        if (!source) { res.writeHead(404).end('No explicit candidate garment pack configured'); return; }
        try {
          const asset = await readFile(resolve(project, source));
          res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Cache-Control': 'no-store' }).end(asset);
        } catch (error) {
          res.writeHead((error as NodeJS.ErrnoException).code === 'ENOENT' ? 404 : 500).end('Candidate garment pack unavailable');
        }
      });
    },
  };
}

export default defineConfig({
  root,
  publicDir: fileURLToPath(new URL('../../public', import.meta.url)),
  plugins: [localWardrobeAssets()],
  server: { host: '127.0.0.1', port: 5296, strictPort: true, fs: { allow: [project] } },
  build: { outDir: '.cache/dist', target: 'es2022' },
});

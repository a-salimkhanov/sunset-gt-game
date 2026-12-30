// Draws the track map: node tools/map.mjs [out.svg]
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  const { trackMap } = await server.ssrLoadModule('/src/debug/map.ts');
  const { svg, info } = trackMap();
  if (process.argv[2]) writeFileSync(process.argv[2], svg);
  console.log(info);
} finally {
  await server.close();
}

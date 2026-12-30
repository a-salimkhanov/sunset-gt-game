// node run.mjs <module.ts> [args...] : loads a TS module through vite and calls its default export
import { createServer } from 'vite';
const root = process.cwd();
const server = await createServer({ root, server: { middlewareMode: true, ws: false, hmr: false, fs: { strict: false }, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  const m = await server.ssrLoadModule(process.argv[2]);
  await m.default(process.argv.slice(3));
} finally { await server.close(); }

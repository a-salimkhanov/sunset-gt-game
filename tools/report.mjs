// Prints the physics figures of every car: npm run report
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  const { report } = await server.ssrLoadModule('/src/debug/report.ts');
  console.log(report(process.argv.slice(2)));
} finally {
  await server.close();
}

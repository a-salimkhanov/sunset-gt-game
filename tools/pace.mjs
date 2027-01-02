// Writes what a lap of every car on every track takes by the autopilot's plan, s, to worker/pace.json: the server
// refuses laps far below it. Run it again after a change to the physics, a car or a track (and raise TIMES_VERSION).
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  const { paces } = await server.ssrLoadModule('/src/debug/pace.ts');
  const rows = Object.entries(paces()).map(([track, cars]) => `  "${track}": { ${Object.entries(cars).map(([car, t]) => `"${car}": ${t.toFixed(1)}`).join(', ')} }`);
  writeFileSync(new URL('../worker/pace.json', import.meta.url), `{\n${rows.join(',\n')}\n}\n`);
  console.log(rows.join('\n'));
} finally {
  await server.close();
}

// Lets autopilots of three strengths drive every licence test and writes their times
// to src/career/medals.json. Run it again after a change to the physics, the autopilot or the track.
import { writeFileSync } from 'node:fs';
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  const { computeMedals } = await server.ssrLoadModule('/src/career/licences.ts');
  const { TRACKS } = await server.ssrLoadModule('/src/data/tracks/index.ts');
  const { Track } = await server.ssrLoadModule('/src/track/track.ts');
  const { RacingLine } = await server.ssrLoadModule('/src/track/line.ts');
  const track = new Track(TRACKS[0]);
  const medals = computeMedals(track, new RacingLine(track));
  const rows = Object.entries(medals).map(([id, t]) => `  "${id}": [${t.map((v) => v.toFixed(2)).join(', ')}]`);
  writeFileSync(new URL('../src/career/medals.json', import.meta.url), `{\n${rows.join(',\n')}\n}\n`);
  console.log(rows.join('\n'));
} finally {
  await server.close();
}

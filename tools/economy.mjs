// Plays the career without driving and prints when things happen: node tools/economy.mjs [seed] [nori|piko] [saver|tuner]
import { createServer } from 'vite';

const server = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  const { simulate } = await server.ssrLoadModule('/src/career/economy.ts');
  const { TRACKS } = await server.ssrLoadModule('/src/data/tracks/index.ts');
  const { Track } = await server.ssrLoadModule('/src/track/track.ts');
  const { RacingLine } = await server.ssrLoadModule('/src/track/line.ts');
  const lines = Object.fromEntries(TRACKS.map((t) => [t.id, new RacingLine(new Track(t))]));
  const lineOf = (id) => lines[id];
  const h = (v) => (v === null ? '   -' : v.toFixed(2).padStart(6));
  const [seed, first, style] = process.argv.slice(2);
  if (seed) for (const e of simulate(lineOf, Number(seed), 60, first ?? 'nori', style).log) console.log(`${h(e.hours)} h  race ${String(e.races).padStart(3)}  ${String(e.credits).padStart(7)} cr  ${e.what}`);
  else {
    console.log('seed first style  part   2nd car (races)  new car   B      A      S     Rook (races), hours of play');
    for (let s = 1; s <= 3; s++)
      for (const [f, style] of [['nori', 'saver'], ['nori', 'tuner'], ['piko', 'tuner']]) {
        const m = simulate(lineOf, s, 60, f, style);
        console.log(`${String(s).padStart(4)} ${f} ${style} ${h(m.firstPart)} ${h(m.secondCar)} (${m.racesToSecondCar})   ${h(m.newCar)} ${m.licences.map(h).join(' ')} ${h(m.rook)} (${m.racesToRook})`);
      }
  }
} finally {
  await server.close();
}

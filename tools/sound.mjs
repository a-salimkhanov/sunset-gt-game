// Figures of every synthesised sound: npm run sound [-- <folder for WAV files>]
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';

const wav = (samples, rate) => {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + samples.length * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return b;
};

const server = await createServer({ server: { middlewareMode: true, ws: false, hmr: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  const { soundReport } = await server.ssrLoadModule('/src/audio/report.ts');
  const t = performance.now();
  const { text, sounds } = soundReport();
  console.log(text, `\n${sounds.length} sounds in ${(performance.now() - t).toFixed(0)} ms`);
  const dir = process.argv[2];
  if (dir) {
    mkdirSync(dir, { recursive: true });
    for (const s of sounds) writeFileSync(join(dir, `${s.name}.wav`), wav(s.samples, s.rate));
  }
} finally {
  await server.close();
}

import { S, W, makeCarState } from '../core/carstate';
import { CARS, carById } from '../data/cars';
import { gravelKit } from '../sim/gravel';
import { Surface } from '../sim/types';
import { band, peak, rms, spectrum } from './dsp';
import { LOOP_RATE, engineLoop, layerSpeeds } from './engine-synth';
import { CarSound } from './mixer';
import { HIT_NAMES, LOOP_NAMES, RATE, renderHit, renderLoop } from './samples';
import { voiceOf } from './voices';

/** Mean frequency of a power spectrum, Hz: how bright a sound is. */
export function centroid(power: Float32Array, rate: number): number {
  let a = 0, b = 0;
  power.forEach((p, i) => {
    a += p * i;
    b += p;
  });
  return ((a / b) * rate) / 2 / power.length;
}

/** Largest step between neighbours, and the step across the seam of a loop. */
export function steps(x: Float32Array): { inside: number; seam: number } {
  let inside = 0;
  for (let i = 1; i < x.length; i++) inside = Math.max(inside, Math.abs(x[i] - x[i - 1]));
  return { inside, seam: Math.abs(x[0] - x[x.length - 1]) };
}

/** Repeats a loop until it holds `n` samples. */
export const tile = (x: Float32Array, n: number): Float32Array => Float32Array.from({ length: n }, (_, i) => x[i % x.length]);

/** Power of the strongest bin near a frequency. */
export function lineAt(power: Float32Array, rate: number, hz: number): number {
  const at = (hz * 2 * power.length) / rate;
  let m = 0;
  for (let i = Math.max(1, Math.floor(at) - 1); i <= Math.ceil(at) + 1; i++) m = Math.max(m, power[i] ?? 0);
  return m;
}

/** Share of the tone that is not at multiples of the firing rate: what makes a V8 rumble and a six sing. */
export function offFire(power: Float32Array, rate: number, cycleHz: number, cylinders: number): number {
  let fire = 0, off = 0;
  for (let k = 1; k <= cylinders * 8; k++) {
    if (k % cylinders) off += lineAt(power, rate, k * cycleHz);
    else fire += lineAt(power, rate, k * cycleHz);
  }
  return off / (fire + off);
}

/** What a car under full throttle sounds like on a surface: gains of its loops. They all have the same loudness, so a gain is a level. */
export function mixOn(id: string, surface: Surface, speed: number, slide: number): Record<'engine' | 'gravel' | 'plough' | 'stones' | 'lugs' | 'deck' | 'squeal' | 'scrub' | 'road' | 'wind', number> {
  const spec = gravelKit(carById(id)), m = new CarSound(spec, voiceOf(spec.model)), s = makeCarState();
  s[S.rpm] = spec.engine.limiterRpm * 0.8;
  s[S.gear] = 3;
  s[S.speed] = speed;
  s[S.engineTorque] = 400;
  for (let i = 0; i < 4; i++) {
    s[S.wheel + i * S.wheelStride + W.surface] = surface;
    s[S.wheel + i * S.wheelStride + W.slide] = slide;
  }
  m.update(s, 1 / 60);
  return { engine: Math.hypot(...m.open), gravel: m.gravel, plough: m.plough, stones: m.stones, lugs: m.lugs, deck: m.deck, squeal: Math.hypot(...m.squeal), scrub: m.scrub, road: m.road, wind: m.wind };
}

/** Figures and samples of every sound, for tools/sound.mjs. */
export function soundReport(): { text: string; sounds: { name: string; rate: number; samples: Float32Array }[] } {
  const sounds: { name: string; rate: number; samples: Float32Array }[] = [], lines: string[] = [];
  for (const { id, model, engine } of CARS) {
    const voice = voiceOf(model), n = voice.fire.length;
    lines.push(`${id}: ${n} cylinders`, '   rpm load  fire Hz  peak  <200 200-800 0.8-2.5k >2.5k  centroid  off-fire %  crest  seam/inside');
    for (const load of [1, 0] as const)
      for (const want of layerSpeeds(engine.idleRpm, engine.limiterRpm)) {
        const { samples, rpm } = engineLoop(voice, want, load, 1);
        const p = spectrum(tile(samples, 32768)), f = (rpm / 120) * n;
        const s = steps(samples);
        let strongest = 0;
        for (let i = 1; i < p.length; i++) if (p[i] > p[strongest]) strongest = i;
        const pc = (a: number, b: number): string => (band(p, LOOP_RATE, a, b) * 100).toFixed(0).padStart(5);
        lines.push(`${rpm.toFixed(0).padStart(6)} ${load ? 'open' : 'shut'} ${f.toFixed(0).padStart(7)} ${((strongest * LOOP_RATE) / 32768).toFixed(0).padStart(6)} ${pc(0, 200)} ${pc(200, 800)}  ${pc(800, 2500)} ${pc(2500, 16000)} ${centroid(p, LOOP_RATE).toFixed(0).padStart(8)} ${(offFire(p, LOOP_RATE, rpm / 120, n) * 100).toFixed(0).padStart(10)} ${(peak(samples) / rms(samples)).toFixed(1).padStart(10)} ${s.seam.toFixed(3)}/${s.inside.toFixed(3)}`);
        sounds.push({ name: `${id}-${Math.round(rpm)}-${load ? 'open' : 'shut'}`, rate: LOOP_RATE, samples });
      }
  }
  lines.push('loops and hits: peak, rms, <200, 200-800, 0.8-2.5k, >2.5k, centroid, seam/inside');
  for (const [names, make] of [[LOOP_NAMES, renderLoop], [HIT_NAMES, renderHit]] as const)
    for (const name of names) {
      const samples = (make as (n: string) => Float32Array)(name), p = spectrum(samples), s = steps(samples);
      lines.push(`${name.padEnd(9)} ${peak(samples).toFixed(2)} ${rms(samples).toFixed(3)} ${[[0, 200], [200, 800], [800, 2500], [2500, 16000]].map(([a, b]) => (band(p, RATE, a, b) * 100).toFixed(0).padStart(4)).join(' ')} ${centroid(p, RATE).toFixed(0).padStart(6)} ${s.seam.toFixed(3)}/${s.inside.toFixed(3)}`);
      sounds.push({ name, rate: RATE, samples });
    }
  const db = (v: number): string => (v > 0.001 ? (20 * Math.log10(v)).toFixed(0) : '-').padStart(7);
  lines.push('fjell with the gravel kit at full throttle, dB against its engine', 'road      km/h slide  gravel  plough  stones    lugs    deck  squeal   scrub    road    wind   tyres');
  for (const [name, surface] of [['gravel', Surface.Gravel], ['tarmac', Surface.Asphalt], ['bridge', Surface.Planks]] as const)
    for (const kmh of [30, 60, 90, 130, 170])
      for (const slide of [0, 0.8]) {
        const { engine, ...m } = mixOn('fjell', surface, kmh / 3.6, slide), { wind, ...tyres } = m;
        lines.push(`${name.padEnd(8)} ${String(kmh).padStart(5)} ${slide.toFixed(1).padStart(5)} ${[...Object.values(tyres), wind, Math.hypot(...Object.values(tyres))].map((v) => db(v / engine)).join(' ')}`);
      }
  return { text: lines.join('\n'), sounds };
}

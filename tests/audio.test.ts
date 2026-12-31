import { describe, expect, it } from 'vitest';
import { band, mean, peak, rms, spectrum } from '../src/audio/dsp';
import { LOOP_RATE, LOOP_RMS, engineLoop, layerSpeeds, type EngineLoop } from '../src/audio/engine-synth';
import { CarSound, HitGate, crossfade, hear, type Ears, type Heard } from '../src/audio/mixer';
import { centroid, lineAt, mixOn, offFire, steps, tile } from '../src/audio/report';
import { HIT_NAMES, LOOP_NAMES, RATE, renderHit, renderLoop, tunnelImpulse } from '../src/audio/samples';
import { VOICES, voiceOf } from '../src/audio/voices';
import { S, W, makeCarState } from '../src/core/carstate';
import { CARS, carById } from '../src/data/cars';
import { gravelKit } from '../src/sim/gravel';
import { Surface } from '../src/sim/types';

const loopsOf = (id: string, load: 0 | 1): EngineLoop[] => {
  const { model, engine } = carById(id);
  return layerSpeeds(engine.idleRpm, engine.limiterRpm).map((rpm) => engineLoop(voiceOf(model), rpm, load, 7));
};

describe('engine recordings', () => {
  it('every car has a voice of its own with the right number of cylinders', () => {
    const cylinders: Record<string, number> = { nori: 3, piko: 4, tarn: 4, vela: 6, fjell: 4, corvo: 6, ostra: 8, rook: 6 };
    for (const c of CARS) expect(voiceOf(c.model).fire.length, c.id).toBe(cylinders[c.id]);
    expect(new Set(Object.values(VOICES).map((v) => JSON.stringify(v))).size).toBe(CARS.length);
  });

  it.each(CARS.map((c) => c.id))('%s: tone follows the revs, no clicks, no overload, no hiss', (id) => {
    const cylinders = voiceOf(carById(id).model).fire.length;
    for (const load of [0, 1] as const)
      for (const { samples, rpm } of loopsOf(id, load)) {
        const name = `${id} ${rpm.toFixed(0)} ${load}`, p = spectrum(tile(samples, 32768));
        // The strongest partial is a multiple of the turning engine, half a turn at the finest.
        let top = 1;
        for (let i = 1; i < p.length; i++) if (p[i] > p[top]) top = i;
        const order = (top * LOOP_RATE) / 32768 / (rpm / 120);
        expect(Math.abs(order - Math.round(order)) * (rpm / 120), name).toBeLessThan(1.6);
        // Most of the tone sits on multiples of the firing rate.
        expect(offFire(p, LOOP_RATE, rpm / 120, cylinders), name).toBeLessThan(0.7);
        expect(lineAt(p, LOOP_RATE, (rpm / 120) * cylinders), name).toBeGreaterThan(0);
        const { seam, inside } = steps(samples);
        expect(seam, name).toBeLessThanOrEqual(inside);
        expect(peak(samples), name).toBeLessThanOrEqual(0.9);
        expect(rms(samples), name).toBeCloseTo(LOOP_RMS, 1);
        expect(Math.abs(mean(samples)), name).toBeLessThan(0.005);
        expect(band(p, LOOP_RATE, 5000, 16000), name).toBeLessThan(0.02);
      }
  });

  it('a V8 rumbles between its firing notes, a straight six does not', () => {
    const rumble = (id: string): number => loopsOf(id, 1).reduce((s, { samples, rpm }) => s + offFire(spectrum(tile(samples, 32768)), LOOP_RATE, rpm / 120, voiceOf(carById(id).model).fire.length), 0);
    expect(rumble('ostra')).toBeGreaterThan(rumble('vela') * 4);
  });

  it('full throttle is brighter than a closed one', () => {
    for (const { id } of CARS) {
      const mid = (load: 0 | 1): number => centroid(spectrum(tile(loopsOf(id, load)[5].samples, 32768)), LOOP_RATE);
      expect(mid(1), id).toBeGreaterThan(mid(0) * 1.05);
    }
  });

  it.each(['vela', 'fjell', 'ostra'])('%s: loudness has no steps while the revs climb', (id) => {
    const loops = loopsOf(id, 1), speeds = loops.map((l) => l.rpm);
    const levels: number[] = [];
    for (let rpm = speeds[0]; rpm < speeds.at(-1)!; rpm *= 1.045) {
      // Same as the browser: both loops run at the same engine speed, in step with each other.
      const out = new Float32Array(16000);
      crossfade(speeds, rpm, (i, g) => {
        const { samples } = loops[i], rate = rpm / loops[i].rpm;
        for (let k = 0; k < out.length; k++) {
          const at = (k * rate) % samples.length, j = Math.floor(at), t = at - j;
          out[k] += g * (samples[j] * (1 - t) + samples[(j + 1) % samples.length] * t);
        }
      });
      levels.push(20 * Math.log10(rms(out)));
    }
    const jumps = levels.slice(1).map((v, i) => Math.abs(v - levels[i]));
    expect(Math.max(...jumps)).toBeLessThan(1.6);
    expect(Math.max(...levels) - Math.min(...levels)).toBeLessThan(3.5);
  });
});

describe('other sounds', () => {
  it.each(LOOP_NAMES)('%s repeats without a click', (name) => {
    const x = renderLoop(name), { seam, inside } = steps(x);
    expect(seam).toBeLessThanOrEqual(inside);
    expect(peak(x)).toBeLessThanOrEqual(0.9);
    expect(Math.abs(mean(x))).toBeLessThan(0.005);
    expect(band(spectrum(x), RATE, 6000, 16000)).toBeLessThan(0.05);
  });

  it.each(HIT_NAMES)('%s starts and ends in silence', (name) => {
    const x = renderHit(name);
    expect(Math.abs(x[0])).toBeLessThan(0.001);
    expect(Math.abs(x.at(-1)!)).toBeLessThan(0.001);
    expect(peak(x)).toBeLessThanOrEqual(0.81);
  });

  it('the echo of the tunnel has unit energy, differs left and right and dies away', () => {
    const l = tunnelImpulse(44100, 0), r = tunnelImpulse(44100, 1);
    expect(l.reduce((s, v) => s + v * v, 0)).toBeCloseTo(1, 3);
    expect(l.some((v, i) => Math.abs(v - r[i]) > 1e-3)).toBe(true);
    expect(rms(l.subarray(-4410))).toBeLessThan(rms(l.subarray(0, 4410)) * 0.05);
  });
});

describe('mix of a car', () => {
  const vela = carById('vela'), fjell = carById('fjell');
  const state = (patch: Partial<Record<'rpm' | 'gear' | 'speed' | 'engineTorque', number>>, wheels: { slide?: number; surface?: number } = {}): ReturnType<typeof makeCarState> => {
    const s = makeCarState();
    s[S.gear] = 3;
    for (const [k, v] of Object.entries(patch)) s[S[k as 'rpm']] = v;
    for (let i = 0; i < 4; i++) {
      s[S.wheel + i * S.wheelStride + W.slide] = wheels.slide ?? 0;
      s[S.wheel + i * S.wheelStride + W.surface] = wheels.surface ?? 0;
    }
    return s;
  };
  const sum = (a: Float32Array): number => a.reduce((x, y) => x + y, 0);

  it('pulls loudly on the throttle and mumbles off it', () => {
    const m = new CarSound(vela, voiceOf(vela.model));
    m.update(state({ rpm: 5000, engineTorque: 230, speed: 30 }), 1 / 60);
    const on = sum(m.open);
    expect(m.open.filter((g) => g > 0)).toHaveLength(2);
    m.update(state({ rpm: 5000, engineTorque: -30, speed: 30 }), 1 / 60);
    expect(sum(m.open)).toBe(0);
    expect(sum(m.shut)).toBeLessThan(on * 0.7);
  });

  it('a gear change knocks once, a jump in the replay does not', () => {
    const m = new CarSound(vela, voiceOf(vela.model));
    const at = (gear: number): number => {
      m.update(state({ rpm: 5000, gear }), 1 / 60);
      return m.shift;
    };
    expect([at(2), at(3), at(3), at(0), at(4)].map((v) => v > 0)).toEqual([false, true, false, false, true]);
    const far = state({ rpm: 5000, gear: 1 });
    far[S.x] = 300;
    m.update(far, 1 / 60);
    expect(m.shift).toBe(0);
  });

  it('the turbo spools up, whistles and lets go exactly once', () => {
    const m = new CarSound(fjell, voiceOf(fjell.model));
    for (let i = 0; i < 90; i++) m.update(state({ rpm: 6000, engineTorque: 400 }), 1 / 60);
    expect(m.boost).toBeGreaterThan(0.8);
    expect(m.whistle).toBeGreaterThan(0.02);
    let puffs = 0;
    for (let i = 0; i < 60; i++) {
      m.update(state({ rpm: 5500, engineTorque: -40 }), 1 / 60);
      if (m.blowoff) puffs++;
    }
    expect(puffs).toBe(1);
    const na = new CarSound(vela, voiceOf(vela.model));
    for (let i = 0; i < 90; i++) na.update(state({ rpm: 6000, engineTorque: 400 }), 1 / 60);
    expect(na.whistle).toBe(0);
  });

  it('tyres sing on asphalt, not on grass and not in the air', () => {
    const m = new CarSound(vela, voiceOf(vela.model));
    const of = (surface: number, slide: number): CarSound => (m.update(state({ rpm: 4000, speed: 25 }, { slide, surface }), 1 / 60), m);
    expect(of(0, 0.05).squeal[1]).toBe(0);
    const soft = of(0, 0.4).squeal[1], softPitch = m.squealRate[1];
    expect(of(0, 0.9).squeal[1]).toBeGreaterThan(soft);
    expect(m.squealRate[1]).toBeLessThan(softPitch);
    expect(of(2, 0.9).squeal[1]).toBe(0);
    expect(m.grass).toBeGreaterThan(0.3);
    expect(of(1, 0).kerb).toBeGreaterThan(0.3);
    expect(of(-1, 1).squeal[1] + m.road + m.grass).toBe(0);
  });

  it('gravel rushes and rattles instead of singing', () => {
    const m = new CarSound(vela, voiceOf(vela.model));
    const of = (surface: number, slide: number, speed = 25): CarSound => (m.update(state({ rpm: 4000, speed }, { slide, surface }), 1 / 60), m);
    const asphalt = of(Surface.Asphalt, 0.9);
    expect(asphalt.gravel + asphalt.plough + asphalt.stones + asphalt.lugs).toBe(0);
    const { road } = of(Surface.Asphalt, 0);
    of(Surface.Gravel, 0);
    const rolling = { gravel: m.gravel, stones: m.stones };
    expect(m.squeal[0] + m.squeal[1] + m.scrub + m.plough).toBe(0);
    expect(m.gravel).toBeGreaterThan(0.3);
    expect(m.road).toBeLessThan(road);
    of(Surface.Gravel, 0.9);
    expect(m.squeal[0] + m.squeal[1] + m.scrub).toBe(0);
    expect(m.plough).toBeGreaterThan(0.3);
    expect(m.stones).toBeGreaterThan(rolling.stones * 1.5);
    of(Surface.Gravel, 0, 40);
    expect(m.gravel).toBeGreaterThan(rolling.gravel);
    expect(of(-1, 0.9).gravel + m.plough + m.stones).toBe(0);
    expect(of(Surface.Gravel, 0, 0).gravel + m.stones).toBe(0);
  });

  it('on gravel the tyres are heard over the engine but do not drown it, and tarmac sounds different', () => {
    const db = (v: number, engine: number): number => 20 * Math.log10(v / engine);
    for (const { id } of CARS) {
      const tyres = (surface: Surface, kmh: number, slide: number): number => {
        const { engine, wind: _, ...m } = mixOn(id, surface, kmh / 3.6, slide);
        return db(Math.hypot(...Object.values(m)), engine);
      };
      expect(tyres(Surface.Gravel, 90, 0), id).toBeGreaterThan(-9);
      expect(tyres(Surface.Gravel, 90, 0), id).toBeLessThan(-1);
      expect(tyres(Surface.Gravel, 90, 0.8), id).toBeGreaterThan(tyres(Surface.Gravel, 90, 0) + 1.5);
      expect(tyres(Surface.Gravel, 170, 0.8), id).toBeLessThan(3);
      expect(tyres(Surface.Gravel, 90, 0), id).toBeGreaterThan(tyres(Surface.Gravel, 30, 0) + 5);
      // Into the village: the rush stops, the tread growls, all in all quieter.
      expect(tyres(Surface.Asphalt, 90, 0), id).toBeLessThan(tyres(Surface.Gravel, 90, 0) - 2);
    }
    const bright = (n: 'gravel' | 'lugs'): number => centroid(spectrum(renderLoop(n)), RATE);
    expect(bright('gravel')).toBeGreaterThan(bright('lugs') * 2);
  });

  it('a timber bridge rumbles instead of rushing, and no tyre sings on it', () => {
    const deck = mixOn('vela', Surface.Planks, 22, 0.8), road = mixOn('vela', Surface.Gravel, 22, 0.8);
    expect(deck.gravel + deck.plough + deck.stones + deck.squeal + deck.lugs).toBe(0);
    expect(deck.deck).toBeGreaterThan(0.4);
    expect(road.deck + mixOn('vela', Surface.Asphalt, 22, 0.8).deck).toBe(0);
    // Heavier and darker than the stones.
    const tone = (n: 'gravel' | 'deck'): number => centroid(spectrum(renderLoop(n)), RATE);
    expect(tone('deck')).toBeLessThan(tone('gravel') * 0.6);
  });

  it('the growl of a gravel tyre follows the speed', () => {
    const x = renderLoop('lugs'), p = spectrum(x);
    let top = 1;
    for (let i = 1; i < p.length; i++) if (p[i] > p[top]) top = i;
    // Blocks 0.124 m apart at 20 m/s.
    expect((top * RATE) / 2 / p.length).toBeCloseTo(20 / 0.124, -1);
    expect(mixOn('piko', Surface.Asphalt, 20, 0).lugs).toBeGreaterThan(0.2);
  });

  it('a jump ends with one thump, louder from higher, and a spring at its stop knocks once', () => {
    const kit = gravelKit(fjell), run = (air: number, spec = kit, dirt?: boolean): number[] => {
      const m = new CarSound(spec, voiceOf(spec.model), dirt), out: number[] = [];
      for (let i = 0; i < 90; i++) {
        const up = i >= 20 && i < 20 + air * 60, s = state({ rpm: 5000, speed: 0 }, { surface: up ? -1 : Surface.Gravel });
        s[S.vy] = up ? 4.9 * air - ((i - 20) / 60) * 9.81 : 0;
        m.update(s, 1 / 60);
        if (m.land) out.push(m.land);
      }
      return out;
    };
    expect(run(0.05)).toHaveLength(0);
    expect(run(0.4)).toHaveLength(1);
    expect(run(0.8)[0]).toBeGreaterThan(run(0.4)[0] + 0.1);
    // On asphalt tracks everything sounds as it did.
    expect(run(0.8, fjell)).toHaveLength(0);
    // A car that came to the dirt track on road tyres lands as loudly as the others.
    expect(run(0.8, fjell, true)).toEqual(run(0.8));
    // Air time is that of the race: a replay slowed down or held in mid-jump lands no louder.
    const slow = (air: number, each: number, hold = 0): number => {
      const c = new CarSound(kit, voiceOf(kit.model));
      let land = 0;
      const step = (up: boolean, raced: number): void => {
        const s = state({ rpm: 5000, speed: 0 }, { surface: up ? -1 : Surface.Gravel });
        s[S.vy] = up ? -1 : 0;
        c.update(s, 1 / 60, raced);
        land = Math.max(land, c.land);
      };
      step(false, 0);
      for (let t = 0; t < air - 1e-6; t += each) step(true, each);
      for (let i = 0; i < hold; i++) step(true, 0);
      step(false, each);
      return land;
    };
    expect(slow(0.4, 1 / 240)).toBeCloseTo(slow(0.4, 1 / 60), 6);
    expect(slow(0.4, 1 / 60, 180)).toBe(slow(0.4, 1 / 60));
    expect(slow(0.05, 1 / 240, 60)).toBe(0);
    const m = new CarSound(kit, voiceOf(kit.model));
    let knocks = 0;
    for (let i = 0; i < 90; i++) {
      const s = state({ rpm: 5000 }, { surface: Surface.Gravel }), k = Math.max(0, 1 - Math.abs(i - 30) / 12) * 1.05;
      for (let w = 0; w < 4; w++) s[S.wheel + w * S.wheelStride + W.travel] = k * kit.suspension.front.bumpTravel;
      m.update(s, 1 / 60);
      if (m.bump) knocks++;
    }
    expect(knocks).toBe(1);
  });

  it('never asks for more than the limiter can take', () => {
    const m = new CarSound(fjell, voiceOf(fjell.model));
    m.update(state({ rpm: 7000, engineTorque: 400, speed: 60 }, { slide: 1 }), 1 / 60);
    // Every loop has the same loudness, so gains add up like independent sources.
    const all = Math.hypot(sum(m.open), m.squeal[0], m.squeal[1], m.scrub, m.road, m.wind);
    expect(all * LOOP_RMS).toBeLessThan(0.36);
  });
});

describe('what reaches the ears', () => {
  const ears: Ears = { x: 0, y: 0, z: 0, rx: 1, rz: 0, vx: 0, vy: 0, vz: 0 };
  const out: Heard = { gain: 0, pan: 0, doppler: 1, cutoff: 0 };
  it('fades with distance, down to nothing', () => {
    const g = [5, 20, 80, 200, 500].map((x) => ({ ...hear(ears, x, 0, 0, 0, 0, 0, out) }));
    for (let i = 1; i < g.length; i++) {
      expect(g[i].gain).toBeLessThan(g[i - 1].gain);
      expect(g[i].cutoff).toBeLessThan(g[i - 1].cutoff);
    }
    expect(g[0].gain).toBeGreaterThan(0.9);
    expect(g[4].gain).toBe(0);
  });
  it('left is left, right is right', () => {
    expect(hear(ears, 40, 0, 0, 0, 0, 0, out).pan).toBeGreaterThan(0.6);
    expect(hear(ears, -40, 0, 0, 0, 0, 0, out).pan).toBeLessThan(-0.6);
    expect(Math.abs(hear(ears, 0, 0, 40, 0, 0, 0, out).pan)).toBe(0);
  });
  it('pitch rises on the way in and falls on the way out, and stays put for a car alongside', () => {
    expect(hear(ears, 100, 0, 0, -50, 0, 0, out).doppler).toBeCloseTo(343 / 293, 3);
    expect(hear(ears, 100, 0, 0, 50, 0, 0, out).doppler).toBeCloseTo(343 / 393, 3);
    expect(hear({ ...ears, vx: 50 }, 100, 0, 0, 50, 0, 0, out).doppler).toBe(1);
  });
});

it('a scrape along the rail knocks once and then only scrapes', () => {
  const g = new HitGate();
  let hits = 0;
  for (let i = 0; i < 12; i++) if (g.update(3, 30, 1 / 60) > 0) hits++;
  expect(hits).toBe(1);
  expect(g.scrape).toBeGreaterThan(0.2);
  for (let i = 0; i < 60; i++) g.update(0, 30, 1 / 60);
  expect(g.scrape).toBeLessThan(0.001);
  expect(g.update(6, 30, 1 / 60)).toBeGreaterThan(0.5);
});

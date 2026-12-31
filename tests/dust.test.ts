import { DirectionalLight, Group, HemisphereLight, PerspectiveCamera, Scene, Vector3, type InstancedBufferAttribute, type Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import type { SessionContext } from '../src/app/module';
import { S, W } from '../src/core/carstate';
import { carById } from '../src/data/cars';
import { trackById } from '../src/data/tracks';
import { createFx } from '../src/fx';
import type { Impact } from '../src/replay/impacts';
import { CLOUDS, Dust, type Cloud } from '../src/fx/dust';
import { paintDust } from '../src/fx/dust-sheet';
import { Daylight } from '../src/fx/daylight';
import { gravelDust, markOf, rutOf, rutWidth, smokeRate, splashRate, sprayRate, stoneRate } from '../src/fx/emit';
import { Worn } from '../src/fx/ruts';
import { gravelKit } from '../src/sim/gravel';
import { Surface, makeGroundSample } from '../src/sim/types';
import { World } from '../src/sim/world';
import { Track } from '../src/track/track';
import { now } from '../src/replay/now';

describe('what a wheel makes of gravel', () => {
  it('dust grows with speed and with a slide, and water lays it', () => {
    expect(gravelDust(0, 0, 0, false)).toBe(0);
    expect(gravelDust(0, 30, 0, false)).toBeGreaterThan(gravelDust(0, 10, 0, false));
    expect(gravelDust(0.9, 20, 0, false)).toBeGreaterThan(gravelDust(0, 20, 0, false) * 1.5);
    expect(gravelDust(0, 20, 0, false)).toBeGreaterThan(gravelDust(0, 20, 0, true));
    expect(gravelDust(0.9, 30, 1, false)).toBe(0);
    expect(splashRate(20, 0) + sprayRate(20, 0)).toBe(0);
    expect(splashRate(20, 1)).toBeGreaterThan(20);
    expect(sprayRate(20, 1)).toBeGreaterThan(10);
  });
  it('driven wheels fling stones when they spin', () => {
    expect(stoneRate(0, 2, 0, true)).toBe(0);
    expect(stoneRate(1, 3, 12, true)).toBeGreaterThan(40);
    expect(stoneRate(1, 3, 12, true)).toBeGreaterThan(stoneRate(1, 3, 12, false) * 2);
  });
  it('leaves ruts, wider in a slide, and neither rubber nor smoke', () => {
    expect(markOf(1, Surface.Gravel) + smokeRate(1, Surface.Gravel)).toBe(0);
    expect(rutOf(0, Surface.Gravel)).toBeGreaterThan(0.2);
    expect(rutOf(0.9, Surface.Gravel)).toBeGreaterThan(rutOf(0, Surface.Gravel) * 2);
    expect(rutOf(1, Surface.Asphalt)).toBe(0);
    expect(rutWidth(0.9, 0.8)).toBeGreaterThan(2);
    expect(rutWidth(0, 0.8)).toBe(1);
  });
});

it('the clouds on the sheet are torn and stay inside their cells', () => {
  const cell = 64, n = cell * 2, px = paintDust(cell);
  let full = 0;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const a = px[(y * n + x) * 4 + 3], ex = Math.min(x % cell, cell - 1 - (x % cell)), ey = Math.min(y % cell, cell - 1 - (y % cell));
      if (ex === 0 || ey === 0) expect(a).toBe(0);
      if (a > 128) full++;
    }
  expect(full / (n * n)).toBeGreaterThan(0.12);
  expect(full / (n * n)).toBeLessThan(0.75);
});

it('knows how much dust stands between two points', () => {
  const dust = new Dust(new Vector3(0.6, 0.3, 0.7).normalize(), new Daylight(new Group()));
  const cloud: Cloud = { x: 0, y: 1, z: 10, vx: 0, vy: 0, vz: 0, life: 3, size: 0.4, grown: 2, r: 0.4, g: 0.3, b: 0.2, alpha: 0.6, sun: 1, sky: 1 };
  dust.update(1 / 60, 0);
  for (let i = 0; i < 12; i++) dust.add({ ...cloud, x: (i % 4) * 0.2, z: 8 + i * 0.4 });
  for (let i = 0; i < 40; i++) dust.update(1 / 60, 0);
  const through = dust.thickness(0, 1, 0, 0, 1, 20);
  expect(through).toBeGreaterThan(0.5);
  expect(dust.thickness(12, 1, 0, 12, 1, 20)).toBe(0);
  expect(dust.thickness(0, 1, 0, 0, 1, 4)).toBe(0);
  for (let i = 0; i < 200; i++) dust.update(1 / 60, 0);
  expect(dust.thickness(0, 1, 0, 0, 1, 20)).toBe(0);
  dust.dispose();
});

describe('ruts on one line', () => {
  /** Twelve wheels brake along the same 30 m, one after the other. Returns what each dug halfway and the pieces made. */
  const field = (worn: Worn, lateral = (_: number): number => 0, made = 0): number[] =>
    Array.from({ length: 12 }, (_, w) => {
      let mid = 0;
      for (let s = 100; s < 130; s += 0.4) {
        const d = worn.dig(w, s, lateral(w), 0.8, made++ / 3);
        if (s < 115) mid = d;
      }
      return mid;
    });
  const sum = (a: number[]): number => a.reduce((x, y) => x + y, 0);

  it('dig less and less, so that a field leaves a deep rut and not a black groove with white edges', () => {
    const dug = field(new Worn(3800, 12));
    expect(dug[0]).toBeCloseTo(0.8);
    for (let i = 1; i < dug.length; i++) expect(dug[i]).toBeLessThanOrEqual(dug[i - 1]);
    expect(dug[11]).toBeGreaterThan(0.05);
    // At full depth it would be 9.6.
    expect(sum(dug)).toBeLessThan(2.6);
  });
  it('stay fresh next to each other, and where the old ones are gone', () => {
    expect(sum(field(new Worn(3800, 12), (w) => w * 0.7 - 4))).toBeCloseTo(9.6);
    const worn = new Worn(3800, 12, 500);
    field(worn);
    expect(field(worn, undefined, 3 * 900)[0]).toBeCloseTo(0.8);
    worn.clear();
    expect(field(worn, undefined, 3 * 1100)[0]).toBeCloseTo(0.8);
  });
});

/** Runs the effects on a car that is said to drive, slide and stand where we want. */
function show(trackId: string, s: number, { speed = 25, slide = 0, damp = 0, seconds = 1, hit = null as Impact['with'] | null } = {}): Record<'dust' | 'spray' | 'stones' | 'drops' | 'ruts' | 'rubber' | 'sparks', number> & { names: string[] } {
  const track = new Track(trackById(trackId)), sim = new World(track), spec = gravelKit(carById('fjell')), car = sim.addCar(spec), p = { x: 0, y: 0, z: 0 }, ground = makeGroundSample();
  const scene = new Scene(), group = new Group();
  group.add(new DirectionalLight('#fff', 2), new HemisphereLight('#fff', '#888', 1));
  const state = new Float32Array(200), participant = { index: 0, state, car, entry: { spec } };
  const fx = createFx(), camera = new PerspectiveCamera();
  const ctx = {
    scene, camera, track, focus: participant, playback: null, view: 'chase', session: { participants: [participant] },
    world: { group, sunDir: new Vector3(0.5, 0.3, 0.8).normalize(), sunAt: () => 1, lightAt: () => 1, dampAt: () => damp },
  } as unknown as SessionContext;
  now.cut = false;
  now.impacts.length = 0;
  fx.onSessionStart?.(ctx);
  for (let i = 0; i < seconds * 60; i++) {
    const at = s + (i / 60) * speed, yaw = track.yawAt(at);
    track.point(at, 0, p);
    car.place(track, p.x, p.z, yaw, at);
    car.writeState(state);
    state[S.speed] = speed;
    state[S.vx] = Math.sin(yaw) * speed;
    state[S.vz] = Math.cos(yaw) * speed;
    track.sample(p.x, p.z, at, ground);
    const { surface } = ground;
    for (let w = 0; w < 4; w++) {
      const o = S.wheel + w * S.wheelStride;
      state[o + W.surface] = surface;
      state[o + W.slide] = slide;
      state[o + W.omega] = (speed + slide * 12) / spec.wheel.radius;
    }
    camera.position.set(p.x - Math.sin(yaw) * 6, p.y + 2, p.z - Math.cos(yaw) * 6);
    now.dt = 1 / 60;
    now.impacts = hit ? [{ time: 0, car: 0, x: p.x, y: p.y + 0.5, z: p.z, speed: 9, with: hit }] : [];
    fx.onFrame?.(ctx, 1 / 60);
  }
  const alive = (name: string, pick: (a: InstancedBufferAttribute, look: InstancedBufferAttribute | null, i: number) => boolean): number => {
    const m = scene.getObjectByName(name) as Mesh | undefined;
    if (!m) return 0;
    const move = m.geometry.getAttribute('move') as InstancedBufferAttribute, look = (m.geometry.getAttribute('look') ?? null) as InstancedBufferAttribute | null;
    let n = 0;
    for (let i = 0; i < move.count; i++) if (move.getW(i) > 0 && pick(move, look, i)) n++;
    return n;
  };
  const drawn = (name: string): number => scene.children.filter((c) => c.name === name && c.visible).reduce((n, c) => n + (c as Mesh).geometry.drawRange.count / 6, 0);
  const out = {
    // Water falls back at once, dust hangs in the air: its clouds live for more than a second.
    dust: alive('dust', (m, _, i) => m.getW(i) > 1), spray: alive('dust', (m, _, i) => m.getW(i) < 1), stones: alive('stones', (_, l, i) => l!.getX(i) > 0), drops: alive('stones', (_, l, i) => l!.getX(i) < 0),
    ruts: drawn('ruts'), rubber: drawn('skids'), sparks: scene.getObjectByName('sparks')?.visible ? 1 : 0, names: scene.children.map((c) => c.name),
  };
  fx.onSessionEnd?.(ctx);
  expect(scene.children).toHaveLength(0);
  return out;
}

describe('a car on the dirt track', () => {
  it('drags a cloud, more of it in a slide, and never runs out of clouds', () => {
    const roll = show('birch-hollow', 500), slide = show('birch-hollow', 500, { slide: 0.9 });
    expect(roll.dust).toBeGreaterThan(20);
    expect(slide.dust).toBeGreaterThan(roll.dust * 1.4);
    expect(slide.stones).toBeGreaterThan(roll.stones * 2);
    expect(slide.dust).toBeLessThan(CLOUDS / 2);
    expect(roll.drops + roll.spray).toBe(0);
  });
  it('splashes instead where the world says it is wet', () => {
    const wet = show('birch-hollow', 500, { damp: 1 });
    expect(wet.drops).toBeGreaterThan(20);
    expect(wet.spray).toBeGreaterThan(20);
    expect(wet.dust).toBeLessThan(show('birch-hollow', 500).dust * 0.2);
  });
  it('brings some dust onto tarmac and then runs clean', () => {
    const { from, to } = trackById('birch-hollow').tarmac![0];
    expect(show('birch-hollow', from + 60).dust).toBe(0);
    const over = show('birch-hollow', from - 20, { seconds: 2 }).dust, clean = show('birch-hollow', (from + to) / 2, { seconds: 1 }).dust;
    expect(over).toBeGreaterThan(5);
    expect(clean).toBe(0);
  });
  it('raises nothing on the planks of the bridge, not even in a slide', () => {
    const { from } = trackById('birch-hollow').planks![0], on = show('birch-hollow', from + 2, { speed: 20, slide: 0.9 });
    expect(on.dust + on.spray + on.stones + on.drops + on.rubber).toBe(0);
  });
  it('strikes sparks from another car, but not from straw, earth or wood', () => {
    expect(show('birch-hollow', 500, { hit: 'barrier' }).sparks).toBe(0);
    expect(show('birch-hollow', 500, { hit: 'car' }).sparks).toBe(1);
    expect(show('amber-pass', 500, { hit: 'barrier' }).sparks).toBe(1);
  });
  it('is not there at all on an asphalt track', () => {
    const { names, dust, stones } = show('amber-pass', 500, { slide: 0.5 });
    expect(names).not.toContain('dust');
    expect(names).not.toContain('stones');
    expect(dust + stones).toBe(0);
  });
});

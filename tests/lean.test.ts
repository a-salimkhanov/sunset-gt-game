import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Raycaster, Vector3, type Group } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { S, W, makeCarState } from '../src/core/carstate';
import { CARS } from '../src/data/cars';
import { CarView, LEAN } from '../src/render/cars/view';
import type { CarSpec } from '../src/sim/spec';

const pen: object = new Proxy({}, { get: (_, k) => (k === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => pen), set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 1, height: 1, getContext: () => pen }) });

const load = (spec: CarSpec): Promise<Group> => {
  const buf = readFileSync(new URL(`../public/models/${spec.model}`, import.meta.url));
  return new Promise((ok, no) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, '', (g) => ok(g.scene), no));
};

describe.each(CARS.map((c) => [c.id, c] as const))('%s leans on its springs', (_, spec) => {
  it('outwards in a bend and forwards under braking, with the wheels where the simulation has them', async () => {
    const view = new CarView(spec, await load(spec), null), all = view.root.children[0].children, body = all[0], hubs = all.slice(-4), state = makeCarState();
    const travel = (...t: number[]): void => {
      t.forEach((v, i) => (state[S.wheel + i * S.wheelStride + W.travel] = v));
      view.apply(state);
      hubs.forEach((h, i) => expect(h.position.y).toBeCloseTo(spec.wheel.radius + t[i], 5));
    };
    travel(0, 0, 0, 0);
    expect([body.position.y, body.rotation.x, body.rotation.z].map(Math.abs)).toEqual([0, 0, 0]);
    // A left-hand bend presses the right wheels in: the left side (+X) goes up, the right side down.
    travel(-0.03, 0.03, -0.03, 0.03);
    const roll = body.rotation.z;
    expect(roll).toBeGreaterThan(0.02);
    expect(body.rotation.x).toBeCloseTo(0, 6);
    travel(0.03, -0.03, 0.03, -0.03);
    expect(body.rotation.z).toBeCloseTo(-roll, 6);
    // Braking presses the front wheels in: the nose (+Z) goes down.
    travel(0.03, 0.03, -0.03, -0.03);
    expect(body.rotation.x).toBeGreaterThan(0.005);
    expect(body.rotation.z).toBeCloseTo(0, 6);
    // However hard the car is thrown about, never more than the limits.
    travel(-0.3, 0.3, 0.3, 0.3);
    expect(body.rotation.z).toBeLessThanOrEqual(LEAN.rollMost);
    expect(Math.abs(body.rotation.x)).toBeLessThanOrEqual(LEAN.diveMost);
  });
});

it.each(CARS.map((c) => [c.id, c] as const))('%s has bodywork well above the front tyres', async (_, spec) => {
  const model = await load(spec), R = spec.wheel.radius, x = spec.suspension.front.track / 2, ray = new Raycaster(), down = new Vector3(0, -1, 0);
  model.updateMatrixWorld(true);
  const body = model.children.filter((c) => !/^(wheel|caliper)_/.test(c.name));
  let room = 1;
  for (const across of [-0.3, 0, 0.3])
    for (const along of [-0.12, -0.06, 0, 0.06, 0.12]) {
      ray.set(new Vector3(x + across * spec.wheel.width, 3, spec.wheelbase / 2 + along), down);
      const [skin] = ray.intersectObjects(body, true);
      room = Math.min(room, (skin?.point.y ?? 0) - R - Math.sqrt(R * R - along * along));
    }
  expect(room).toBeGreaterThan(0.06);
});

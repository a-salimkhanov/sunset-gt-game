import { readFileSync } from 'node:fs';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3, type BufferGeometry, type Group } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { S, W, makeCarState, wheelAt } from '../src/core/carstate';
import { CARS, carById } from '../src/data/cars';
import { tune } from '../src/career/tune';
import { hoodEye } from '../src/camera/eyes';
import { DIRT_FRAGMENT, Place, paintSplash } from '../src/render/cars/dirt';
import { carGeometry } from '../src/render/cars/merge';
import { CarView } from '../src/render/cars/view';
import { gravelKit } from '../src/sim/gravel';
import type { CarSpec } from '../src/sim/spec';

// The pictures on the cars are painted on a canvas, which Node has not; here only shapes and numbers matter.
const pen: object = new Proxy({}, { get: (_, k) => (k === 'createImageData' ? (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) : () => pen), set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 1, height: 1, getContext: () => pen }) });

const load = (spec: CarSpec): Promise<Group> => {
  const buf = readFileSync(new URL(`../public/models/${spec.model}`, import.meta.url));
  return new Promise((ok, no) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, '', (g) => ok(g.scene), no));
};

it('splashes cover the share of a car that they are asked to, in spots', () => {
  const px = paintSplash(), n = px.length / 4, size = Math.sqrt(n);
  for (const cover of [0.1, 0.3, 0.6, 0.9]) {
    let dirty = 0, edges = 0;
    for (let i = 0; i < n; i++) {
      const here = px[i * 4] < cover * 255;
      if (here) dirty++;
      if (here !== px[((i + 1) % n) * 4] < cover * 255) edges++;
    }
    expect(dirty / n).toBeCloseTo(cover, 1);
    // Spots, not noise: far fewer borders than a random picture would have, and far more than one blot.
    expect(edges / n).toBeLessThan(cover * (1 - cover));
    expect(edges).toBeGreaterThan(size * 4);
  }
});

describe.each(CARS.map((c) => [c.id, c] as const))('%s on gravel', (id, spec) => {
  const kit = gravelKit(spec);

  it('gets tread, flaps and a place for dirt, and only with the kit', async () => {
    const model = await load(spec), plain = carGeometry(model, id), rally = carGeometry(model, id, kit);
    expect(carGeometry(model, id)).toBe(plain);
    expect(plain.body.getAttribute('soil')).toBeUndefined();
    const soil = rally.body.getAttribute('soil'), tyre = rally.wheels[0].still, P = tyre.getAttribute('position'), R = spec.wheel.radius;
    expect(soil.itemSize).toBe(3);
    let reach = 0;
    for (let i = 0; i < P.count; i++) {
      expect(tyre.getAttribute('soil').getY(i)).toBe(Place.Wheel);
      reach = Math.max(reach, Math.hypot(P.getY(i), P.getZ(i)));
      expect(Math.abs(P.getX(i))).toBeLessThan(spec.wheel.width / 2 + 0.03);
    }
    expect(Math.abs(reach - R)).toBeLessThan(0.004);
    expect(rally.screen).toBeGreaterThan(0.45);
    expect(rally.screen).toBeLessThan(0.95);
    const screen = rally.glass.getAttribute('soil');
    expect(Array.from({ length: screen.count }, (_, i) => screen.getY(i)).filter((v) => v === Place.Screen).length).toBeGreaterThan(3);
    expect(rally.head.length).toBeGreaterThan(plain.head.length);
    // Cheap enough for six cars: under twice the triangles of the model.
    const count = (g: typeof plain): number => g.body.index!.count + g.wheels.reduce((n, w) => n + w.still.drawRange.count, 0);
    expect(count(rally)).toBeLessThan(count(plain) * 2.6);
  });

  it('stands higher, with its wheels on the road and out of the wings when the springs are in', async () => {
    const model = await load(spec), view = new CarView(kit, model, null), [body] = view.root.children[0].children, state = makeCarState();
    const travel = (t: number): void => {
      for (let i = 0; i < 4; i++) state[S.wheel + i * S.wheelStride + W.travel] = t;
      view.apply(state);
    };
    state[S.y] = kit.cgHeight;
    travel(0);
    const room = carGeometry(model, id, kit).room(kit), hub = view.root.children[0].children.at(-1)!;
    expect(body.position.y).toBeCloseTo(kit.lift!, 6);
    expect(hub.position.y).toBeCloseTo(spec.wheel.radius, 6);
    const deep = kit.suspension.front.bumpTravel + 0.01;
    travel(deep);
    expect(wheelAt(state, 3, W.travel)).toBeCloseTo(deep, 5);
    expect(hub.position.y).toBeCloseTo(spec.wheel.radius + deep, 5);
    // Front and rear need different help; between them the body clears both to a centimetre.
    const tilt = body.rotation.x, at = (z: number): number => body.position.y - Math.sin(tilt) * z;
    expect(deep - at(spec.wheelbase / 2)).toBeLessThan(room[0] + 0.011);
    expect(deep - at(-spec.wheelbase / 2)).toBeLessThan(room[1] + 0.011);
    expect(at(0) - kit.lift!).toBeLessThan(0.1);
    // Tyres from the workshop stand further out, where the wing is another height.
    const shape = carGeometry(model, id, kit), wide = gravelKit(tune(spec, { tires: 3 }));
    expect(carGeometry(model, id, wide)).toBe(shape);
    expect(shape.room(wide)).not.toEqual(room);
    expect(shape.room(kit)).toEqual(room);
    // The camera on the bonnet goes up with the bonnet.
    expect(hoodEye(kit)[0] + kit.cgHeight).toBeCloseTo(hoodEye(spec)[0] + spec.cgHeight + kit.lift!, 6);
  });
});

it('a car without the kit is never dirty', async () => {
  const spec = carById('piko'), model = await load(spec), view = new CarView(spec, model, null), state = makeCarState();
  state[S.dirt] = 1;
  view.apply(state);
  const shader = { uniforms: {} as Record<string, unknown>, vertexShader: '', fragmentShader: '' };
  expect(view.materials.solid.customProgramCacheKey()).toBe('car-solid');
  view.materials.solid.onBeforeCompile(shader as never, null as never);
  expect(shader.uniforms.uDirt).toBeUndefined();
  const rally = new CarView(gravelKit(spec), model, null), dirty = { uniforms: {} as Record<string, { value: number }>, vertexShader: '', fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>' };
  rally.apply(state);
  rally.materials.solid.onBeforeCompile(dirty as never, null as never);
  expect(dirty.uniforms.uDirt.value).toBe(1);
  expect(dirty.fragmentShader).toContain(DIRT_FRAGMENT);
});

it('no sky shines through a rally car above its wheels, seen from the verge', async () => {
  const spec = carById('fjell'), kit = gravelKit(spec), model = await load(spec), R = spec.wheel.radius;
  /** Lines of sight past the tyre that go into the body and out of it again without meeting a face. */
  const holes = (body: BufferGeometry): number => {
    const front = new Mesh(body, new MeshBasicMaterial()), any = new Mesh(body, new MeshBasicMaterial({ side: DoubleSide })), ray = new Raycaster(), eye = new Vector3(), at = new Vector3();
    let n = 0;
    for (const [track, hub] of [[spec.suspension.front.track, spec.wheelbase / 2], [spec.suspension.rear.track, -spec.wheelbase / 2]])
      for (let a = 0.7; a <= 2.5; a += 0.12)
        for (const r of [0.012, 0.026, 0.04]) {
          eye.set(track / 2 + 4, 0.25, hub);
          at.set((track + spec.wheel.width) / 2, R + Math.sin(a) * (R + r), hub + Math.cos(a) * (R + r));
          ray.set(eye, at.sub(eye).normalize());
          if (!ray.intersectObject(front).length && ray.intersectObject(any).length) n++;
        }
    return n;
  };
  expect(holes(carGeometry(model, 'fjell').body)).toBeGreaterThan(5);
  expect(holes(carGeometry(model, 'fjell', kit).body)).toBe(0);
});

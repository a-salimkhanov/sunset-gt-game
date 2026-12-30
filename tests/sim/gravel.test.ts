import { describe, expect, it } from 'vitest';
import { clamp } from '../../src/core/math';
import { CARS, carById } from '../../src/data/cars';
import type { RawInput } from '../../src/input/devices';
import { PlayerDriver } from '../../src/input/player';
import { SteeringShaper } from '../../src/input/steering';
import { brakingDistance, rig } from '../../src/sim/bench';
import { gravelKit } from '../../src/sim/gravel';
import { PlaneGround } from '../../src/sim/plane';
import type { CarSpec } from '../../src/sim/spec';
import { SIM_DT, Surface, type GroundQuery } from '../../src/sim/types';
import { World } from '../../src/sim/world';
import { DEG } from '../helpers';

/** What a dirt road feels like. Asphalt has its own tests; here it only serves as the other side of a comparison. */

const DIRT = new PlaneGround(0, Surface.Gravel), TARMAC = new PlaneGround();
const kitted = (id: string): CarSpec => gravelKit(carById(id));

/** 100-0 km/h, m. */
function stop(spec: CarSpec, ground: GroundQuery, abs: boolean): number {
  const { world, car } = rig({ ...spec, brakes: { ...spec.brakes, abs } }, ground);
  car.launchAt(100 / 3.6);
  const z = car.pos.z;
  car.controls.brake = 1;
  for (let i = 0; i < 1800 && car.speed > 0.1; i++) world.step();
  return car.pos.z - z;
}

/** A corner at 70 km/h with the left key held and the gas steady; then `gas` for a second and a half. How far the tail came round since, degrees. */
function tail(id: string, gas: number, handbrake = 0): number {
  const { world, car } = rig(kitted(id), DIRT);
  const raw: RawInput = { steer: 0.6, throttle: 0.45, brake: 0, handbrake: 0, digitalSteer: true, digitalPedals: true };
  const player = new PlayerDriver(raw);
  car.launchAt(70 / 3.6);
  let from = 0, most = 0;
  for (let i = 0; i < 300; i++) {
    if (i === 120) from = -car.bodySlip;
    if (i >= 120) [raw.throttle, raw.handbrake] = [gas, i < 190 ? handbrake : 0];
    player.drive(car, SIM_DT);
    world.step();
    if (i > 120) most = Math.max(most, -car.bodySlip - from);
  }
  return most * DEG;
}

/** Holds a slide on the keys for 12 s: the longest one, s, and the share of the time spent sideways. `ahead`: how early the driver answers, s. */
function slide(id: string, speed: number, ahead: number): { best: number; share: number } {
  const { world, car } = rig(kitted(id), DIRT);
  const raw: RawInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0, digitalSteer: true, digitalPedals: true };
  const player = new PlayerDriver(raw);
  car.launchAt(speed);
  let last = 0, rate = 0, run = 0, best = 0, all = 0;
  for (let i = 0; i < 1440; i++) {
    const slip = -car.bodySlip * DEG;
    rate += ((slip - last) * 120 - rate) * 0.15;
    last = slip;
    // Ten decisions a second: more lock while the slide is small, the other key when it grows too big.
    if (i % 12 === 0) {
      const soon = slip + rate * ahead;
      raw.steer = soon < 22 ? 1 : soon > 31 ? -1 : 0;
      raw.throttle = soon > 50 || car.speed > speed ? 0 : 1;
      raw.handbrake = i > 12 && i < 60 ? 1 : 0;
    }
    player.drive(car, SIM_DT);
    world.step();
    const sideways = slip > 10 && slip < 50;
    run = sideways ? run + SIM_DT : 0;
    best = Math.max(best, run);
    if (sideways) all++;
  }
  return { best, share: all / 1440 };
}

describe('gravel under the wheels', () => {
  it.each(['nori', 'vela', 'fjell', 'rook'])('%s: long to stop, and a locked wheel digs in instead of skating', (id) => {
    const spec = kitted(id);
    expect(stop(spec, DIRT, true)).toBeGreaterThan(brakingDistance(carById(id)) * 1.3);
    expect(stop(spec, DIRT, false)).toBeLessThan(stop(spec, DIRT, true) * 1.02);
    expect(stop(carById(id), TARMAC, false)).toBeGreaterThan(stop(carById(id), TARMAC, true));
  });

  it('gas swings the tail of a rear driven car out, lifting off calms it', () => {
    expect(tail('vela', 1)).toBeGreaterThan(tail('vela', 0) + 8);
  });

  it('a front driven car does it the other way round: it turns when the foot comes off', () => {
    expect(tail('piko', 0)).toBeGreaterThan(tail('piko', 1) + 3);
  });

  it.each(CARS.map((c) => c.id))('%s: the handbrake brings the tail round for a hairpin', (id) => {
    expect(tail(id, 0.2, 1)).toBeGreaterThan(20);
  });

  // One start is a lottery: a key more or less ends the slide a second sooner. The mean of twelve is not.
  it.each(['vela', 'fjell', 'corvo', 'ostra'])('%s: a slide can be held on the keys', (id) => {
    const runs = [65, 72, 80, 88].flatMap((kmh) => [0.28, 0.35, 0.42].map((ahead) => slide(id, kmh / 3.6, ahead)));
    const mean = (of: (r: { best: number; share: number }) => number): number => runs.reduce((a, r) => a + of(r), 0) / runs.length;
    expect(mean((r) => r.best)).toBeGreaterThan(2.6);
    expect(mean((r) => r.share)).toBeGreaterThan(0.6);
  });
});

/** A straight road over a crest: up at `rise`, then down again, m per m. */
class Crest implements GroundQuery {
  readonly length = Infinity;
  private readonly h: number[] = [0];

  constructor(rise: number) {
    const grade = (z: number): number => (z < 60 ? 0 : z < 100 ? rise : z < 160 ? -rise : 0);
    // Rounded off over 8 m, like the crests of a real road.
    for (let i = 0; i < 2400; i++) this.h.push(this.h[i] + (0.25 / 33) * Array.from({ length: 33 }, (_, k) => grade((i + k - 16) * 0.25)).reduce((a, b) => a + b));
  }

  sample(x: number, z: number, _hint: number, out: Parameters<GroundQuery['sample']>[3]): void {
    DIRT.sample(x, z, 0, out);
    const at = clamp(z / 0.25, 0, this.h.length - 2), i = Math.floor(at), g = (this.h[i + 1] - this.h[i]) / 0.25, l = Math.hypot(1, g);
    out.height = this.h[i] + (this.h[i + 1] - this.h[i]) * (at - i);
    [out.normal.x, out.normal.y, out.normal.z] = [0, 1 / l, -g / l];
  }
}

describe('a crest taken flat out', () => {
  const crest = new Crest(0.06);
  it.each(CARS.map((c) => c.id))('%s flies once, lands on its wheels and drives on', (id) => {
    for (const spec of [kitted(id), carById(id)]) {
      const world = new World(crest), car = world.addCar(spec);
      car.place(crest, 0, 1, 0);
      for (let i = 0; i < 30; i++) world.step();
      car.launchAt(150 / 3.6);
      let air = 0, flights = 0, lean = 0;
      for (let i = 0; i < 720; i++) {
        car.controls.throttle = clamp((150 / 3.6 - car.speed) * 0.5 + 0.15, 0, 1);
        car.controls.steer = clamp(car.bodySlip - car.angVel.y * 0.1, -1, 1);
        world.step();
        if (car.wheels.every((w) => w.load <= 0)) air++;
        else {
          if (air > 12) flights++;
          air = 0;
        }
        lean = Math.max(lean, Math.abs(Math.asin(car.fwd.y)) * DEG, Math.abs(Math.asin(car.left.y)) * DEG);
      }
      expect(flights, 'no bouncing on').toBe(1);
      expect(lean).toBeLessThan(15);
      expect(Math.abs(Math.atan2(car.fwd.x, car.fwd.z)) * DEG).toBeLessThan(10);
      expect(car.speed * 3.6).toBeGreaterThan(140);
    }
  });
});

it('the wheels reach further on gravel, and exactly as far as ever on asphalt', () => {
  const { car } = rig(carById('vela'));
  car.launchAt(80 / 3.6);
  const t = car.spec.tires.front;
  const asphalt = Math.min(car.spec.steering.maxAngle, Math.atan((car.spec.wheelbase * t.mu * 9.81) / car.speed ** 2) + t.peakSlipAngle * 1.05);
  expect(SteeringShaper.range(car)).toBe(asphalt);
  expect(SteeringShaper.range(car, 1)).toBeGreaterThan(asphalt * 1.15);
});

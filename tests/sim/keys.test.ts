import { describe, expect, it } from 'vitest';
import { CARS, carById } from '../../src/data/cars';
import type { RawInput } from '../../src/input/devices';
import { PlayerDriver } from '../../src/input/player';
import { rig } from '../../src/sim/bench';
import { gravelKit } from '../../src/sim/gravel';
import { PlaneGround } from '../../src/sim/plane';
import type { CarSpec } from '../../src/sim/spec';
import { SIM_DT, Surface } from '../../src/sim/types';
import type { Vehicle } from '../../src/sim/vehicle';
import { DEG } from '../helpers';

/** A dirt road under somebody who only has four keys and presses them all the way. */

const DIRT = new PlaneGround(0, Surface.Gravel);

function hold(spec: CarSpec, kmh: number, seconds: number, keys: Partial<RawInput>, each: (car: Vehicle, i: number, raw: RawInput) => void): { ups: number; downs: number; car: Vehicle } {
  const { world, car } = rig(spec, DIRT), raw: RawInput = { steer: 0, throttle: 0, brake: 0, handbrake: 0, digitalSteer: true, digitalPedals: true, ...keys }, player = new PlayerDriver(raw);
  if (kmh) car.launchAt(kmh / 3.6);
  let ups = 0, downs = 0;
  for (let i = 0; i < seconds * 120; i++) {
    each(car, i, raw);
    player.drive(car, SIM_DT);
    world.step();
    for (const e of world.events) if (e.type === 'shift') e.to > e.from ? ups++ : downs++;
  }
  return { ups, downs, car };
}

describe('keys on gravel', () => {
  it.each(CARS.map((c) => c.id))('%s: gas and a turn held together make a slide, never a spin', (id) => {
    for (const kmh of [50, 70, 90, 110]) {
      let most = 0;
      const { car } = hold(gravelKit(carById(id)), kmh, 4, { steer: 1, throttle: 1 }, (c) => (most = Math.max(most, Math.abs(c.bodySlip) * DEG)));
      expect(most, `${kmh} km/h`).toBeLessThan(50);
      // And a wide one where the engine drives the rear wheels.
      if (car.spec.layout === 'RWD') expect(most, `${kmh} km/h`).toBeGreaterThan(24);
      expect(car.speed).toBeGreaterThan(5);
    }
  });

  it.each(CARS.map((c) => c.id))('%s: full gas from the grid goes straight ahead, up through the gears and not down again', (id) => {
    for (const spec of [carById(id), gravelKit(carById(id))]) {
      const { car, ups, downs } = hold(spec, 0, 15, { throttle: 1 }, () => {});
      const kit = spec.kit ?? 'road tyres';
      expect(Math.abs(Math.atan2(car.fwd.x, car.fwd.z)) * DEG, kit).toBeLessThan(3);
      expect(ups, kit).toBeGreaterThan(1);
      expect(downs, kit).toBe(0);
      expect(car.speed * 3.6, kit).toBeGreaterThan(95);
    }
  });

  it.each(['vela', 'ostra', 'rook'])('%s: the key let go in a slide brings the car back in line, without a swing to the other side', (id) => {
    let most = 0, back = 0;
    const { car } = hold(gravelKit(carById(id)), 80, 5, { steer: 1, throttle: 1 }, (c, i, raw) => {
      if (i === 180) raw.steer = 0;
      const slip = -c.bodySlip * DEG;
      most = Math.max(most, slip);
      if (i > 180) back = Math.max(back, -slip);
    });
    expect(most).toBeGreaterThan(20);
    expect(back).toBeLessThan(15);
    expect(Math.abs(car.bodySlip) * DEG).toBeLessThan(6);
  });

  it.each(CARS.map((c) => c.id))('%s: backs up straight, and the wheels come back when a key is let go', (id) => {
    for (const tap of [0, 0.25]) {
      let first = 0;
      const { car } = hold(gravelKit(carById(id)), 0, 6, { brake: 1 }, (c, i, raw) => {
        raw.steer = i >= 240 && i < 240 + tap * 120 ? 1 : 0;
        if (i === 240) first = Math.atan2(c.fwd.x, c.fwd.z);
        // Half a second after the tap the wheels only answer the car, they no longer lead it.
        if (i > 330 && !tap) expect(Math.abs(c.controls.steer), `${i / 120} s`).toBeLessThan(0.05);
      });
      expect(car.speed * 3.6).toBeLessThan(-35);
      expect(Math.abs(Math.atan2(car.fwd.x, car.fwd.z) - first) * DEG, `tap of ${tap} s`).toBeLessThan(tap ? 30 : 3);
    }
  });

  it.each(CARS.map((c) => c.id))('%s: the gearbox does not hunt while the gas key stays down and the turn is tapped', (id) => {
    let last = -9, back = 0, gear = 0;
    hold(gravelKit(carById(id)), 75, 10, { throttle: 1 }, (c, i, raw) => {
      raw.steer = i % 120 < 60 ? 1 : 0;
      if (i && c.gear !== gear) {
        if (i / 120 - last < 1) back++;
        last = i / 120;
      }
      gear = c.gear;
    });
    expect(back).toBeLessThan(3);
  });

  it('the pedal the gearbox goes by is forgotten with the driver who pressed it', () => {
    const { car } = hold(gravelKit(carById('rook')), 60, 1, { throttle: 1 }, () => {});
    expect(car.controls.throttle).toBeGreaterThan(0);
    expect(car.controls.pedal).toBe(0);
  });
});

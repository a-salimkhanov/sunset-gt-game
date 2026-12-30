import { describe, expect, it } from 'vitest';
import { clamp, lookup } from '../../src/core/math';
import { carById } from '../../src/data/cars';
import type { RawInput } from '../../src/input/devices';
import { PlayerDriver } from '../../src/input/player';
import { brakingDistance, rig } from '../../src/sim/bench';
import { SIM_DT } from '../../src/sim/types';
import type { Vehicle } from '../../src/sim/vehicle';
import type { World } from '../../src/sim/world';
import { DEG } from '../helpers';

/**
 * What makes each car itself, always measured against another car, so that a
 * retune may move the figures but not swap the characters.
 */

const G = 9.81;

interface Settled {
  world: World;
  car: Vehicle;
  steer: number;
}

const holdSpeed = (car: Vehicle, v: number): void => {
  car.controls.throttle = clamp((v - car.speed) * 0.5 + 0.1, 0, 1);
};

const lateralG = (car: Vehicle): number => car.wheels.reduce((a, w) => a + w.fy, 0) / (car.spec.mass * G);

/** A steady left corner at `kmh` pulling `g`, and the steering it takes. */
function corner(id: string, kmh: number, g: number): Settled {
  const { world, car } = rig(carById(id));
  const v = kmh / 3.6;
  car.launchAt(v);
  let steer = 0;
  for (let i = 0; i < 600; i++) {
    const want = (Math.min(1, i / 120) * g * G) / v;
    steer = clamp(steer + (want - car.angVel.y) * 0.004, -1, 1);
    car.controls.steer = steer;
    holdSpeed(car, v);
    world.step();
  }
  return { world, car, steer };
}

/** Most lateral g the car holds while the lock is slowly wound on. */
function grip(id: string, kmh: number): number {
  const { world, car } = rig(carById(id));
  const v = kmh / 3.6;
  car.launchAt(v);
  let best = 0, avg = 0;
  for (let i = 0; i < 1500 && car.speed > v * 0.93 && Math.abs(car.bodySlip) < 0.35; i++) {
    car.controls.steer = Math.min(0.5, i * 0.00025);
    holdSpeed(car, v);
    world.step();
    avg += (lateralG(car) - avg) * 0.02;
    best = Math.max(best, avg);
  }
  return best;
}

/** Body roll in degrees per g of cornering. */
function rollPerG(id: string): number {
  const { car } = corner(id, 80, 0.5);
  return Math.abs(Math.asin(car.left.y) * DEG) / lateralG(car);
}

/** Steering beyond the geometric angle, degrees per g. */
function understeer(id: string): number {
  const { car } = corner(id, 80, 0.5);
  const road = (car.wheels[0].steer + car.wheels[1].steer) / 2;
  return ((road - (car.spec.wheelbase * car.angVel.y) / car.speed) * DEG) / lateralG(car);
}

/** Seconds from throwing the wheel to the mirrored angle until the car pulls 90 % of the same g the other way. */
function reversal(id: string): number {
  const { world, car, steer } = corner(id, 80, 0.5);
  for (let i = 1; i < 240; i++) {
    car.controls.steer = -steer;
    holdSpeed(car, 80 / 3.6);
    world.step();
    if (lateralG(car) < -0.45) return i * SIM_DT;
  }
  return Infinity;
}

/** Seconds until 90 % of the yaw rate that a sudden half-g steering angle ends in. */
function turnIn(id: string): number {
  const { steer } = corner(id, 80, 0.5);
  const { world, car } = rig(carById(id));
  car.launchAt(80 / 3.6);
  const rate: number[] = [];
  for (let i = 0; i < 240; i++) {
    car.controls.steer = steer;
    holdSpeed(car, 80 / 3.6);
    world.step();
    rate.push(car.angVel.y);
  }
  return rate.findIndex((r) => r > 0.9 * rate[239]) * SIM_DT;
}

/** Extra body slip, degrees, and growth of the yaw rate after a pedal change with the wheel held still. */
function disturb({ world, car, steer }: Settled, seconds: number, throttle: number): { slip: number; yaw: number } {
  const slip0 = car.bodySlip, yaw0 = car.angVel.y;
  let slip = 0, yaw = 1;
  for (let i = 0; i < seconds * 120; i++) {
    car.controls.steer = steer;
    car.controls.throttle = throttle;
    world.step();
    slip = Math.max(slip, (slip0 - car.bodySlip) * DEG);
    yaw = Math.max(yaw, car.angVel.y / yaw0);
  }
  return { slip, yaw };
}

const liftOff = (id: string): { slip: number; yaw: number } => disturb(corner(id, 100, 0.8 * grip(id, 100)), 1.5, 0);

/** Full throttle out of a second-gear corner. */
function powerOn(id: string): { slip: number; yaw: number } {
  const c = corner(id, 60, 0.8 * grip(id, 80));
  c.car.assists.automatic = false;
  c.car.gear = 2;
  // Let the revs meet the new gear before the throttle opens.
  for (let i = 0; i < 60; i++) {
    c.car.controls.steer = c.steer;
    holdSpeed(c.car, 60 / 3.6);
    c.world.step();
  }
  return disturb(c, 1.3, 1);
}

/** Holds a 28 degree slide on the throttle and returns the longest stretch it lasts, s. */
function drift(id: string): number {
  const { world, car } = corner(id, 54, 0.7);
  const want = -28 / DEG;
  let held = 0, run = 0;
  for (let i = 0; i < 1200; i++) {
    const slip = car.bodySlip;
    const rate = car.angVel.y - Math.hypot(car.vel.x, car.vel.z) / 26;
    car.controls.steer = clamp((slip * 0.95 - rate * 0.28 + 0.05) / car.spec.steering.maxAngle, -1, 1);
    car.controls.throttle = clamp(0.62 + (slip - want) * 1.6 - rate * 0.5, 0, 1);
    world.step();
    run = -slip * DEG > 14 && -slip * DEG < 45 ? run + 1 : 0;
    held = Math.max(held, run * SIM_DT);
  }
  return held;
}

/** Quickest run through ten cones 18 m apart, s. */
function slalom(id: string): number {
  const spec = carById(id);
  const passes = (v: number): boolean => {
    const { world, car } = rig(spec);
    car.launchAt(v);
    const z0 = car.pos.z;
    const path = (z: number): number => 0.9 * Math.sin((2 * Math.PI * z) / 36) * clamp(z / 45, 0, 1);
    const ahead = 3 + v * 0.22;
    for (let cone = 0; ; ) {
      const z = car.pos.z - z0;
      if (z > 340) return true;
      const dx = path(z + ahead) - car.pos.x;
      const f = dx * car.fwd.x + ahead * car.fwd.z, l = dx * car.left.x + ahead * car.left.z;
      const k = (2 * l) / (f * f + l * l);
      car.controls.steer = clamp((Math.atan(spec.wheelbase * k) + v * v * k * 0.0051) / spec.steering.maxAngle, -0.35, 0.35);
      holdSpeed(car, v);
      world.step();
      const n = Math.floor((z - 9) / 18);
      // Every cone has to be passed on its own side with room for the car.
      if (n !== cone && n > 3 && (n % 2 ? -1 : 1) * car.pos.x < 0.4) return false;
      cone = n;
      if (Math.abs(car.pos.x) > 2 || Math.abs(car.bodySlip) > 0.35 || car.speed < v * 0.9) return false;
    }
  };
  let lo = 12, hi = 45;
  while (hi - lo > 0.2) {
    const mid = (lo + hi) / 2;
    if (passes(mid)) lo = mid;
    else hi = mid;
  }
  return 180 / lo;
}

const keys = (): RawInput => ({ steer: 0, throttle: 0, brake: 0, handbrake: 0, digitalSteer: true, digitalPedals: true });

/**
 * Keys only: the turn key goes down at `kmh`, after 1.5 s the gas is let go with
 * the turn key still down. With `react` the player answers a slide of 7 degrees
 * that many seconds late: counter key until it stops growing, then hands off.
 */
function liftWithKeys(id: string, kmh: number, react = Infinity): { worst: number; end: number } {
  const { world, car } = rig(carById(id));
  const v = kmh / 3.6;
  car.launchAt(v);
  const raw = keys();
  const player = new PlayerDriver(raw);
  const seen: number[] = [];
  let worst = 0, caught = false, over = false;
  for (let i = 0; i < 660; i++) {
    seen.push(-car.bodySlip * DEG);
    const lifted = i > 180;
    raw.steer = i < 360 ? 1 : 0;
    raw.throttle = !lifted && car.speed < v ? 1 : 0;
    const k = i - Math.round(react * 120);
    if (lifted && k > 6) {
      caught ||= seen[k] > 7;
      over ||= caught && seen[k] - seen[k - 6] < 0.1;
      if (caught) raw.steer = over ? 0 : -1;
    }
    player.drive(car, SIM_DT);
    world.step();
    if (lifted) worst = Math.max(worst, Math.abs(car.bodySlip) * DEG);
  }
  return { worst, end: Math.abs(car.bodySlip) * DEG };
}

describe('nori: small, tall and wriggly', () => {
  it('leans far more than the piko and still turns in sooner', () => {
    expect(rollPerG('nori')).toBeGreaterThan(rollPerG('piko') * 1.4);
    expect(turnIn('nori')).toBeLessThan(turnIn('piko') * 0.9);
  });

  it('tucks its nose in on lift-off but never gets away from the player', () => {
    expect(liftOff('nori').yaw).toBeGreaterThan(1.2);
    for (const kmh of [70, 100, 140]) expect(liftWithKeys('nori', kmh).worst).toBeLessThan(15);
  });

  it('stays on its wheels when the lock is thrown from side to side', () => {
    for (const kmh of [60, 80, 100, 130])
      for (const hold of [48, 84, 132]) {
        const { world, car } = rig(carById('nori'));
        car.launchAt(kmh / 3.6);
        let up = 1;
        for (let i = 0; i < 420; i++) {
          car.controls.steer = i < hold ? 1 : i < 300 ? -1 : 0;
          world.step();
          up = Math.min(up, car.up.y);
        }
        expect(Math.acos(up) * DEG).toBeLessThan(20);
      }
  });
});

describe('tarn: light and precise', () => {
  it('changes direction sooner than any heavier road car', () => {
    const t = reversal('tarn');
    for (const id of ['piko', 'vela', 'fjell', 'ostra']) expect(t).toBeLessThan(reversal(id) * 0.85);
  });

  it('slides a little on power, less than the vela', () => {
    const { slip } = powerOn('tarn');
    expect(slip).toBeGreaterThan(5);
    expect(slip).toBeLessThan(powerOn('vela').slip * 0.8);
    expect(drift('tarn')).toBeGreaterThan(5);
  });
});

describe('corvo: grip, traction and a sharp lift-off', () => {
  it('comes round when the gas is let go mid-corner', () => {
    const corvo = liftOff('corvo'), vela = liftOff('vela');
    expect(corvo.slip).toBeGreaterThan(vela.slip + 2.5);
    expect(corvo.yaw).toBeGreaterThan(vela.yaw + 0.3);
  });

  it('slides wide on the keys without spinning, and counter-steer catches it', () => {
    for (const kmh of [80, 100, 120]) {
      const alone = liftWithKeys('corvo', kmh);
      expect(alone.worst).toBeGreaterThan(liftWithKeys('vela', kmh).worst + 6);
      expect(alone.worst).toBeLessThan(50);
      for (const react of [0.15, 0.25]) {
        const saved = liftWithKeys('corvo', kmh, react);
        expect(saved.worst).toBeLessThan(35);
        expect(saved.end).toBeLessThan(5);
      }
    }
  });

  it('puts its power down where the vela slides', () => {
    expect(powerOn('corvo').slip).toBeLessThan(powerOn('vela').slip * 0.5);
  });
});

describe('ostra: heavy, slow to turn and happy to slide', () => {
  it('needs longer than the tarn through the slalom', () => {
    expect(slalom('ostra')).toBeGreaterThan(slalom('tarn') * 1.05);
  });

  it('pushes its nose wide and leans more than the vela', () => {
    expect(understeer('ostra')).toBeGreaterThan(understeer('vela') * 1.4);
    expect(rollPerG('ostra')).toBeGreaterThan(rollPerG('vela') * 1.2);
  });

  it('slides out of slow corners and holds the drift', () => {
    expect(powerOn('ostra').slip).toBeGreaterThan(18);
    expect(powerOn('ostra').slip).toBeGreaterThan(powerOn('tarn').slip * 1.5);
    expect(drift('ostra')).toBeGreaterThan(5);
  });

  it('wants its braking done early', () => {
    expect(brakingDistance(carById('ostra'), 160)).toBeGreaterThan(brakingDistance(carById('corvo'), 160) * 1.08);
  });
});

describe('rook: downforce and a turbo', () => {
  it('grips harder the faster it goes', () => {
    const gain = grip('rook', 180) - grip('rook', 80);
    expect(gain).toBeGreaterThan(0.15);
    expect(gain).toBeGreaterThan(grip('vela', 180) - grip('vela', 80) + 0.1);
  });

  it('corners flat', () => {
    expect(rollPerG('rook')).toBeLessThan(rollPerG('vela') * 0.4);
  });

  it('makes you wait for the boost', () => {
    const wait = (id: string): number => {
      const { world, car } = rig(carById(id), undefined, { automatic: false });
      car.launchAt(80 / 3.6);
      for (let i = 0; i < 120; i++) world.step();
      for (let i = 1; i < 480; i++) {
        car.controls.throttle = 1;
        world.step();
        if (car.engineTorque > 0.93 * lookup(car.spec.engine.torque, car.rpm)) return i * SIM_DT;
      }
      return Infinity;
    };
    expect(wait('rook')).toBeGreaterThan(wait('fjell') * 1.6);
    expect(wait('rook')).toBeLessThan(2);
  });
});

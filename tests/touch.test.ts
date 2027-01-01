import { describe, expect, it } from 'vitest';
import { Devices } from '../src/input/devices';
import { STEER_BY, TouchWheel, fingerSteer, tiltSteer, wheelAngle } from '../src/input/touch';

const DEG = 180 / Math.PI;

describe('a finger on the screen of a phone', () => {
  const W = 844;

  it('does nothing where it came down', () => {
    expect(fingerSteer(0, W)).toBe(0);
    expect(fingerSteer(6, W)).toBe(0);
  });

  it('steers to the side it moves to, more the further it goes, and never past full lock', () => {
    const left = fingerSteer(-60, W), more = fingerSteer(-100, W);
    expect(left).toBeGreaterThan(0.2);
    expect(more).toBeGreaterThan(left);
    expect(fingerSteer(60, W)).toBeCloseTo(-left);
    expect(fingerSteer(-400, W)).toBe(1);
    expect(fingerSteer(400, W)).toBe(-1);
  });
});

describe('a phone held like a steering wheel', () => {
  // Upright on its side, screen to the driver: the angles a phone reports there, with the top of the phone to the left (90) or to the right (270).
  it.each([
    ['top to the left', 90],
    ['top to the right', 270],
  ])('level with the %s is straight ahead', (_, angle) => {
    // Lying on its long edge: gamma is the quarter turn, beta is nothing.
    const gamma = angle === 90 ? -90 : 90;
    expect(wheelAngle(0, gamma * 0.999, angle)! * DEG).toBeCloseTo(0, 0);
    expect(tiltSteer(wheelAngle(0, gamma * 0.999, angle)!)).toBe(0);
  });

  it('turned to the left steers left, to the right steers right, by as much either way', () => {
    // Top to the left, then the left end goes down, as the hands turn a wheel to the left: the top of the phone dips, beta goes below zero.
    const left = wheelAngle(-20, -89.9, 90)!, right = wheelAngle(20, -89.9, 90)!;
    expect(left * DEG).toBeCloseTo(20, 0);
    expect(right * DEG).toBeCloseTo(-20, 0);
    expect(tiltSteer(left)).toBeGreaterThan(0.5);
    expect(tiltSteer(right)).toBeCloseTo(-tiltSteer(left));
    // The other way up the same turn of the hands lifts the top of the phone, and steers the same.
    expect(wheelAngle(20, 89.9, 270)! * DEG).toBeCloseTo(20, 0);
    expect(wheelAngle(-20, 89.9, 270)! * DEG).toBeCloseTo(-20, 0);
  });

  it('is full lock well before it stands on end', () => {
    expect(tiltSteer(35 / DEG)).toBe(1);
    expect(tiltSteer(-80 / DEG)).toBe(-1);
  });

  it('leaning back in the hands changes nothing', () => {
    // The picture tips away from the driver by a third of the way to the table: still straight ahead.
    expect(wheelAngle(0, -60, 90)! * DEG).toBeCloseTo(0, 5);
    expect(wheelAngle(0, 60, 270)! * DEG).toBeCloseTo(0, 5);
  });

  it('flat on the table has no up: nobody steers', () => {
    expect(wheelAngle(0, 0, 90)).toBeNull();
    expect(wheelAngle(5, -5, 90)).toBeNull();
  });
});

/** A phone: a window and a road that hand on what fingers do. */
function phone(): { devices: Devices; wheel: TouchWheel; finger: (type: string, x: number, y: number, more?: object) => void; turn: (beta: number, gamma: number) => void } {
  const on: Record<string, ((e: object) => void)[]> = {};
  const listen = (type: string, fn: (e: object) => void): void => void (on[type] ??= []).push(fn);
  const target = { addEventListener: listen, innerWidth: 844, innerHeight: 390, screen: { orientation: { angle: 90 } } } as unknown as Window;
  const devices = new Devices(target);
  const wheel = (devices.touch = new TouchWheel(target, { addEventListener: listen } as unknown as HTMLElement));
  (globalThis as { navigator?: object }).navigator ??= {};
  return {
    devices,
    wheel,
    finger: (type, x, y, more = {}) => on[type]?.forEach((fn) => fn({ pointerId: 1, pointerType: 'touch', clientX: x, clientY: y, ...more })),
    // The phone says how it is held, as it does once somebody has asked it to.
    turn: (beta, gamma) => {
      if (!on.deviceorientation) (wheel as unknown as { hear: () => void }).hear();
      on.deviceorientation.forEach((fn) => fn({ beta, gamma }));
    },
  };
}

describe('the game on a phone', () => {
  it('gives no gas by itself: the car stands until the pedal goes down, and rolls on when it comes up', () => {
    const { devices, wheel, finger } = phone();
    expect(devices.poll()).toMatchObject({ throttle: 0, steer: 0 });
    finger('pointerdown', 400, 200);
    expect(devices.poll()).toMatchObject({ throttle: 0, brake: 0, digitalSteer: false });
    wheel.pedal('gas', true);
    expect(devices.poll()).toMatchObject({ throttle: 1, brake: 0 });
    wheel.pedal('gas', false);
    expect(devices.poll()).toMatchObject({ throttle: 0, brake: 0 });
  });

  it('brakes with the other pedal, and both may be down at once', () => {
    const { devices, wheel } = phone();
    devices.poll();
    wheel.pedal('brake', true);
    expect(devices.poll()).toMatchObject({ throttle: 0, brake: 1, digitalPedals: true });
    wheel.pedal('gas', true);
    expect(devices.poll()).toMatchObject({ throttle: 1, brake: 1 });
  });

  it('steers with the finger while a thumb holds the gas, and lets go of the wheel with it', () => {
    const { devices, wheel, finger } = phone();
    wheel.by = 'finger';
    devices.poll();
    wheel.pedal('gas', true);
    finger('pointerdown', 400, 200);
    finger('pointermove', 300, 200);
    expect(devices.poll().steer).toBeGreaterThan(0.6);
    finger('pointermove', 520, 200);
    expect(devices.poll().steer).toBeLessThan(-0.6);
    // Up and down is nothing: the brake is a pedal.
    finger('pointermove', 400, 380);
    expect(devices.poll()).toMatchObject({ steer: 0, brake: 0, throttle: 1 });
    finger('pointerup', 520, 200);
    expect(devices.poll().steer).toBe(0);
  });

  it('keeps fingers out of the menus, and a pedal held when a menu opens is let go', () => {
    const { devices, wheel, finger } = phone();
    devices.poll();
    wheel.pedal('gas', true);
    devices.menu = true;
    expect(devices.poll()).toMatchObject({ throttle: 0, steer: 0 });
    wheel.pedal('gas', true);
    finger('pointerdown', 400, 200);
    finger('pointermove', 300, 200);
    expect(wheel.steer).toBe(0);
    expect(wheel.gas).toBe(0);
    finger('pointerup', 300, 200);
    devices.menu = false;
    expect(devices.poll()).toMatchObject({ throttle: 0 });
  });

  it('takes no notice of a mouse or of a second finger', () => {
    const { devices, wheel, finger } = phone();
    devices.poll();
    finger('pointerdown', 400, 200, { pointerType: 'mouse' });
    expect(wheel.used).toBe(false);
    finger('pointerdown', 400, 200);
    finger('pointermove', 100, 200, { pointerId: 2 });
    expect(devices.poll().steer).toBeCloseTo(0);
    finger('pointerup', 100, 200, { pointerId: 2 });
    finger('pointermove', 300, 200);
    expect(devices.poll().steer).toBeGreaterThan(0.6);
  });

  it('is steered by the phone itself from the start; a phone that does not tell how it is held leaves the wheel to the finger', () => {
    const { devices, wheel, finger } = phone();
    expect(wheel.by).toBe('tilt');
    expect(STEER_BY[0]).toBe('tilt');
    devices.poll();
    finger('pointerdown', 400, 200);
    finger('pointermove', 300, 200);
    expect(devices.poll().steer).toBeGreaterThan(0.6);
  });

  it('turned like a wheel it steers, and a finger on the road changes nothing', () => {
    const { devices, wheel, finger, turn } = phone();
    devices.poll();
    turn(-20, -89.9);
    expect(devices.poll().steer).toBeGreaterThan(0.5);
    finger('pointerdown', 400, 200);
    finger('pointermove', 600, 200);
    expect(devices.poll().steer).toBeGreaterThan(0.5);
    finger('pointerup', 600, 200);
    expect(devices.poll().steer).toBeGreaterThan(0.5);
    turn(20, -89.9);
    expect(devices.poll().steer).toBeLessThan(-0.5);
    expect(wheel.tilting).toBe(true);
  });

  it('lying flat on a table it is steered by the finger, and picked up it is the wheel again', () => {
    const { devices, wheel, finger, turn } = phone();
    devices.poll();
    turn(0, 0);
    expect(wheel).toMatchObject({ felt: true, tilting: false, by: 'tilt' });
    finger('pointerdown', 400, 200);
    finger('pointermove', 300, 200);
    // The phone goes on telling that it lies flat.
    turn(0, 0);
    expect(devices.poll().steer).toBeGreaterThan(0.6);
    finger('pointerup', 300, 200);
    turn(20, -89.9);
    expect(devices.poll().steer).toBeLessThan(-0.5);
    turn(0, 0);
    expect(devices.poll().steer).toBe(0);
  });

  it('knows a phone without the sense from one that lies flat', () => {
    const { wheel, turn } = phone();
    turn(null as unknown as number, null as unknown as number);
    expect(wheel).toMatchObject({ felt: false, tilting: false });
  });

  it('leaves a computer alone', () => {
    const { devices } = phone();
    devices.touch = null;
    expect(devices.poll()).toMatchObject({ throttle: 0, steer: 0, digitalSteer: true, digitalPedals: true });
  });
});

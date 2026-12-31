import { describe, expect, it } from 'vitest';
import { Devices } from '../src/input/devices';
import { TouchWheel, fingerDrive, tiltSteer, wheelAngle } from '../src/input/touch';

const DEG = 180 / Math.PI;

describe('a finger on the screen of a phone', () => {
  const W = 844, H = 390;

  it('does nothing where it came down', () => {
    expect(fingerDrive(0, 0, W, H).brake).toBe(0);
    expect(fingerDrive(0, 0, W, H).steer).toBeCloseTo(0);
    expect(fingerDrive(6, 10, W, H)).toMatchObject({ brake: 0 });
    expect(Math.abs(fingerDrive(6, 10, W, H).steer)).toBe(0);
  });

  it('steers to the side it moves to, more the further it goes, and never past full lock', () => {
    const left = fingerDrive(-60, 0, W, H).steer, more = fingerDrive(-100, 0, W, H).steer;
    expect(left).toBeGreaterThan(0.2);
    expect(more).toBeGreaterThan(left);
    expect(fingerDrive(60, 0, W, H).steer).toBeCloseTo(-left);
    expect(fingerDrive(-400, 0, W, H).steer).toBe(1);
    expect(fingerDrive(400, 0, W, H).steer).toBe(-1);
  });

  it('brakes when it is pulled down, not when it is pushed up, and not by the little a steering thumb wanders', () => {
    expect(fingerDrive(-80, 20, W, H).brake).toBe(0);
    expect(fingerDrive(0, -150, W, H).brake).toBe(0);
    expect(fingerDrive(0, 70, W, H).brake).toBeGreaterThan(0.3);
    expect(fingerDrive(0, 200, W, H).brake).toBe(1);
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
function phone(): { devices: Devices; wheel: TouchWheel; finger: (type: string, x: number, y: number, more?: object) => void } {
  const on: Record<string, ((e: object) => void)[]> = {};
  const listen = (type: string, fn: (e: object) => void): void => void (on[type] ??= []).push(fn);
  const target = { addEventListener: listen, innerWidth: 844, innerHeight: 390 } as unknown as Window;
  const devices = new Devices(target);
  const wheel = (devices.touch = new TouchWheel(target, { addEventListener: listen } as unknown as HTMLElement));
  (globalThis as { navigator?: object }).navigator ??= {};
  return { devices, wheel, finger: (type, x, y, more = {}) => on[type]?.forEach((fn) => fn({ pointerId: 1, pointerType: 'touch', clientX: x, clientY: y, ...more })) };
}

describe('the game on a phone', () => {
  it('waits for the first touch, then gives gas by itself', () => {
    const { devices, finger } = phone();
    expect(devices.poll()).toMatchObject({ throttle: 0, steer: 0 });
    finger('pointerdown', 400, 200);
    expect(devices.poll()).toMatchObject({ throttle: 1, brake: 0, digitalSteer: false });
    finger('pointerup', 400, 200);
    // The finger is gone and the car goes on.
    expect(devices.poll()).toMatchObject({ throttle: 1 });
    expect(devices.poll().steer).toBeCloseTo(0);
  });

  it('steers with the finger and lets go of the wheel with it', () => {
    const { devices, finger } = phone();
    devices.poll();
    finger('pointerdown', 400, 200);
    finger('pointermove', 300, 200);
    expect(devices.poll().steer).toBeGreaterThan(0.6);
    finger('pointermove', 520, 200);
    expect(devices.poll().steer).toBeLessThan(-0.6);
    finger('pointerup', 520, 200);
    expect(devices.poll().steer).toBe(0);
  });

  it('brakes with the finger pulled down and gives no gas meanwhile: held at a stop, that is reverse', () => {
    const { devices, finger } = phone();
    devices.poll();
    finger('pointerdown', 400, 150);
    finger('pointermove', 400, 330);
    expect(devices.poll()).toMatchObject({ throttle: 0, brake: 1, digitalPedals: false });
  });

  it('keeps the finger out of the menus, and waits for a touch again after them', () => {
    const { devices, wheel, finger } = phone();
    devices.poll();
    finger('pointerdown', 400, 200);
    devices.menu = true;
    expect(devices.poll()).toMatchObject({ throttle: 0, steer: 0 });
    finger('pointerup', 400, 200);
    finger('pointerdown', 400, 200);
    finger('pointermove', 300, 200);
    expect(wheel.steer).toBe(0);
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

  it('with the phone as the wheel a finger is the brake, until the phone stops telling how it is held', () => {
    const { devices, wheel, finger } = phone();
    wheel.by = 'tilt';
    devices.poll();
    // No word from the phone yet: the finger steers as ever.
    finger('pointerdown', 400, 200);
    finger('pointermove', 300, 200);
    expect(devices.poll()).toMatchObject({ brake: 0 });
    expect(devices.poll().steer).toBeGreaterThan(0.6);
  });

  it('leaves a computer alone', () => {
    const { devices } = phone();
    devices.touch = null;
    expect(devices.poll()).toMatchObject({ throttle: 0, steer: 0, digitalSteer: true, digitalPedals: true });
  });
});

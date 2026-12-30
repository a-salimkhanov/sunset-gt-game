import { describe, expect, it } from 'vitest';
import { LICENCES, PACE, TestRun, allTests, distanceOf, medalFor, medalTimes, pilotTime } from '../../src/career/licences';
import { carById } from '../../src/data/cars';
import { World } from '../../src/sim/world';
import { KeyboardBot, line, track } from '../helpers';

describe.each(allTests().map((t) => [t.id, t] as const))('test %s', (id, test) => {
  it('has medals in order that the autopilot can still drive', () => {
    const [gold, silver, bronze] = medalTimes(id);
    expect(gold).toBeGreaterThan(5);
    expect(silver).toBeGreaterThan(gold);
    expect(bronze).toBeGreaterThan(silver);
    // After a change to the physics, the autopilot or the track: npm run medals.
    const best = pilotTime(test, track, line, PACE[0]);
    expect(best, 'npm run medals').not.toBeNull();
    expect(Math.abs(best! - gold), 'npm run medals').toBeLessThan(gold * 0.03);
    expect(medalFor(id, gold)).toBe(3);
    expect(medalFor(id, silver)).toBe(2);
    expect(medalFor(id, bronze)).toBe(1);
    expect(medalFor(id, bronze + 0.01)).toBe(0);
    // The clock would show the time of the medal.
    expect(medalFor(id, gold + 0.004)).toBe(3);
  });
});

it('every licence has four to six tests', () => {
  for (const l of LICENCES) {
    expect(l.length).toBeGreaterThanOrEqual(4);
    expect(l.length).toBeLessThanOrEqual(6);
  }
});

it.each(LICENCES[0].filter((t) => t.zone === undefined))('a careful beginner on a keyboard gets at least bronze in $id', (test) => {
  const world = new World(track);
  const spec = carById(test.car);
  const car = world.addCar(spec);
  const p = { x: 0, y: 0, z: 0 };
  track.point(test.from, line.offsetAt(test.from), p);
  car.place(track, p.x, p.z, track.yawAt(test.from), test.from);
  const run = new TestRun(test, track);
  // Brakes too early and uses half the width of the road.
  const driver = new KeyboardBot(spec, 0.75, 12, 0.5);
  while (!run.done) {
    driver.drive(car, 1 / 120);
    world.step();
    run.step(car, world.events);
  }
  expect(run.fail).toBeNull();
  expect(medalFor(test.id, run.time)).toBeGreaterThanOrEqual(1);
});

describe('an attempt', () => {
  const start = (index: number, at: number, lateral = 0, speed = 0) => {
    const test = LICENCES[0][index];
    const world = new World(track);
    const car = world.addCar(carById(test.car));
    const p = { x: 0, y: 0, z: 0 };
    track.point(at, lateral, p);
    car.place(track, p.x, p.z, track.yawAt(at), at);
    if (speed) car.launchAt(speed);
    return { world, car, test, run: new TestRun(test, track) };
  };

  it('waits for the throttle', () => {
    const { world, car, run, test } = start(1, LICENCES[0][1].from);
    for (let i = 0; i < 240; i++) {
      world.step();
      run.step(car, world.events);
    }
    expect(run.phase).toBe('ready');
    expect(run.time).toBe(0);
    car.controls.throttle = 1;
    for (let i = 0; i < 240; i++) {
      world.step();
      run.step(car, world.events);
    }
    expect(run.phase).toBe('running');
    expect(run.time).toBeCloseTo(2, 1);
    expect(run.progress).toBeCloseTo(car.ground.s - test.from, 1);
  });

  it('fails on the grass', () => {
    const { world, car, run, test } = start(1, LICENCES[0][1].from, 7, 15);
    expect(test.zone).toBeUndefined();
    for (let i = 0; i < 60; i++) {
      world.step();
      run.step(car, world.events);
    }
    expect(run.phase).toBe('failed');
    expect(run.fail).toBe('off');
  });

  it('fails when the car rolls through the stop zone', () => {
    const { world, car, run } = start(0, LICENCES[0][0].from, 0, 30);
    for (let i = 0; i < 120 * 20 && !run.done; i++) {
      car.controls.throttle = 0.6;
      world.step();
      run.step(car, world.events);
    }
    expect(run.fail).toBe('past');
  });

  it('measures a whole lap from the start line', () => {
    const lap = LICENCES[1].find((t) => !t.length)!;
    expect(distanceOf(lap, track)).toBe(track.length);
  });
});

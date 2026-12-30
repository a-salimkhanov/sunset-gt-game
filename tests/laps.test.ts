import { describe, expect, it } from 'vitest';
import { Autopilot } from '../src/ai/autopilot';
import { makeCarState, S } from '../src/core/carstate';
import { CARS, carById } from '../src/data/cars';
import { autopilotLap } from '../src/debug/lap';
import { formatTime, LapTimer } from '../src/game/laps';
import { Session } from '../src/game/session';
import { StateRecorder } from '../src/replay/recorder';
import { KeyboardBot, line, track } from './helpers';

describe.each(CARS.map((c) => [c.id]))('%s', (id) => {
  it('autopilot completes a flying lap without leaving the road or touching a barrier', () => {
    const r = autopilotLap(carById(id), track, line);
    expect(r.done).toBe(true);
    expect(r.impacts).toBe(0);
    expect(r.offSteps).toBe(0);
    expect(r.time).toBeGreaterThan(90);
    expect(r.time).toBeLessThan(140);
  });

  it('a clumsy keyboard player gets round without spinning', () => {
    const spec = carById(id);
    const s = new Session(track, line, [{ spec, driver: new KeyboardBot(spec, 0.72) }]);
    const p = s.participants[0];
    let worst = 0;
    for (let i = 0; i < 120 * 200 && p.laps.laps < 1; i++) {
      s.step();
      if (p.car.speed > 8) worst = Math.max(worst, Math.abs(p.car.bodySlip));
    }
    expect(p.laps.laps).toBe(1);
    expect(worst).toBeLessThan(0.9);
  });
});

describe('lap timer', () => {
  const run = (t: LapTimer, from: number, to: number, v = 40): number => {
    let laps = 0;
    for (let s = from; Math.sign(v) * (to - s) > 0; s += v / 120) if (t.step(track.wrap(s))) laps++;
    return laps;
  };

  it('times a lap to a fraction of a step', () => {
    const t = new LapTimer(track, null);
    expect(run(t, -20, track.length + 5)).toBe(1);
    expect(t.last).toBeCloseTo(track.length / 40, 3);
    expect(t.best).toBe(t.last);
  });

  it('ignores driving back and forth over the line', () => {
    const t = new LapTimer(track, null);
    run(t, -20, 30);
    run(t, 30, -20, -40);
    expect(run(t, -20, 30)).toBe(0);
    expect(t.laps).toBe(0);
  });

  it('formats times', () => {
    expect(formatTime(127.4216)).toBe('2:07.422');
    expect(formatTime(59.9996)).toBe('1:00.000');
    expect(formatTime(null)).toBe('-:--.---');
  });
});

it('the recorder plays back what happened', () => {
  const spec = carById('vela');
  const s = new Session(track, line, [{ spec, driver: new Autopilot(line, spec) }]);
  const rec = new StateRecorder(1, 5);
  const truth: number[] = [];
  for (let i = 0; i < 120 * 8; i++) {
    s.step();
    truth.push(s.participants[0].car.pos.x);
    rec.record(s.world.tick, (c, out, o) => s.participants[c].car.writeState(out, o));
  }
  expect(rec.duration).toBeCloseTo(5, 1);
  const out = makeCarState();
  rec.sample(0, rec.duration - 1, out);
  const at = truth.length - 1 - (s.world.tick % rec.every) - 120;
  expect(out[S.x]).toBeCloseTo(truth[at], 1);
});

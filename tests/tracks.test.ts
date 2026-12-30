import { describe, expect, it } from 'vitest';
import { carById } from '../src/data/cars';
import { TRACKS } from '../src/data/tracks';
import { autopilotLap } from '../src/debug/lap';
import { RacingLine } from '../src/track/line';
import { Track, makeFrame } from '../src/track/track';

/** What the game takes for granted about any track. The home track has its own tests on top. */
describe.each(TRACKS.map((data) => [data.id, data] as const))('%s', (_, data) => {
  const track = new Track(data), line = new RacingLine(track);

  it('has room for a grid: the last 90 m before the line are straight and level enough to stand on', () => {
    for (let s = track.length - 90; s < track.length; s += 5) {
      const f = track.frameAt(s, makeFrame());
      expect(Math.abs(f.curvature), `at ${s.toFixed(0)}`).toBeLessThan(1 / 300);
      expect(Math.abs(f.grade)).toBeLessThan(0.05);
      expect(f.half).toBeGreaterThan(4.5);
    }
  });

  it('timing checkpoints lie on the lap, in order', () => {
    const { checkpoints } = data;
    expect(checkpoints.length).toBeGreaterThan(1);
    checkpoints.forEach((s, i) => expect(s).toBeGreaterThan(i ? checkpoints[i - 1] + 100 : 100));
    expect(checkpoints[checkpoints.length - 1]).toBeLessThan(track.length - 100);
  });

  it('parts of the lap keep clear of each other', () => {
    const frames = Array.from({ length: Math.floor(track.length / 6) }, (_, i) => track.frameAt(i * 6, makeFrame()));
    let gap = Infinity;
    for (const a of frames)
      for (const b of frames)
        if (Math.abs(track.delta(a.s, b.s)) > 120) gap = Math.min(gap, Math.hypot(a.x - b.x, a.z - b.z) - (a.barrierLeft - a.barrierRight));
    expect(gap).toBeGreaterThan(4);
  });

  it.each(['nori', 'vela', 'rook'])('the autopilot laps it in a %s without touching anything', (id) => {
    const r = autopilotLap(carById(id), track, line);
    expect(r.done).toBe(true);
    expect(r.impacts).toBe(0);
    expect(r.offSteps).toBe(0);
  });
});

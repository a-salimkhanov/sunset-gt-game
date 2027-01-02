import { SpeedPlan } from '../ai/plan';
import { dressed } from '../career/tune';
import { CARS } from '../data/cars';
import { TRACKS } from '../data/tracks';
import { RacingLine } from '../track/line';
import { Track } from '../track/track';

/** Seconds of a lap by the autopilot's plan, for every track and car as the quick race sends it out. */
export function paces(): Record<string, Record<string, number>> {
  const on = (data: (typeof TRACKS)[number]): Record<string, number> => {
    const line = new RacingLine(new Track(data));
    return Object.fromEntries(CARS.map((c) => [c.id, new SpeedPlan(line, dressed(c, data)).lapTime]));
  };
  return Object.fromEntries(TRACKS.map((t) => [t.id, on(t)]));
}

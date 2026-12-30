import { Autopilot } from '../ai/autopilot';
import { dressed } from '../career/tune';
import { CARS } from '../data/cars';
import { TRACKS } from '../data/tracks';
import type { CarSpec } from '../sim/spec';
import { SIM_DT } from '../sim/types';
import { World } from '../sim/world';
import { RacingLine } from '../track/line';
import { Track } from '../track/track';

export interface LapResult {
  car: string;
  /** Flying lap, s. */
  time: number;
  done: boolean;
  impacts: number;
  /** Steps with all four wheels off the asphalt and kerbs. */
  offSteps: number;
  maxOffset: number;
  topKmh: number;
  minKmh: number;
  maxSlipDeg: number;
}

/** Headless flying lap by the autopilot. Used by tests and by the report. */
export function autopilotLap(spec: CarSpec, track: Track, line = new RacingLine(track), skill?: number, log?: (s: string) => void): LapResult {
  const world = new World(track);
  const car = world.addCar(spec);
  const start = track.length - 40;
  const p = { x: 0, y: 0, z: 0 };
  track.point(start, line.offsetAt(start), p);
  car.place(track, p.x, p.z, track.yawAt(start), start);
  const pilot = new Autopilot(line, spec, skill);
  const r: LapResult = { car: spec.id, time: NaN, done: false, impacts: 0, offSteps: 0, maxOffset: 0, topKmh: 0, minKmh: 999, maxSlipDeg: 0 };
  let crossings = 0, t0 = 0, last = car.ground.s;
  for (let i = 0; i < 120 * 600; i++) {
    pilot.drive(car, SIM_DT);
    world.step();
    const s = car.ground.s;
    if (last > track.length * 0.9 && s < track.length * 0.1) {
      crossings++;
      const over = s / Math.max(1, car.speed);
      if (crossings === 1) t0 = world.time - over;
      if (crossings === 2) {
        r.time = world.time - over - t0;
        r.done = true;
        break;
      }
    }
    last = s;
    r.impacts += world.events.filter((e) => e.type === 'impact').length;
    if (car.wheels.every((w) => w.surface === 2)) r.offSteps++;
    r.maxOffset = Math.max(r.maxOffset, Math.abs(car.ground.lateral));
    r.topKmh = Math.max(r.topKmh, car.speed * 3.6);
    if (crossings) r.minKmh = Math.min(r.minKmh, car.speed * 3.6);
    r.maxSlipDeg = Math.max(r.maxSlipDeg, (Math.abs(car.bodySlip) * 180) / Math.PI);
    if (log && i % 60 === 0)
      log(`${world.time.toFixed(1)} s=${s.toFixed(0)} lat=${car.ground.lateral.toFixed(1)} (${line.offsetAt(s).toFixed(1)}) v=${(car.speed * 3.6).toFixed(0)}/${(pilot.plan.at(s) * 3.6).toFixed(0)} g${car.gear} slip=${((car.bodySlip * 180) / Math.PI).toFixed(1)} rho=${car.wheels.map((w) => w.rho.toFixed(1)).join(',')} st=${car.controls.steer.toFixed(2)}`);
  }
  return r;
}

/** One flying lap per car on every track; on gravel with the kit on, and the time without it. */
export const lapReport = (log?: (s: string) => void, only?: string): string => TRACKS.map((data) => lapsOn(new Track(data), log, only)).join('\n\n');

function lapsOn(track: Track, log?: (s: string) => void, only?: string): string {
  const line = new RacingLine(track);
  const rows = [`${track.data.name} (${track.data.id}), lap ${track.length.toFixed(0)} m, autopilot`];
  for (const c of CARS) {
    if (only && only !== c.id) continue;
    const spec = dressed(c, track.data);
    const r = autopilotLap(spec, track, line, undefined, log);
    const bare = spec === c ? '' : `  without the kit ${autopilotLap(c, track, line).time.toFixed(2)}s`;
    rows.push(
      `${c.id.padEnd(8)} ${r.done ? r.time.toFixed(2) + 's' : 'DNF'}  impacts ${r.impacts}  off ${r.offSteps}  max offset ${r.maxOffset.toFixed(2)} m  ${r.minKmh.toFixed(0)}..${r.topKmh.toFixed(0)} km/h  max slip ${r.maxSlipDeg.toFixed(1)} deg${bare}`,
    );
  }
  return rows.join('\n');
}

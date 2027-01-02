import { Autopilot } from '../ai/autopilot';
import type { Driver } from '../core/driver';
import { makeCarState } from '../core/carstate';
import { Session } from '../game/session';
import { openGhost, packGhost } from '../ghost/file';
import { CHANNELS, HZ, packFrames } from '../ghost/frames';
import { LapRecorder } from '../ghost/recorder';
import { TIMES_VERSION, type Board, type Me, type Online, type TimeAnswer, type TimeRow } from '../net/types';
import type { CarSpec } from '../sim/spec';
import type { RacingLine } from '../track/line';

interface Lap {
  track: string;
  nickname: string;
  car: string;
  ms: number;
  file: Uint8Array | null;
}

/** A table as long as this; whoever is below it gets a line of his own. */
const TOP = 10;

/** A server inside the page, for work on the tables and for tests. Players never get it: only the dev server loads this file. */
export class FakeOnline implements Online {
  accounts = true;
  me: Me | null = { nickname: 'Test' };
  /** No answer to anything. */
  down = false;
  /** How long an answer takes, ms. */
  delay = 0;
  readonly laps: Lap[] = [];
  private readonly watchers = new Set<() => void>();

  /** Changes who is there, as a sign-in would. */
  become(me: Me | null, accounts = true): void {
    Object.assign(this, { me, accounts });
    for (const fn of this.watchers) fn();
  }

  add(track: string, nickname: string, car: string, ms: number, file: Uint8Array | null = null): void {
    this.laps.push({ track, nickname, car, ms, file });
  }

  private async answer<T>(give: () => T): Promise<T | null> {
    await new Promise((done) => setTimeout(done, this.delay));
    return this.down ? null : give();
  }

  private rows(track: string, car: string | null): TimeRow[] {
    const best = new Map<string, Lap>();
    for (const lap of this.laps) {
      if (lap.track !== track || (car && lap.car !== car)) continue;
      if (lap.ms < (best.get(lap.nickname)?.ms ?? Infinity)) best.set(lap.nickname, lap);
    }
    const all = [...best.values()].sort((a, b) => a.ms - b.ms);
    return all.map((l) => ({
      place: 1 + all.findIndex((x) => x.ms === l.ms), nickname: l.nickname, car: l.car, ms: l.ms,
      when: '2026-12-31T12:00:00Z', ghost: String(this.laps.indexOf(l)), mine: l.nickname === this.me?.nickname,
    }));
  }

  board(track: string, car: string | null): Promise<Board | null> {
    return this.answer(() => {
      const rows = this.rows(track, car);
      return { track, car, top: rows.slice(0, TOP), mine: rows.slice(TOP).find((r) => r.mine) ?? null, players: rows.length };
    });
  }

  ghost(id: string): Promise<Uint8Array | null> {
    return this.answer(() => this.laps[Number(id)]?.file ?? null);
  }

  async send(track: string, car: string, file: Uint8Array): Promise<TimeAnswer | null> {
    const opened = await openGhost(file), name = this.me?.nickname;
    if (!opened || !name) return null;
    return this.answer(() => {
      const { ms } = opened.head, old = this.rows(track, car).find((r) => r.mine), better = !old || ms < old.ms;
      if (better) this.add(track, name, car, ms, file);
      const now = this.rows(track, car).find((r) => r.mine)!;
      return { better, place: now.place, ms: now.ms };
    });
  }

  watch(fn: () => void): () => void {
    this.watchers.add(fn);
    return () => this.watchers.delete(fn);
  }
}

/** One flying lap, driven at once and packed like the player's own. */
export async function driveLap(line: RacingLine, spec: CarSpec, driver: Driver = new Autopilot(line, spec)): Promise<{ ms: number; rows: Float32Array; file: Uint8Array }> {
  const session = new Session(line.track, line, [{ spec, driver }]), [me] = session.participants;
  const recorder = new LapRecorder(), state = makeCarState();
  for (let i = 0; i < 120 * 600; i++) {
    session.step();
    me.car.writeState(state);
    const rows = recorder.step(state, me.laps.running ? me.laps.current : null, me.lapEvent?.time ?? null);
    if (!rows) continue;
    const ms = Math.round(me.lapEvent!.time * 1000);
    return { ms, rows, file: await packGhost({ track: line.track.data.id, car: spec.id, paint: spec.paint, ms, hz: HZ, frames: rows.length / CHANNELS }, TIMES_VERSION, packFrames(rows)) };
  }
  throw new Error('No lap in ten minutes');
}

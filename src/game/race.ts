import { SIM_DT } from '../sim/types';
import type { Participant } from './session';

/** What the organiser of a race decides. The career builds it, `app.start` takes it. */
export interface RaceRules {
  laps: number;
  /** Seconds the cars are held on the grid before the green light. */
  countdown: number;
}

export type RacePhase = 'grid' | 'racing' | 'finished';

export interface Standing {
  /** Participant index. The player is always 0. */
  index: number;
  /** 1 for the leader. */
  position: number;
  /** Lap the car is on, from 1 to rules.laps. */
  lap: number;
  /** Seconds behind the leader, 0 for the leader. */
  gap: number;
  /** Seconds behind the car one place ahead, 0 for the leader. */
  interval: number;
  /** Race time at the flag, or null while still racing. */
  finish: number | null;
  bestLap: number | null;
}

/** One line of the results table. */
export interface RaceResult {
  index: number;
  position: number;
  /** Driver's name, empty for the player. */
  name: string;
  /** Race time, s. An estimate from the pace so far while `finished` is false. */
  time: number;
  finished: boolean;
  /** Seconds behind the winner. */
  gap: number;
  bestLap: number | null;
}

/** Passing times are noted at marks this far apart, m. */
const MARK = 20;
/** About how fast a car crosses the line after the start, m/s. */
const OFF_THE_GRID = 15;

/**
 * Race state for the HUD, the career and the results screen. `phase` is 'finished' once the player
 * took the flag; the others race on until `complete`.
 */
export class Race {
  phase: RacePhase = 'grid';
  /** Seconds left on the grid. */
  countdown = 0;
  /** Seconds since the green light. */
  time = 0;
  /** Sorted by position. */
  standings: Standing[] = [];
  /** Metres covered per car, 0 at the line; counted step by step, so rolling back over the line is no lap. */
  private readonly covered: Float64Array;
  private readonly last: Float64Array;
  /** Race time at which each car reached each mark. */
  private readonly passed: Float64Array[];
  private readonly marks: Int32Array;

  constructor(readonly rules: RaceRules, private readonly trackLength: number, private readonly participants: readonly Participant[]) {
    const n = participants.length;
    this.covered = new Float64Array(n);
    this.last = new Float64Array(n);
    this.marks = new Int32Array(n);
    this.passed = participants.map(() => new Float64Array(Math.ceil((rules.laps * trackLength) / MARK) + 2));
    this.restart();
  }

  /** Everybody has taken the flag. */
  get complete(): boolean {
    return this.standings.every((st) => st.finish !== null);
  }

  /** Back to the countdown. The session puts the cars on the grid first. */
  restart(): void {
    this.countdown = this.rules.countdown;
    this.phase = this.countdown > 0 ? 'grid' : 'racing';
    this.time = 0;
    this.standings = this.participants.map((p) => ({ index: p.index, position: p.index + 1, lap: 1, gap: 0, interval: 0, finish: null, bestLap: null }));
    for (const p of this.participants) this.regrid(p.index);
    this.marks.fill(0);
    this.rank();
  }

  /** The car was put on its grid slot. The laps it has completed count, the one it was on starts again. */
  regrid(index: number): void {
    const { car, laps } = this.participants[index];
    this.last[index] = car.ground.s;
    if (this.standings.find((st) => st.index === index)?.finish == null) this.covered[index] = laps.laps * this.trackLength + this.toLine(car.ground.s);
  }

  /** Whether this car has taken the flag. */
  finished(index: number): boolean {
    return this.standings.some((st) => st.index === index && st.finish !== null);
  }

  /** Metres covered since the line was crossed for the first time; negative on the grid. */
  progress(p: Participant): number {
    return this.covered[p.index];
  }

  /** Call after the lap timers of a step. */
  step(): void {
    if (this.phase === 'grid') {
      this.countdown = Math.max(0, this.countdown - SIM_DT);
      if (this.countdown === 0) this.phase = 'racing';
      return;
    }
    this.time += SIM_DT;
    for (const st of this.standings) {
      const p = this.participants[st.index];
      this.advance(p);
      if (st.finish === null && p.laps.laps >= this.rules.laps) {
        st.finish = this.time - p.laps.current;
        p.entry.driver.finish?.();
      }
      if (p.lapEvent && p.laps.laps <= this.rules.laps && (st.bestLap === null || p.lapEvent.time < st.bestLap)) st.bestLap = p.lapEvent.time;
      st.lap = Math.min(p.laps.laps + 1, this.rules.laps);
    }
    this.rank();
    if (this.standings.some((st) => st.index === 0 && st.finish !== null)) this.phase = 'finished';
  }

  /** The table as it stands. Cars still on the road get the time they are heading for. */
  results(): RaceResult[] {
    const total = this.rules.laps * this.trackLength;
    const rows = this.standings.map((st): RaceResult => {
      const p = this.participants[st.index];
      const done = Math.max(1, this.covered[st.index]);
      const pace = Math.max(8, done / Math.max(1, this.time));
      const time = st.finish ?? this.time + Math.max(0, total - done) / pace;
      return { index: st.index, position: st.position, name: p.entry.name ?? '', time, finished: st.finish !== null, gap: 0, bestLap: st.bestLap };
    });
    // An estimate must not beat somebody who is ahead on the road.
    for (let i = 1; i < rows.length; i++) rows[i].time = Math.max(rows[i].time, rows[i - 1].time);
    for (const r of rows) r.gap = r.time - rows[0].time;
    return rows;
  }

  private toLine(s: number): number {
    return s > this.trackLength / 2 ? s - this.trackLength : s;
  }

  private advance(p: Participant): void {
    const i = p.index;
    const { s } = p.car.ground;
    const moved = this.toLine((s - this.last[i] + this.trackLength) % this.trackLength);
    this.last[i] = s;
    this.covered[i] += moved;
    const times = this.passed[i];
    while (this.marks[i] < times.length && this.covered[i] >= this.marks[i] * MARK) {
      const past = this.covered[i] - this.marks[i] * MARK;
      times[this.marks[i]++] = this.time - (moved > 0 ? Math.min(1, past / moved) * SIM_DT : 0);
    }
  }

  /** Seconds since `leader` was where `index` is now. */
  private behind(index: number, leader: number): number {
    const at = this.covered[index], front = this.covered[leader];
    const k = Math.floor(at / MARK);
    const times = this.passed[leader];
    // On the way from the grid to the line there are no marks yet.
    if (this.marks[leader] === 0) return Math.max(0, (front - at) / Math.max(10, this.participants[leader].car.speed));
    // Still before the line: since the leader crossed it, and the way that is left at the speed of a start.
    if (at < 0) return Math.min(this.time, Math.max(0, this.time - times[0] - at / OFF_THE_GRID));
    // Beyond his last mark the leader is where he is right now.
    const last = k + 1 >= this.marks[leader];
    const from = times[Math.min(k, this.marks[leader] - 1)];
    const u = last ? (at - k * MARK) / Math.max(1e-6, front - k * MARK) : at / MARK - k;
    return Math.max(0, this.time - (from + ((last ? this.time : times[k + 1]) - from) * Math.min(1, u)));
  }

  private rank(): void {
    const { covered, standings } = this;
    standings.sort((a, b) => (a.finish ?? Infinity) - (b.finish ?? Infinity) || covered[b.index] - covered[a.index]);
    const gap = (a: Standing, b: Standing): number =>
      a.finish !== null && b.finish !== null ? a.finish - b.finish : this.behind(a.index, b.index);
    for (let i = 0; i < standings.length; i++) {
      const st = standings[i];
      st.position = i + 1;
      st.gap = i ? Math.max(standings[i - 1].gap, gap(st, standings[0])) : 0;
      st.interval = i ? Math.min(st.gap, gap(st, standings[i - 1])) : 0;
    }
  }
}

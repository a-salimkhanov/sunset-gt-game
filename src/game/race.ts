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
  /** Race time at the flag, or null while still racing. */
  finish: number | null;
  bestLap: number | null;
}

/** Race state for the HUD, the career and the results screen. `phase` is 'finished' once the player took the flag. */
export class Race {
  phase: RacePhase = 'grid';
  /** Seconds left on the grid. */
  countdown: number;
  /** Seconds since the green light. */
  time = 0;
  /** Sorted by position. */
  standings: Standing[];

  constructor(readonly rules: RaceRules, private readonly trackLength: number, private readonly participants: readonly Participant[]) {
    this.countdown = rules.countdown;
    if (this.countdown <= 0) this.phase = 'racing';
    this.standings = participants.map((p) => ({ index: p.index, position: p.index + 1, lap: 1, gap: 0, finish: null, bestLap: null }));
    this.sort();
  }

  /** Metres covered since the line was crossed for the first time; negative on the grid. */
  progress(p: Participant): number {
    const s = p.car.ground.s;
    return p.laps.running ? p.laps.laps * this.trackLength + s : s - this.trackLength;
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
      if (st.finish === null && p.laps.laps >= this.rules.laps) st.finish = this.time - p.laps.current;
      if (p.lapEvent && (st.bestLap === null || p.lapEvent.time < st.bestLap)) st.bestLap = p.lapEvent.time;
      st.lap = Math.min(p.laps.laps + 1, this.rules.laps);
    }
    this.sort();
    if (this.standings.some((st) => st.index === 0 && st.finish !== null)) this.phase = 'finished';
  }

  private sort(): void {
    const at = (st: Standing): number => this.progress(this.participants[st.index]);
    this.standings.sort((a, b) => (a.finish ?? Infinity) - (b.finish ?? Infinity) || at(b) - at(a));
    const first = this.standings[0];
    this.standings.forEach((st, i) => {
      st.position = i + 1;
      const v = Math.max(10, this.participants[st.index].car.speed);
      st.gap = st.finish !== null && first.finish !== null ? st.finish - first.finish : Math.max(0, (at(first) - at(st)) / v);
    });
  }
}

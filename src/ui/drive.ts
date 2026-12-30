import type { SessionContext } from '../app/module';
import { music } from '../audio/music';
import type { Job } from '../career';
import type { Payout, TestOutcome } from '../career/career';
import { LICENCES, TestRun, medalTimes, schoolCar, type LicenceTest } from '../career/licences';
import { TestMarkers } from '../career/markers';
import { mix } from '../career/random';
import { gridOf, type Round, type Series } from '../career/series';
import { HOME_TRACK } from '../data/tracks';
import type { Action } from '../input/devices';
import type { SimEvent } from '../sim/types';
import type { Front } from './front';
import { PauseScreen, ResultsScreen, TestResultScreen } from './screens/overlays';
import { RacesScreen } from './screens/races';
import { SchoolScreen } from './screens/school';
import { TitleScreen } from './screens/title';
import { TownScreen } from './screens/town';
import { T } from './strings';

/** Seconds between the flag and the results, and between their updates. */
const FLAG_PAUSE = 2.2;
const TABLE_EVERY = 0.5;

/** One race of the career, from the grid to the money. */
export class RaceDrive implements Job {
  readonly title: string;
  /** This round has been won before, so the prize is halved. */
  readonly repeat: boolean;
  private readonly seed: number;
  private pay: Payout | null = null;
  private wait = 0;
  private results: ResultsScreen | null = null;

  constructor(private readonly front: Front, private readonly series: Series, private readonly round: Round) {
    const { state } = front.career!;
    const done = state.rounds[round.id];
    this.repeat = done?.best === 1;
    this.seed = mix(state.seed, done?.runs ?? 0, series.rounds.indexOf(round), series.id.length) % 100_000;
    this.title = `${T.races.series[series.id][0]}, ${T.races.round(series.rounds.indexOf(round) + 1).toLowerCase()}`;
  }

  /** Surname of a rival. The same people meet in every round of a series. */
  private driver(index: number): string {
    return T.drivers[(this.series.id.charCodeAt(0) + this.series.id.length * 3 + index) % T.drivers.length];
  }

  async begin(): Promise<void> {
    const { front } = this;
    const { app } = front;
    const career = front.career!;
    const spec = career.spec(career.car!);
    await app.goTo(this.round.track ?? HOME_TRACK);
    const { rivals, rules } = gridOf(this.series, this.round, spec, app.line, this.seed);
    const ctx = await app.start(spec, undefined, rivals.map((r, i) => ({ ...r, name: this.driver(i + 1) })), rules);
    front.module.job = this;
    app.hud.race(ctx.session, T.results.you);
  }

  onStep(ctx: SessionContext, _events: readonly SimEvent[]): void {
    const { race } = ctx.session;
    if (this.pay || race?.phase !== 'finished') return;
    const me = race.standings.find((st) => st.index === 0)!;
    this.pay = this.front.career!.finishRace(this.series, this.round, me.position, (this.round.laps * ctx.track.length) / 1000);
    this.wait = FLAG_PAUSE;
  }

  onFrame(ctx: SessionContext, dt: number): void {
    if (!this.pay || ctx.playback) return;
    if (this.wait === FLAG_PAUSE) {
      // Not in onStep: the lap record of this very step still has to see the player at the wheel.
      this.front.app.autopilot();
      this.front.app.hud.say(T.hud.finish, FLAG_PAUSE);
    }
    this.wait -= dt;
    if (this.wait > 0) return;
    if (!this.results) {
      this.results = new ResultsScreen(this.front, this, this.pay);
      music.play('results');
      this.front.interrupt(this.results);
      this.wait = TABLE_EVERY;
    } else {
      this.results.update(ctx.session.race!);
      this.wait = TABLE_EVERY;
    }
  }

  onAction(_ctx: SessionContext, a: Action): boolean {
    if (this.pay) return a !== 'camera' && a !== 'replay';
    if (a === 'restart') this.again();
    else if (a === 'menu') this.front.reset(new PauseScreen(this.front, this, true));
    else return false;
    return true;
  }

  /** The same race from the grid. After the flag it is a new one: another prize, another field. */
  again(): void {
    if (this.pay) void new RaceDrive(this.front, this.series, this.round).begin();
    else this.front.app.restart();
  }

  leave(): void {
    const { front } = this;
    front.app.leave();
    front.reset(new TitleScreen(front), new TownScreen(front), new RacesScreen(front, this.series.id));
  }
}

/** One licence test: instant restarts, a verdict after every attempt. */
export class TestDrive implements Job {
  readonly records = false;
  private run: TestRun;
  private markers: TestMarkers | null = null;
  private wait = 0;
  private judged = false;
  private outcome: TestOutcome | null = null;

  constructor(private readonly front: Front, private readonly test: LicenceTest) {
    this.run = this.fresh();
  }

  private fresh(): TestRun {
    return new TestRun(this.test, this.front.app.venueOf(HOME_TRACK).track, medalTimes(this.test.id)[2] * 2.5);
  }

  /** The next test of the same licence, or of the next one once it is open. */
  get following(): LicenceTest | null {
    const level = LICENCES.findIndex((l) => l.includes(this.test));
    const next = LICENCES[level][LICENCES[level].indexOf(this.test) + 1];
    return next ?? (this.front.career!.licence > level ? (LICENCES[level + 1]?.[0] ?? null) : null);
  }

  async begin(): Promise<void> {
    const { front } = this;
    const { app } = front;
    await app.goTo(HOME_TRACK);
    const ctx = await app.start(schoolCar(this.test));
    front.module.job = this;
    this.markers = new TestMarkers(ctx.scene, app.track, this.test);
    this.again();
  }

  onStep({ focus }: SessionContext, events: readonly SimEvent[]): void {
    this.run.step(focus.car, events);
  }

  onFrame({ focus, playback }: SessionContext, dt: number): void {
    if (playback) return;
    const { front, run } = this;
    front.app.hud.showTest(run, Math.abs(focus.car.speed), medalTimes(this.test.id));
    if (!run.done || this.judged) return;
    if (this.wait === 0) {
      const passed = run.phase === 'passed';
      // Booked at once: whoever asks for another go before the verdict keeps the medal.
      if (passed) this.outcome = front.career!.finishTest(this.test, run.time);
      if (passed && this.test.zone === undefined) front.app.autopilot();
      else front.app.handsOff();
      this.wait = passed ? 0.7 : 0.35;
    }
    this.wait -= dt;
    if (this.wait > 0) return;
    this.judged = true;
    front.interrupt(new TestResultScreen(front, this, this.test, run.time, run.fail, this.outcome));
  }

  onAction(_ctx: SessionContext, a: Action): boolean {
    if (a === 'restart' || a === 'reset') this.again();
    else if (a === 'menu') {
      if (!this.run.done) this.front.reset(new PauseScreen(this.front, this, false));
    } else return a === 'replay';
    return true;
  }

  onEnd(): void {
    this.markers?.dispose();
    this.markers = null;
  }

  /** Another attempt: back to the start line in the same frame, without loading anything. */
  again(): void {
    const { front, test } = this;
    front.reset();
    this.run = this.fresh();
    this.wait = 0;
    this.judged = false;
    this.outcome = null;
    front.app.placePlayer(test.from);
    const level = LICENCES.findIndex((l) => l.includes(test));
    front.app.hud.test(this.run, `${T.licences[level]}-${LICENCES[level].indexOf(test) + 1}. ${T.school.tests[test.id][0]}`, medalTimes(test.id));
  }

  next(): void {
    const { following } = this;
    if (following) void new TestDrive(this.front, following).begin();
  }

  leave(): void {
    const { front } = this;
    front.app.leave();
    front.reset(new TitleScreen(front), new TownScreen(front), new SchoolScreen(front, this.test));
  }
}

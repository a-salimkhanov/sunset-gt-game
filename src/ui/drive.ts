import type { SessionContext } from '../app/module';
import { music } from '../audio/music';
import type { Job } from '../career';
import { quickGrid, type QuickSetup } from '../career/arcade';
import type { TestOutcome } from '../career/career';
import { LETTERS, LICENCES, TestRun, medalTimes, schoolCar, type LicenceTest } from '../career/licences';
import { TestMarkers } from '../career/markers';
import { mix } from '../career/random';
import { gridOf, type Round, type Series } from '../career/series';
import { dressed } from '../career/tune';
import { save } from '../core/storage';
import { HOME_TRACK, trackById } from '../data/tracks';
import type { RaceRules } from '../game/race';
import type { Entry } from '../game/session';
import { T } from '../i18n';
import type { Action } from '../input/devices';
import type { CarSpec } from '../sim/spec';
import type { SimEvent } from '../sim/types';
import type { RacingLine } from '../track/line';
import type { Front } from './front';
import { PauseScreen, ResultsScreen, TestResultScreen, type Outcome } from './screens/overlays';
import { QuickScreen } from './screens/quick';
import { RacesScreen } from './screens/races';
import { SchoolScreen } from './screens/school';
import { TitleScreen } from './screens/title';
import { TownScreen } from './screens/town';

/** Seconds between the flag and the results, and between their updates. */
const FLAG_PAUSE = 2.2;
const TABLE_EVERY = 0.5;

/** What every race shares: the grid, the flag, the table over the cars still on the road, pause and another go. */
export abstract class RaceJob implements Job {
  /** Which race this is, for the results. */
  abstract get title(): string;
  /** Decides who meets whom behind the wheels. */
  protected abstract readonly company: number;
  /** Set at the flag. */
  private outcome: Outcome | null = null;
  private wait = 0;
  private results: ResultsScreen | null = null;

  constructor(protected readonly front: Front) {}

  protected async race(track: string, spec: CarSpec, gridOn: (line: RacingLine) => { rivals: Entry[]; rules: RaceRules }): Promise<void> {
    const { app, module } = this.front;
    await app.goTo(track);
    const { rivals, rules } = gridOn(app.line);
    const ctx = await app.start(spec, undefined, rivals.map((r, i) => ({ ...r, name: this.driver(i) })), rules);
    module.job = this;
    app.hud.race(ctx.session);
  }

  private driver(i: number): string {
    return T.drivers[(this.company + i + 1) % T.drivers.length];
  }

  /** The same people, written in the letters of the language. */
  onLanguage({ session }: SessionContext): void {
    session.participants.slice(1).forEach((p, i) => (p.entry.name = this.driver(i)));
  }

  /** The player has crossed the line: what that brings. */
  protected abstract flag(ctx: SessionContext, place: number): Outcome;
  abstract begin(): Promise<void>;
  /** The same race again after the flag. */
  protected abstract anew(): RaceJob;
  abstract leave(): void;

  onStep(ctx: SessionContext, _events: readonly SimEvent[]): void {
    const { race } = ctx.session;
    if (this.outcome || race?.phase !== 'finished') return;
    this.outcome = this.flag(ctx, race.standings.find((st) => st.index === 0)!.position);
    this.wait = FLAG_PAUSE;
    // From now on the grid no longer explains the keys.
    save('raced', true);
  }

  onFrame(ctx: SessionContext, dt: number): void {
    if (!this.outcome || ctx.playback) return;
    if (this.wait === FLAG_PAUSE) {
      // Not in onStep: the lap record of this very step still has to see the player at the wheel.
      this.front.app.autopilot();
      this.front.app.hud.say(T.hud.finish, FLAG_PAUSE);
    }
    this.wait -= dt;
    if (this.wait > 0) return;
    if (!this.results) {
      this.results = new ResultsScreen(this.front, this, this.outcome);
      music.play('results');
      this.front.interrupt(this.results);
    } else this.results.update(ctx.session.race!);
    this.wait = TABLE_EVERY;
  }

  onAction(_ctx: SessionContext, a: Action): boolean {
    if (this.outcome) return a !== 'camera' && a !== 'replay';
    if (a === 'restart') this.again();
    else if (a === 'menu') this.front.reset(this.pause());
    else return false;
    return true;
  }

  protected abstract pause(): PauseScreen;

  /** The same race from the grid. After the flag it is a new one, with another field. */
  again(): void {
    if (this.outcome) void this.anew().begin();
    else this.front.app.restart();
  }
}

/** One race of the career, from the grid to the money. */
export class RaceDrive extends RaceJob {
  readonly needs = 'car';
  protected readonly company: number;
  /** This round has been won before, so the prize is halved. */
  private readonly repeat: boolean;
  private readonly seed: number;

  constructor(front: Front, private readonly series: Series, private readonly round: Round) {
    super(front);
    const { state } = front.career!;
    const done = state.rounds[round.id];
    this.repeat = done?.best === 1;
    this.seed = mix(state.seed, done?.runs ?? 0, series.rounds.indexOf(round), series.id.length) % 100_000;
    // The same people meet in every round of a series.
    this.company = series.id.charCodeAt(0) + series.id.length * 3;
  }

  get title(): string {
    const { series, round } = this;
    return T.races.roundOf(T.races.series[series.id][0], series.rounds.indexOf(round) + 1);
  }

  begin(): Promise<void> {
    const career = this.front.career!;
    const spec = career.specFor(career.car!, this.round);
    return this.race(this.round.track ?? HOME_TRACK, spec, (line) => gridOf(this.series, this.round, spec, line, this.seed));
  }

  protected flag(ctx: SessionContext, place: number): Outcome {
    return { place, repeat: this.repeat, pay: this.front.career!.finishRace(this.series, this.round, place, (this.round.laps * ctx.track.length) / 1000) };
  }

  protected anew(): RaceJob {
    return new RaceDrive(this.front, this.series, this.round);
  }

  protected pause(): PauseScreen {
    return new PauseScreen(this.front, this, () => T.pause.leave, () => T.pause.note);
  }

  leave(): void {
    const { front } = this;
    front.app.leave();
    front.home(new TitleScreen(front), new TownScreen(front), new RacesScreen(front, this.series.id));
  }
}

/** The quick race: any car, no money. Laps count for the records of the free drive. */
export class QuickDrive extends RaceJob {
  private readonly seed = Math.floor(Math.random() * 100_000);
  protected readonly company = this.seed;

  constructor(front: Front, private readonly car: CarSpec, private readonly setup: QuickSetup) {
    super(front);
  }

  get title(): string {
    return `${T.tracks[this.setup.track][0]}, ${T.quick.levels[this.setup.level]}`;
  }

  begin(): Promise<void> {
    const spec = dressed(this.car, trackById(this.setup.track));
    return this.race(this.setup.track, spec, (line) => quickGrid(spec, this.setup, line, this.seed));
  }

  protected flag(_ctx: SessionContext, place: number): Outcome {
    return { place };
  }

  protected anew(): RaceJob {
    return new QuickDrive(this.front, this.car, this.setup);
  }

  protected pause(): PauseScreen {
    return new PauseScreen(this.front, this, () => T.quick.change);
  }

  /** Back to the choice, with the cursor on the car. */
  leave(): void {
    const { front } = this;
    front.app.leave();
    front.reset(new TitleScreen(front), new QuickScreen(front));
  }
}

/** One licence test: instant restarts, a verdict after every attempt. */
export class TestDrive implements Job {
  readonly records = false;
  readonly needs = 'career';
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
      if (!this.run.done) this.front.reset(new PauseScreen(this.front, this, () => T.pause.leaveTest));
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
    front.app.hud.test(this.run, () => `${LETTERS[level]}-${LICENCES[level].indexOf(test) + 1}. ${T.school.tests[test.id][0]}`, medalTimes(test.id));
  }

  next(): void {
    const { following } = this;
    if (following) void new TestDrive(this.front, following).begin();
  }

  leave(): void {
    const { front } = this;
    front.app.leave();
    front.home(new TitleScreen(front), new TownScreen(front), new SchoolScreen(front, this.test));
  }
}

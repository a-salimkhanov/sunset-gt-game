import { Group } from 'three';
import type { GameModule, SessionContext } from '../app/module';
import { dressed } from '../career/tune';
import { S, makeCarState } from '../core/carstate';
import { CARS, carById } from '../data/cars';
import type { LapEvent } from '../game/laps';
import { T } from '../i18n';
import { GHOST_LIMIT, TIMES_VERSION } from '../net/types';
import { loadCarModel } from '../render/cars';
import { makeFrame } from '../track/track';
import { packGhost, type GhostHead } from './file';
import { HZ, CHANNELS, packFrames } from './frames';
import { Ghost } from './ghost';
import { shelf } from './index';
import { net } from './net';
import { LapRecorder } from './recorder';
import { GhostView, seed } from './view';
import type { Rival, Who } from './who';

/** What the glass over the road shows of a ghost. */
export interface Company {
  /** Seconds the player is behind it; negative in front. Null while there is nothing to compare. */
  gap: number | null;
  /** Null for the player's own. */
  name: string | null;
  /** Where it is, or NaN while it is not there. */
  x: number;
  z: number;
}

/** The result at the line stays on the glass this long, and a ghost that is home fades this fast, s. */
const RESULT = 3, HOMEWARD = 0.8;
/** The lap is packed a little after the line, where the eye is busy, and the place in the table follows when the record has been read, ms. */
const LATER = 400, READ = 1800;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Records the laps that count, and lets the best one drive along. */
export class Ghosts implements GameModule {
  readonly name = 'ghost';
  readonly now: Company = { gap: null, name: null, x: NaN, z: NaN };
  /** The app shows it over the road. */
  say: (text: string, seconds?: number) => void = () => {};

  private next: { who: Who; rival: Rival | null } = { who: 'none', rival: null };
  /** Counts sessions: an answer that comes late belongs to none of them. */
  private session = 0;
  private stock = false;
  private readonly recorder = new LapRecorder();
  private readonly state = makeCarState();
  private done: Float32Array | null = null;
  /** The best lap with this car on this track, ms, and whether the one in the store is of no use. */
  private mine = Infinity;
  private spoilt = false;

  /** Null in a race, where nobody drives along. */
  private stage: Group | null = null;
  private readonly seed = seed();
  private view: GhostView | null = null;
  private ghost: Ghost | null = null;
  /** It is the player's own: a better lap takes its place. */
  private own = true;
  private anew = true;
  private s = 0;
  private way = 0;
  /** What the last lap was worth, until the new one is `RESULT` old. */
  private result: number | null = null;
  private readonly frame = makeFrame();

  /** Says whom the next session meets, if it is a free drive in a stock car. It holds for that one only. */
  meet(who: Who, rival: Rival | null = null): void {
    this.next = { who, rival };
  }

  onSessionStart(ctx: SessionContext): void {
    const { next } = this, { spec } = ctx.focus.car;
    this.next = { who: 'none', rival: null };
    this.session++;
    this.stock = CARS.some((c) => c.id === spec.id);
    this.recorder.clear();
    this.done = null;
    this.mine = Infinity;
    this.spoilt = false;
    if (!this.stock) return;
    if (!ctx.session.race && next.who !== 'none') {
      this.stage = new Group();
      this.stage.add(this.seed);
      ctx.scene.add(this.stage);
      this.own = this.anew = true;
      this.result = null;
    }
    void this.load(ctx, next.who, next.rival);
  }

  /** Looks up the player's best, and whoever was asked for. They join the lap that runs when they are there. */
  private async load(ctx: SessionContext, who: Who, rival: Rival | null): Promise<void> {
    const { session } = this, { track } = ctx, { spec } = ctx.focus.car, late = (): boolean => session !== this.session;
    const kept = await shelf.best(track.data.id, spec.id);
    if (late()) return;
    // A lap may be over already.
    const beaten = (): boolean => !kept || this.mine < kept.ms;
    if (!beaten()) this.mine = kept!.ms;
    if (!this.stage) return;
    if (who === 'best' || who === 'rival') {
      const ghost = await this.fetch(ctx, who, rival);
      if (late()) return;
      if (ghost) return this.follow(ctx, ghost, false);
    }
    if (beaten()) return;
    const ghost = await Ghost.open(kept!.file, TIMES_VERSION, track);
    if (late() || beaten()) return;
    if (ghost) return this.follow(ctx, ghost, true);
    // It does not open, or the track has changed under it: the next lap is the best again.
    this.mine = Infinity;
    this.spoilt = true;
  }

  /** A ghost of the table. Who is not there is missed aloud, unless nobody has driven here yet. */
  private async fetch({ track, focus }: SessionContext, who: Who, rival: Rival | null): Promise<Ghost | null> {
    const { online } = net, { id } = track.data, { session } = this;
    const board = who === 'best' ? await online.board(id, focus.car.spec.id) : null;
    const row = who === 'best' ? board?.top[0] : rival;
    if (board && !row) return null;
    const file = row && (await online.ghost(row.ghost)), ghost = file ? await Ghost.open(file, TIMES_VERSION, track) : null;
    if (session !== this.session) return null;
    if (ghost && CARS.some((c) => c.id === ghost.head.car)) {
      this.now.name = row!.nickname;
      return ghost;
    }
    this.say(T.ghost.lost, 4);
    return null;
  }

  /** From here on the player drives against this one. */
  private async follow(ctx: SessionContext, ghost: Ghost, own: boolean): Promise<void> {
    const { session } = this, { car, paint } = ghost.head, spec = dressed(carById(car), ctx.track.data);
    this.ghost = ghost;
    this.own = own;
    if (this.view?.spec.id === car) return this.view.setPaint(paint);
    const model = await loadCarModel(spec);
    if (session !== this.session || !this.stage || this.ghost !== ghost) return;
    this.view?.root.removeFromParent();
    this.view?.dispose();
    this.view = new GhostView(spec, model, paint);
    this.stage.add(this.view.root);
  }

  onStep({ focus }: SessionContext): void {
    if (!this.stock) return;
    const { laps, lapEvent } = focus;
    focus.car.writeState(this.state);
    this.done = this.recorder.step(this.state, laps.running ? laps.current : null, lapEvent?.time ?? null);
    if (!this.recorder.began) return;
    this.anew = true;
    this.result = lapEvent && this.ghost ? lapEvent.time - this.ghost.time : null;
  }

  /** A lap for the records: the same ones that go to `best.<track>.<car>`. */
  onLap(ctx: SessionContext, lap: LapEvent): void {
    const rows = this.done, ms = Math.round(lap.time * 1000);
    if (!this.stock || !rows || ms >= this.mine) return;
    const { spec } = ctx.focus.car, { track } = ctx;
    const head: GhostHead = { track: track.data.id, car: spec.id, paint: spec.paint, ms, hz: HZ, frames: rows.length / CHANNELS };
    this.mine = ms;
    const over = this.spoilt;
    this.spoilt = false;
    if (this.stage && this.own) {
      const ghost = Ghost.of(head, rows, track);
      if (ghost) void this.follow(ctx, ghost, true);
    }
    void this.store(head, rows, over);
  }

  /** Into the browser, and to the table if the player has a name there. What does not get through stays `unsent`. */
  private async store(head: GhostHead, rows: Float32Array, over: boolean): Promise<void> {
    const { session } = this, { track, car, ms } = head, since = performance.now();
    await pause(LATER);
    const file = await packGhost(head, TIMES_VERSION, packFrames(rows));
    if (file.length > GHOST_LIMIT || !(await shelf.keep(track, car, ms, file, over))) return;
    const { online } = net;
    if (!online.me?.nickname) return;
    const answer = await online.send(track, car, file);
    if (!answer) return;
    await shelf.sent(track, car, file);
    await pause(READ - (performance.now() - since));
    if (answer.better && session === this.session) this.say(T.ghost.placed(answer.place), 4);
  }

  onFrame(ctx: SessionContext): void {
    if (!this.stage) return;
    const { now, ghost, view } = this, { track } = ctx, { laps, state: me, car } = ctx.focus;
    now.x = now.z = NaN;
    if (!ghost || ctx.playback || !laps.running) {
      if (view) view.root.visible = false;
      now.gap = null;
      return;
    }
    const time = laps.current - ctx.session.lag;
    track.project(me[S.x], me[S.z], car.ground.s, this.frame);
    // The ghost may have joined in the middle of a lap. In its first moments the car on the screen is still before the line.
    this.way = !this.anew ? this.way + track.delta(this.s, this.frame.s) : time < 1 ? track.delta(0, this.frame.s) : this.frame.s;
    this.s = this.frame.s;
    this.anew = false;
    if (this.result !== null && time < RESULT) now.gap = this.result;
    // Who drives back over the line has no way behind him that could be compared.
    else now.gap = this.way >= 0 ? time - ghost.when(this.way) : null;
    if (!view) return;
    const { state } = this, left = 1 - (time - ghost.time) / HOMEWARD;
    if (left <= 0) {
      view.root.visible = false;
      return;
    }
    view.apply(ghost.sample(time, view.spec.wheel.radius, state));
    view.show(Math.min(1, left), me, car.spec, ctx.camera);
    now.x = state[S.x];
    now.z = state[S.z];
  }

  onSessionEnd(): void {
    this.session++;
    this.stage?.removeFromParent();
    this.view?.dispose();
    this.stage = this.view = this.ghost = this.done = null;
    this.stock = false;
    Object.assign(this.now, { gap: null, name: null, x: NaN, z: NaN });
  }
}

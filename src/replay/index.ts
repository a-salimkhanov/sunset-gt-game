import type { GameModule, SessionContext } from '../app/module';
import { shot } from '../camera/shot';
import { S } from '../core/carstate';
import type { Participant } from '../game/session';
import { T } from '../i18n';
import type { Action } from '../input/devices';
import { keys } from '../input/keys';
import { SIM_DT } from '../sim/types';
import { Cameraman, MODES } from './cameraman';
import { ImpactLog, type Impact } from './impacts';
import { now } from './now';
import { Overlay } from './overlay';
import { PACES, Playback } from './playback';
import { StateRecorder } from './recorder';

/** Longest recording, s. Six cars take 20 MB at this length. */
const KEEP = 600;
/** The player gets this long to take the wheel again when a replay ends on the road, s. */
const HANDOVER = 1.1;

/** Held keys: the game reports only presses, which already jump. The arrows and the player's steering keys. */
const rewind = (code: string): -1 | 1 | 0 => (keys.held('steerLeft').includes(code) ? -1 : keys.held('steerRight').includes(code) ? 1 : 0);

/** Everything that exists only while a replay is on the screen. */
class Show {
  readonly playback: Playback;
  readonly man: Cameraman;
  private readonly overlay: Overlay;
  private readonly player: Participant;
  private readonly view: string;
  /** The world lights a car by its place on the lap, so that place follows the recording too. */
  private readonly live: number[];
  private leaving = 0;
  over = false;

  constructor(private readonly ctx: SessionContext, private readonly recorder: StateRecorder, private readonly log: ImpactLog, private readonly laps: readonly number[], private readonly origin: number, start: number) {
    this.playback = new Playback(recorder.duration, start);
    this.man = new Cameraman(ctx);
    this.player = ctx.focus;
    this.view = ctx.view;
    this.live = ctx.session.participants.map((p) => p.car.ground.s);
    this.overlay = new Overlay(this.marks, recorder.duration, (t) => this.playback.seek(t));
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKey);
    window.addEventListener('blur', this.onBlur);
    ctx.playback = (dt) => this.frame(dt);
  }

  private get marks(): number[] {
    return this.laps.map((t) => t - this.origin).filter((t) => t > 0 && t < this.playback.duration);
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    const down = e.type === 'keydown';
    if (e.repeat || this.leaving) return;
    const dir = rewind(e.code);
    if (!dir) return;
    if (down) this.playback.hold(dir);
    else this.playback.release();
  };

  private readonly onBlur = (): void => this.playback.release();

  private frame(dt: number): void {
    const { ctx, playback, man, recorder } = this, { participants } = ctx.session;
    if (this.leaving > 0) {
      this.leaving -= dt;
      now.pace = 0;
      now.dt = 0;
      this.overlay.update({ time: playback.duration, duration: playback.duration, car: '', mode: '', note: T.replay.resume }, 0);
      if (this.leaving <= 0) this.end();
      return;
    }
    const was = playback.time, passed = playback.step(dt), jump = playback.jumped;
    if (jump || playback.scrubbing) this.cut();
    // Contacts are heard and seen only at a natural pace, forwards.
    now.cut = jump || playback.scrubbing;
    now.pace = playback.scrubbing || playback.resting ? 0 : playback.rate;
    now.dt = now.cut ? 0 : passed;
    if (now.dt > 0) this.log.between(this.origin + was, this.origin + playback.time, now.impacts);
    else now.impacts.length = 0;
    participants.forEach((p) => recorder.sample(p.index, playback.time, p.state));
    man.plan(this.marks.filter((t) => t <= playback.time).length, playback.scrubbing);
    for (const p of participants) {
      const { ground } = p.car;
      // After a jump the car can be anywhere on the lap, and the last place says nothing.
      ctx.track.sample(p.state[S.x], p.state[S.z], now.cut ? NaN : ground.s, ground);
    }
    shot.take = man.mode === 'chase' ? null : (camera, step) => man.shoot(camera, step);
    shot.view = man.mode === 'chase' ? 'chase' : null;
    ctx.view = man.view;
    const { spec } = ctx.focus.car;
    this.overlay.update({
      time: playback.time, duration: playback.duration, car: `${spec.maker} ${spec.name}`, mode: T.replay.modes[man.mode],
      note: playback.paused ? T.replay.paused : playback.pace > 0 ? T.replay.slow(PACES[playback.pace]) : '',
    }, dt);
  }

  private cut(): void {
    this.man.cut();
    shot.cut = true;
  }

  action(a: Action): void {
    const { playback, man, ctx } = this;
    if (this.leaving) return;
    // The pad sends no key events that would do it.
    this.overlay.wake();
    if (a === 'replay' || a === 'menu') this.leave();
    else if (a === 'confirm') playback.paused = !playback.paused;
    else if (a === 'left' || a === 'right') playback.tap(a === 'left' ? -1 : 1);
    else if (a === 'up') playback.faster();
    else if (a === 'down') playback.slower();
    else if (a === 'camera') {
      man.mode = MODES[(MODES.indexOf(man.mode) + 1) % MODES.length];
      this.cut();
    } else if (a === 'shiftUp' || a === 'shiftDown') {
      const all = ctx.session.participants;
      ctx.focus = all[(ctx.focus.index + (a === 'shiftUp' ? 1 : all.length - 1)) % all.length];
      this.cut();
    }
  }

  /** Back to the menu it was opened from, or to the live session; on the road the player gets a moment to find the controls. */
  private leave(): void {
    const { ctx } = this;
    this.restore();
    if (ctx.covered || ctx.session.race?.phase === 'finished' || Math.abs(this.player.car.speed) < 4) this.end();
    else this.leaving = HANDOVER;
  }

  private restore(): void {
    const { ctx } = this;
    shot.take = shot.view = null;
    shot.cut = true;
    now.cut = true;
    now.dt = 0;
    now.impacts.length = 0;
    ctx.focus = this.player;
    ctx.view = this.view;
    this.man.dispose();
    ctx.session.participants.forEach(({ car }, i) => ctx.track.sample(car.pos.x, car.pos.z, this.live[i], car.ground));
    ctx.session.blend(1);
  }

  private end(): void {
    this.ctx.playback = null;
    this.dispose();
  }

  dispose(): void {
    if (this.over) return;
    this.over = true;
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKey);
    window.removeEventListener('blur', this.onBlur);
    if (shot.take || shot.view) this.restore();
    this.overlay.dispose();
  }
}

/** Records every session and plays it back: P, or the same action from a results screen. */
export function createReplay(): GameModule {
  let recorder: StateRecorder | null = null;
  let log = new ImpactLog();
  let show: Show | null = null;
  /** Contacts since the last frame. */
  const fresh: Impact[] = [];
  /** Simulation time of the newest frame and of every line crossing of the player, s. */
  let newest = 0;
  let laps: number[] = [];
  /** The run being recorded, and whether a new recording has begun since the last frame. */
  let run = 0;
  let anew = false;

  const forget = (): void => {
    recorder?.clear();
    log = new ImpactLog();
    laps = [];
    fresh.length = 0;
    anew = true;
  };
  /** The session went back to the grid: its clock starts over, and so does the recording. */
  const follow = ({ session }: SessionContext): void => {
    if (session.runs !== run) forget();
    run = session.runs;
  };

  return {
    name: 'replay',
    onSessionStart({ session }) {
      recorder = new StateRecorder(session.participants.length, KEEP);
      run = session.runs;
      forget();
    },
    onStep(ctx, events) {
      follow(ctx);
      const { session, focus } = ctx, { tick } = session.world;
      if (recorder && tick % recorder.every === 0) {
        newest = tick * SIM_DT;
        recorder.record(tick, (i, out, offset) => session.participants[i].car.writeState(out, offset));
      }
      for (const e of events) {
        const hit = log.add(e, tick * SIM_DT);
        if (hit) fresh.push(hit);
      }
      if (focus.lapEvent) laps.push(tick * SIM_DT);
    },
    onFrame(ctx, dt) {
      if (ctx.playback) return;
      follow(ctx);
      now.cut = show !== null || anew;
      anew = false;
      show = null;
      now.dt = dt;
      // The game on hold: nothing moves and nothing sounds.
      now.pace = dt > 0 ? 1 : 0;
      now.impacts.length = 0;
      now.impacts.push(...fresh);
      fresh.length = 0;
    },
    onAction(ctx, action) {
      if (show && !show.over) {
        show.action(action);
        return true;
      }
      follow(ctx);
      if (action !== 'replay' || !recorder || recorder.duration < 1) return false;
      const origin = newest - recorder.duration;
      show = new Show(ctx, recorder, log, laps, origin, startOf(ctx, laps, origin, recorder.duration));
      return true;
    },
    onSessionEnd() {
      show?.dispose();
      show = null;
      recorder = null;
      forget();
    },
  };
}

/** A race is shown from the grid, practice from the start of the lap that is running or was just finished. */
export function startOf({ session }: Pick<SessionContext, 'session'>, laps: readonly number[], origin: number, duration: number): number {
  if (session.race) return 0;
  const recent = laps.map((t) => t - origin).filter((t) => t >= 0 && duration - t > 15);
  return recent.length ? Math.max(0, recent.at(-1)! - 1.5) : 0;
}

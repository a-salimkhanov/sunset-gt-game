import type { SessionContext } from '../app/module';
import { S } from '../core/carstate';
import type { Impact } from '../replay/impacts';
import { now as shown } from '../replay/now';
import { makeGroundSample } from '../sim/types';
import type { Bank, Clips } from './bank';
import { CarVoice, Stage } from './graph';
import { CarSound, HitGate, hear, type Ears, type Heard } from './mixer';
import type { Mixdown } from './output';
import type { Order } from './render';
import { voiceOf } from './voices';

/** Views in which the camera travels with the car. Anything else stands beside the road. */
const RIDING = new Set(['chase', 'hood', 'onboard']);
const INSIDE = new Set(['hood', 'onboard']);

/** Two cars that touch report it twice, but it is one bang: it belongs to the car in view, else to the first of the two. */
export const ownerOf = ({ car, other }: Pick<Impact, 'car' | 'other'>, focus: number): number =>
  other === undefined ? car : other === focus || car === focus ? focus : Math.min(car, other);

interface Player {
  sound: CarSound;
  clips: Clips | null;
  voice: CarVoice | null;
  gate: HitGate;
}

/** Whole seconds before the green light, 0 once it is on. */
const left = (race: SessionContext['session']['race']): number => (race?.phase === 'grid' ? Math.ceil(race.countdown) : 0);

/**
 * Everything one session plays. It knows neither the page nor the clock: `now` comes from
 * outside, so the same code runs live and on an OfflineAudioContext that measures it.
 */
export class Orchestra {
  private readonly cars: Player[];
  private readonly ground = makeGroundSample();
  private readonly ears: Ears = { x: 0, y: 0, z: 0, rx: 1, rz: 0, vx: 0, vy: 0, vz: 0 };
  private readonly heard: Heard = { gain: 1, pan: 0, doppler: 1, cutoff: 0 };
  private effects: Clips | null = null;
  private stage: Stage | null = null;
  /** Whole seconds left on the grid when a note last sounded. */
  private count = 0;
  private gone = false;
  /** Settles once every sound of this session is there. */
  readonly ready: Promise<unknown>;

  constructor({ participants, race, track }: SessionContext['session'], private readonly bank: Pick<Bank, 'get'>) {
    this.count = race?.phase === 'grid' ? Infinity : 0;
    const dirt = track.data.road === 'gravel';
    this.cars = participants.map(({ entry: { spec } }) => ({ sound: new CarSound(spec, voiceOf(spec.model), dirt), clips: null, voice: null, gate: new HitGate() }));
    this.ready = Promise.all([
      bank.get({ kind: 'effects' }).then((c) => (this.effects = c)),
      ...this.cars.map(async (car) => {
        const { model, engine } = car.sound.spec;
        const order: Order = { kind: 'engine', model, idle: engine.idleRpm, limiter: engine.limiterRpm };
        car.clips = await bank.get(order);
      }),
    ]);
  }

  /** One frame of the game. `mix` is null until the browser allows sound. */
  frame(ctx: SessionContext, dt: number, mix: Mixdown | null, now: number): void {
    const { focus, camera, view, track, playback } = ctx, { participants } = ctx.session, { ears, ground, heard } = this;
    participants.forEach((p, i) => this.cars[i].sound.update(p.state, dt, dt * Math.max(0, shown.pace)));
    if (!mix || !this.effects || this.gone) {
      // The countdown goes on in silence: sound switched on half a lap later must not start with it.
      this.count = left(ctx.session.race);
      return;
    }
    const stage = (this.stage ??= new Stage(mix, this.effects, this.bank.get({ kind: 'room', rate: mix.ctx.sampleRate })));
    // A paused game and a recording that is paused or wound are silent.
    if (shown.pace > 0) stage.alive(now);
    else return stage.hush(now);

    const riding = RIDING.has(view), inside = INSIDE.has(view), me = focus.state;
    const e = camera.matrixWorld.elements, flat = Math.hypot(e[0], e[2]) || 1;
    ears.x = camera.position.x;
    ears.y = camera.position.y;
    ears.z = camera.position.z;
    ears.rx = e[0] / flat;
    ears.rz = e[2] / flat;
    ears.vx = riding ? me[S.vx] : 0;
    ears.vy = riding ? me[S.vy] : 0;
    ears.vz = riding ? me[S.vz] : 0;
    // Searched afresh every time: a replay may have jumped, or changed cars, while nothing was heard.
    track.sample(me[S.x], me[S.z], NaN, ground);
    stage.tunnel(track.tunnelAt(ground.s), now);

    participants.forEach((p, i) => {
      const car = this.cars[i], full = p === focus;
      if (car.voice && car.voice.full !== full) {
        car.voice.dispose();
        car.voice = null;
      }
      if (!car.voice && car.clips) car.voice = new CarVoice(stage, car.sound, car.clips, full, now);
      let hit = null;
      for (const k of shown.impacts) if (ownerOf(k, focus.index) === i && k.speed > (hit?.speed ?? 0)) hit = k;
      const loud = car.gate.update(hit?.speed ?? 0, Math.abs(p.state[S.speed]), dt);
      if (hit && loud > 0) {
        hear(ears, hit.x, hit.y, hit.z, 0, 0, 0, heard);
        const level = loud * heard.gain * (full ? 1 : 0.7), pitch = 0.92 + ((hit.time * 37) % 1) * 0.16;
        stage.hit('thud', level * 0.8, now, pitch, heard.pan);
        // No steel along a dirt road.
        if (hit.with === 'barrier' && !car.sound.dirt) stage.hit('rail', level * 0.5, now, pitch, heard.pan);
      }
      car.voice?.update(p.state, riding && full ? null : ears, inside, car.gate.scrape, shown.pace, now);
    });
    if (!playback) this.lights(ctx.session.race, stage, now);
  }

  /** The grid counts down with three low notes and one high one. */
  private lights(race: SessionContext['session']['race'], stage: Stage, now: number): void {
    const count = left(race);
    if (count !== this.count) {
      if (count === 0) stage.hit('go', 0.32, now);
      else if (count <= 3) stage.hit('beep', 0.26, now);
    }
    this.count = count;
  }

  dispose(): void {
    this.gone = true;
    this.cars.forEach((c) => c.voice?.dispose());
    this.stage?.dispose();
  }
}

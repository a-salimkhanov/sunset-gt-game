import { S, W, wheelAt, type CarState } from '../core/carstate';
import { clamp, saturate } from '../core/math';
import type { CarSpec } from '../sim/spec';
import { Surface } from '../sim/types';
import { layerSpeeds } from './engine-synth';
import { DECK_SPEED, KERB_SPEED, LUG_SPEED } from './samples';
import type { Voice } from './voices';

/**
 * Turns what a car is doing into gains and pitches. Pure numbers out of CarState, so a replay
 * sounds like the race did and tests can check every curve without a browser.
 */
export class CarSound {
  readonly speeds: readonly number[];
  /** Gains of the engine loops at full and at closed throttle, one per recorded speed. */
  readonly open: Float32Array;
  readonly shut: Float32Array;
  rpm = 0;
  /** 0 closed throttle, 1 pulling with all it has. */
  load = 0;
  /** What the turbo is doing, 0..1. */
  boost = 0;
  whistle = 0;
  whistleRate = 1;
  whine = 0;
  whineRate = 1;
  /** Tyre squeal per axle, front and rear. */
  readonly squeal = [0, 0];
  readonly squealRate = [1, 1];
  scrub = 0;
  grass = 0;
  kerb = 0;
  kerbRate = 1;
  road = 0;
  wind = 0;
  windRate = 1;
  /** Gravel under rolling tyres, under sliding ones, and what it throws at the body. */
  gravel = 0;
  gravelRate = 1;
  plough = 0;
  ploughRate = 1;
  stones = 0;
  stonesRate = 1;
  /** Growl of a gravel tyre on tarmac. */
  lugs = 0;
  lugsRate = 1;
  /** Boards of a timber bridge. */
  deck = 0;
  deckRate = 1;
  /** Loudness of a gear change or blow-off that starts in this frame, else 0. */
  shift = 0;
  blowoff = 0;
  /** The same for the end of a jump and for a spring that is fully in. Only a dirt track lets cars jump high enough to be heard. */
  land = 0;
  bump = 0;
  /** How long no wheel has touched the ground, s, and how fast the car was coming down, m/s. */
  private air = 0;
  private sink = 0;
  private sinceBump = Infinity;
  private readonly deep = [0, 0, 0, 0];
  private gear = NaN;
  private x = NaN;
  private z = NaN;

  /** `dirt`: on a dirt track, whatever tyres the car came with. On asphalt tracks it sounds as it always did. */
  constructor(readonly spec: CarSpec, readonly voice: Voice, readonly dirt = spec.kit === 'gravel') {
    this.speeds = layerSpeeds(spec.engine.idleRpm, spec.engine.limiterRpm);
    this.open = new Float32Array(this.speeds.length);
    this.shut = new Float32Array(this.speeds.length);
  }

  /** After a reset or a jump in the replay: forget the past so nothing fires by mistake. */
  private cut(): void {
    this.gear = NaN;
    this.boost = 0;
    this.air = 0;
    this.deep.fill(1);
  }

  /** Jumps, landings and springs that hit their stops. */
  private leaps(state: CarState, dt: number, raced: number): void {
    const { front, rear } = this.spec.suspension;
    let grounded = 0, blow = 0;
    for (let i = 0; i < 4; i++) {
      if (wheelAt(state, i, W.surface) >= 0) grounded++;
      // How far past nine tenths of the way in, and how fast it got there.
      const in_ = wheelAt(state, i, W.travel) / (i < 2 ? front : rear).bumpTravel;
      if (in_ > 0.9 && this.deep[i] <= 0.9) blow = Math.max(blow, saturate(0.3 + (in_ - this.deep[i]) * 1.6));
      this.deep[i] = in_;
    }
    this.sinceBump += dt;
    this.land = this.bump = 0;
    if (!grounded) {
      this.air += raced;
      this.sink = -state[S.vy];
      return;
    }
    if (this.air > 0.14) this.land = saturate(0.18 + this.air * 0.5 + Math.max(0, this.sink) * 0.09);
    this.air = 0;
    if (blow > 0 && this.sinceBump > 0.25) {
      this.bump = blow * 0.8;
      this.sinceBump = 0;
    }
  }

  /** `raced`: seconds of the race in this frame, fewer than `dt` in slow motion and none on hold. */
  update(state: CarState, dt: number, raced = dt): void {
    const { spec, voice } = this, { engine } = spec;
    const v = Math.abs(state[S.speed]);
    if (Math.hypot(state[S.x] - this.x, state[S.z] - this.z) > 3 + v * dt * 4) this.cut();
    this.x = state[S.x];
    this.z = state[S.z];
    this.rpm = clamp(state[S.rpm], engine.idleRpm * 0.75, engine.limiterRpm * 1.08);
    const revs = saturate((this.rpm - engine.idleRpm) / (engine.limiterRpm - engine.idleRpm));
    this.load = saturate(state[S.engineTorque] / (0.7 * torqueAt(engine.torque, this.rpm)));

    this.open.fill(0);
    this.shut.fill(0);
    // Loud with revs, but a pulling engine is loud at any speed.
    const body = voice.gain * (0.5 + 0.5 * revs);
    const open = body * Math.pow(this.load, 0.7), shut = body * (1 - this.load) * (0.4 + 0.18 * revs);
    crossfade(this.speeds, this.rpm, (i, g) => {
      this.open[i] = g * open;
      this.shut[i] = g * shut;
    });

    const target = this.load * saturate(revs * 1.6);
    const boost = this.boost + (target - this.boost) * (1 - Math.exp(-dt / (target > this.boost ? 0.45 : 0.16)));
    this.blowoff = voice.turbo && this.load < 0.1 && this.boost > 0.4 && boost < 0.4 ? voice.turbo * 0.8 : 0;
    this.boost = boost;
    this.whistle = voice.turbo * boost * boost * 0.05;
    this.whistleRate = 1.7 + 2.9 * boost;

    const gear = state[S.gear];
    this.shift = gear !== this.gear && gear !== 0 && !Number.isNaN(this.gear) ? 0.5 : 0;
    if (gear !== 0 || Number.isNaN(this.gear)) this.gear = gear;
    // Mesh of straight teeth: proportional to road speed in every gear, 1 kHz at 40 m/s.
    this.whine = voice.whine * saturate(v / 30) * (0.03 + 0.05 * this.load);
    this.whineRate = clamp(v / 40, 0.15, 2.2);

    let grass = 0, kerb = 0, scrub = 0, ground = 0, loose = 0, plough = 0, wood = 0;
    for (let axle = 0; axle < 2; axle++) {
      let slide = 0;
      for (let i = axle * 2; i < axle * 2 + 2; i++) {
        const s = wheelAt(state, i, W.slide), on = wheelAt(state, i, W.surface);
        if (on < 0) continue;
        ground += 0.25;
        if (on === Surface.Grass) {
          grass += 0.25;
          scrub += s * 0.1;
        } else if (on === Surface.Gravel) {
          // Nothing sings on loose stones: a slide digs.
          loose += 0.25;
          plough += s * 0.25;
        } else if (on === Surface.Planks) {
          // Nor on boards with grit on them.
          wood += 0.25;
          scrub += s * 0.1;
        } else {
          slide = Math.max(slide, s);
          if (on === Surface.Kerb) kerb += 0.25;
        }
      }
      // A light slip only hisses; the song starts later and bends down as the tyre lets go.
      const song = saturate((slide - 0.12) / 0.7);
      this.squeal[axle] = song * Math.sqrt(song) * (axle ? 0.34 : 0.3);
      this.squealRate[axle] = (axle ? 0.93 : 1.05) * (1.08 - 0.2 * song) * (0.9 + 0.1 * saturate(v / 40));
      scrub += slide * 0.16;
    }
    this.scrub = Math.min(0.32, scrub) * saturate(0.25 + v / 15);
    this.grass = Math.sqrt(grass) * saturate(v / 22) * 0.75;
    this.kerb = Math.sqrt(kerb) * saturate(v / 14) * 0.7;
    this.kerbRate = clamp(v / KERB_SPEED, 0.3, 3);
    this.gravel = Math.sqrt(loose) * Math.pow(saturate(v / 34), 0.8) * (0.56 - 0.16 * plough);
    this.gravelRate = 0.78 + 0.5 * saturate(v / 45);
    this.plough = plough * (0.25 + 0.75 * saturate(v / 16)) * 0.62;
    this.ploughRate = 0.82 + 0.35 * saturate(v / 35);
    this.stones = loose * saturate((v - 4) / 26) * (0.24 + 0.26 * plough);
    this.stonesRate = 0.85 + 0.3 * saturate(v / 40);
    this.deck = Math.sqrt(wood) * Math.pow(saturate(v / 24), 0.7) * 0.6;
    this.deckRate = clamp(v / DECK_SPEED, 0.3, 2.4);
    if (this.spec.kit === 'gravel') {
      const hard = Math.max(0, ground - loose - grass - wood);
      this.lugs = Math.sqrt(hard) * saturate((v - 2) / 24) * 0.34;
      this.lugsRate = clamp(v / LUG_SPEED, 0.2, 2.6);
    }
    if (this.dirt) this.leaps(state, dt, raced);
    // Loose stones drown the hum of the road, and so do boards.
    ground -= (loose + wood) * 0.6;
    this.road = ground * Math.pow(saturate(v / 55), 1.3) * 0.32;
    // Behind another car the air goes quiet and dull: that is how a slipstream is felt.
    const calm = state[S.draft];
    this.wind = Math.pow(saturate(v / 65), 2) * 0.42 * (1 - 1.5 * calm);
    this.windRate = (0.75 + saturate(v / 65) * 0.55) * (1 - 0.5 * calm);
  }
}

/** Straight-line lookup in a torque curve. */
export function torqueAt(curve: readonly (readonly [number, number])[], rpm: number): number {
  let i = 1;
  while (i < curve.length - 1 && curve[i][0] < rpm) i++;
  const [r0, t0] = curve[i - 1], [r1, t1] = curve[i];
  return Math.max(20, t0 + (t1 - t0) * saturate((rpm - r0) / (r1 - r0)));
}

/** Two neighbours sound at any time. They run in phase, so the blend sits between straight and equal-power. */
export function crossfade(speeds: readonly number[], rpm: number, set: (layer: number, gain: number) => void): void {
  let i = 0;
  while (i < speeds.length - 2 && speeds[i + 1] < rpm) i++;
  const t = saturate(Math.log(rpm / speeds[i]) / Math.log(speeds[i + 1] / speeds[i]));
  set(i, Math.pow(1 - t, 0.62));
  set(i + 1, Math.pow(t, 0.62));
}

/** Where the ears are. Velocity is that of the car when the camera rides along, 0 beside the road. */
export interface Ears {
  x: number;
  y: number;
  z: number;
  /** Unit vector to the right of the picture. */
  rx: number;
  rz: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface Heard {
  gain: number;
  /** -1 left, 1 right. */
  pan: number;
  /** Pitch factor of a source that comes or goes. */
  doppler: number;
  /** Air and distance dull the sound: cut-off, Hz. */
  cutoff: number;
}

const SOUND_SPEED = 343;
/** Distance at which a car is half as loud as from the chase camera, m. */
const NEAR = 13;

/** How a source at a place, with a velocity, reaches the ears. */
export function hear(ears: Ears, x: number, y: number, z: number, vx: number, vy: number, vz: number, out: Heard): Heard {
  const dx = x - ears.x, dy = y - ears.y, dz = z - ears.z;
  const d = Math.max(0.5, Math.hypot(dx, dy, dz));
  // Fades to silence at 420 m so distant cars cost nothing.
  const far = saturate(1 - d / 420);
  out.gain = (NEAR / (NEAR + Math.max(0, d - 4))) * far;
  // A source next to the ears does not jump from side to side.
  out.pan = clamp((dx * ears.rx + dz * ears.rz) / (d + 5), -1, 1) * 0.85;
  const closing = -((vx - ears.vx) * dx + (vy - ears.vy) * dy + (vz - ears.vz) * dz) / d;
  out.doppler = clamp(SOUND_SPEED / (SOUND_SPEED - clamp(closing, -120, 120)), 0.72, 1.45);
  out.cutoff = 15000 / (1 + d / 45);
  return out;
}

/** Turns impacts into single hits: a scrape along the rail reports one every step. */
export class HitGate {
  private since = Infinity;
  /** Loudness of the scraping sound, 0..1. */
  scrape = 0;

  /** Returns the loudness of a hit that starts now, or 0. `speed` is the hardest contact of the frame, 0 for none. */
  update(speed: number, along: number, dt: number): number {
    this.since += dt;
    this.scrape *= Math.exp(-dt / 0.09);
    if (speed <= 0) return 0;
    this.scrape = Math.max(this.scrape, saturate(along / 25) * saturate(0.25 + speed / 6) * 0.5);
    if (this.since < 0.22 || speed < 0.9) return 0;
    this.since = 0;
    return saturate(0.12 + speed / 11);
  }
}

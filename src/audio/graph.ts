import { S, type CarState } from '../core/carstate';
import type { Clips } from './bank';
import { hear, type CarSound, type Ears, type Heard } from './mixer';
import type { Mixdown } from './output';
import type { HitName, LoopName } from './samples';

/** Smoothing of every gain and pitch, s: longer than a frame, shorter than the ear notices. */
const GLIDE = 0.03;

const glide = (p: AudioParam, v: number, now: number, tau = GLIDE): void => {
  p.setTargetAtTime(v, now, tau);
};

/** An endless sample with its own gain and pitch. */
class Loop {
  readonly gain: GainNode;
  readonly source: AudioBufferSourceNode;
  private level = 0;

  /** With `exact` the pitch follows even in silence: engine loops must stay in step with each other. */
  constructor(ctx: BaseAudioContext, clip: AudioBuffer, out: AudioNode, at: number, rate = 1, private readonly exact = false) {
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.source = ctx.createBufferSource();
    this.source.buffer = clip;
    this.source.loop = true;
    this.source.playbackRate.value = rate;
    this.source.connect(this.gain).connect(out);
    this.source.start(at);
  }

  set(level: number, rate: number, now: number): void {
    // Silent loops get no automation.
    const heard = level > 0 || this.level > 0;
    if (heard) glide(this.gain.gain, level, now);
    if (heard || this.exact) glide(this.source.playbackRate, rate, now);
    this.level = level;
  }

  stop(): void {
    this.source.stop();
    this.source.disconnect();
    this.gain.disconnect();
  }
}

/** Room for everything a session plays: dry bus and the echo of the tunnel. */
export class Stage {
  readonly out: GainNode;
  private readonly send: GainNode;
  private readonly echo: ConvolverNode;
  private wet = 0;
  private hushed = false;

  constructor(readonly mix: Mixdown, readonly effects: Clips, room: Promise<Clips>) {
    const { ctx } = mix;
    this.out = ctx.createGain();
    this.out.connect(mix.effects);
    this.send = ctx.createGain();
    this.send.gain.value = 0;
    this.echo = ctx.createConvolver();
    this.echo.normalize = false;
    void room.then((c) => (this.echo.buffer = c.get('tunnel')!.buffer));
    this.echo.connect(mix.effects);
  }

  /** 0 in the open, 1 inside the tunnel. The convolver only runs while it is fed. */
  tunnel(amount: number, now: number): void {
    if (amount > 0 && this.wet === 0) this.out.connect(this.send).connect(this.echo);
    glide(this.send.gain, amount * 0.55, now, 0.08);
    if (amount === 0 && this.wet > 0) {
      this.out.disconnect(this.send);
      this.send.disconnect();
    }
    this.wet = amount;
  }

  /**
   * Keeps the sound on until shortly after the last call: when the frame loop stops for any
   * reason, the last note must not hang in the air.
   */
  alive(now: number): void {
    const g = this.out.gain;
    this.hushed = false;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(1, now, 0.03);
    g.setTargetAtTime(0, now + 0.3, 0.08);
  }

  /** Fades out at once and stays silent until the next `alive`. */
  hush(now: number): void {
    if (this.hushed) return;
    this.hushed = true;
    const g = this.out.gain;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(0, now, 0.03);
  }

  hit(name: HitName, level: number, now: number, rate = 1, pan = 0): void {
    const { ctx } = this.mix, g = ctx.createGain(), s = ctx.createBufferSource(), p = ctx.createStereoPanner();
    g.gain.value = level;
    p.pan.value = pan;
    s.buffer = this.effects.get(name)!.buffer;
    s.playbackRate.value = rate;
    s.connect(g).connect(p).connect(this.out);
    s.start(now);
    s.onended = () => p.disconnect();
  }

  loop(name: LoopName, out: AudioNode, at: number): Loop {
    return new Loop(this.mix.ctx, this.effects.get(name)!.buffer, out, at);
  }

  dispose(): void {
    this.out.disconnect();
    this.send.disconnect();
    this.echo.disconnect();
  }
}

const EFFECTS = ['whistle', 'whine', 'squealF', 'squealR', 'scrub', 'grass', 'kerb', 'road', 'wind', 'scrape'] as const;
/** Only on a dirt track: on the others there is nothing more to play than before. */
const GRAVEL = ['gravel', 'plough', 'stones', 'lugs', 'deck'] as const;
const SOURCE: Record<(typeof EFFECTS)[number] | (typeof GRAVEL)[number], LoopName> = { gravel: 'gravel', plough: 'plough', stones: 'stones', lugs: 'lugs', deck: 'deck', whistle: 'whistle', whine: 'whistle', squealF: 'squeal', squealR: 'squeal', scrub: 'scrub', grass: 'grass', kerb: 'kerb', road: 'road', wind: 'wind', scrape: 'scrape' };

/**
 * One car on stage. The car of the player has every sound; rivals have half the engine
 * recordings and one squeal, which nobody can tell from outside.
 */
export class CarVoice {
  private readonly layers: { loop: Loop; rpm: number; index: number; open: boolean }[] = [];
  private readonly extra = new Map<string, Loop>();
  private readonly out: GainNode;
  private readonly dull: BiquadFilterNode;
  private readonly pan: StereoPannerNode;
  private readonly heard: Heard = { gain: 1, pan: 0, doppler: 1, cutoff: 15000 };

  constructor(private readonly stage: Stage, readonly sound: CarSound, clips: Clips, readonly full: boolean, at: number) {
    const { ctx } = stage.mix;
    this.out = ctx.createGain();
    this.dull = ctx.createBiquadFilter();
    this.dull.type = 'lowpass';
    this.dull.Q.value = 0.3;
    this.pan = ctx.createStereoPanner();
    this.out.connect(this.dull).connect(this.pan).connect(stage.out);
    for (const [key, { buffer, rpm }] of clips) {
      const open = key.startsWith('open');
      if (!open && !full) continue;
      this.layers.push({ loop: new Loop(ctx, buffer, this.out, at, sound.rpm / rpm, true), rpm, index: Number(key.slice(4)), open });
    }
    const { dirt } = sound, names: readonly (keyof typeof SOURCE)[] = full ? (dirt ? [...EFFECTS, ...GRAVEL] : EFFECTS) : dirt ? ['squealR', 'gravel'] : ['squealR'];
    for (const name of names) this.extra.set(name, stage.loop(SOURCE[name], this.out, at + 0.1 * (this.extra.size % EFFECTS.length)));
  }

  /** `ears` null: the camera rides with this car. `scrape` is 0..1, `pace` below 1 is slow motion. */
  update(state: CarState, ears: Ears | null, inside: boolean, scrape: number, pace: number, now: number): void {
    const { sound: m, heard: h, stage } = this;
    if (ears) hear(ears, state[S.x], state[S.y], state[S.z], state[S.vx], state[S.vy], state[S.vz], h);
    else Object.assign(h, { gain: 1, pan: 0, doppler: 1, cutoff: inside ? 6500 : 15000 });
    glide(this.out.gain, h.gain, now, 0.04);
    glide(this.pan.pan, h.pan, now, 0.04);
    glide(this.dull.frequency, h.cutoff, now, 0.05);
    // Slow motion sinks in pitch, though less than a slowed tape would: it has to stay an engine.
    const pitch = h.doppler * Math.pow(Math.max(0.2, pace), 0.6);
    // Rivals have no closed-throttle recordings: they only get quieter.
    for (const l of this.layers) l.loop.set(l.open ? m.open[l.index] + (this.full ? 0 : m.shut[l.index] * 0.8) : m.shut[l.index], (m.rpm / l.rpm) * pitch, now);
    const set = (name: string, level: number, rate = 1): void => this.extra.get(name)?.set(level, rate * pitch, now);
    if (!this.full) {
      set('squealR', Math.max(m.squeal[0], m.squeal[1]) * 0.8, m.squealRate[1]);
      // One loop for all the gravel under a rival.
      set('gravel', Math.min(0.75, m.gravel + m.plough * 0.8), m.gravelRate - 0.15 * m.plough);
      return;
    }
    // Wind and road belong to the ears of the driver, not to the car seen from the roadside.
    const ride = ears ? 0.25 : inside ? 1.15 : 1;
    set('whistle', m.whistle * (inside ? 1.5 : 1), m.whistleRate);
    set('whine', m.whine * (inside ? 1.4 : 1), m.whineRate);
    set('squealF', m.squeal[0], m.squealRate[0]);
    set('squealR', m.squeal[1], m.squealRate[1]);
    set('scrub', m.scrub);
    set('grass', m.grass);
    set('kerb', m.kerb, m.kerbRate);
    set('road', m.road * ride);
    set('wind', m.wind * ride, m.windRate);
    set('scrape', scrape);
    // Seen from the bonnet, stones knock on the floor under the driver.
    set('gravel', m.gravel * (ears ? 1 : 0.9), m.gravelRate);
    set('plough', m.plough, m.ploughRate);
    set('stones', m.stones * (ears ? 0.6 : inside ? 1.5 : 1), m.stonesRate);
    set('lugs', m.lugs * ride, m.lugsRate);
    set('deck', m.deck * (inside ? 1.2 : 1), m.deckRate);
    if (m.land) stage.hit('land', m.land * h.gain * 0.9, now, 1.06 - 0.12 * m.land, h.pan);
    if (m.bump) stage.hit('bump', m.bump * h.gain * (inside ? 0.8 : 0.6), now, 1, h.pan);
    if (m.shift) stage.hit('shift', m.shift * h.gain * (inside ? 0.8 : 0.5), now, 1, h.pan);
    if (m.blowoff) stage.hit('blowoff', m.blowoff * h.gain * 0.7, now, 1, h.pan);
  }

  dispose(): void {
    this.layers.forEach((l) => l.loop.stop());
    this.extra.forEach((l) => l.stop());
    this.pan.disconnect();
  }
}

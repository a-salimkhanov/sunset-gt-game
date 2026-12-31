import { load, save } from '../core/storage';
import { T } from '../i18n';
import { keys } from '../input/keys';

/** Loudness of the finished mix before the limiter. */
const MASTER = 0.8;

/**
 * The way out to the speakers: effects and music meet here, pass one limiter and one mute.
 * Also builds the same chain on an OfflineAudioContext, so measurements hear what players hear.
 */
export class Mixdown {
  readonly effects: GainNode;
  readonly music: GainNode;
  readonly master: GainNode;

  constructor(readonly ctx: BaseAudioContext) {
    this.effects = ctx.createGain();
    this.music = ctx.createGain();
    this.master = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -9;
    limiter.knee.value = 6;
    limiter.ratio.value = 14;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.18;
    // The compressor adds make-up gain of its own; this takes it back.
    const trim = ctx.createGain();
    trim.gain.value = 0.72;
    this.master.gain.value = MASTER;
    this.effects.connect(this.master);
    this.music.connect(this.master);
    this.master.connect(limiter).connect(trim).connect(ctx.destination);
  }
}

/** The one AudioContext of the page. It starts with the first key or click, sleeps while muted or hidden. */
class Output {
  mix: Mixdown | null = null;
  private readonly listeners = new Set<(m: Mixdown) => void>();
  muted = load('muted', false);
  /** The music alone can be switched off: some prefer to hear only the engines. */
  musicOff = load('music-off', false);
  onMusicSwitch: () => void = () => {};

  constructor() {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', () => this.settle());
    window.addEventListener('keydown', (e) => {
      if (e.code !== keys.map.sound || keys.capture || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.shiftKey) this.toggleMusic();
      else this.toggle();
    });
  }

  /** Runs `fn` with the mix as soon as there is one. */
  use(fn: (m: Mixdown) => void): void {
    if (this.mix) fn(this.mix);
    else this.listeners.add(fn);
  }

  get context(): AudioContext | null {
    return (this.mix?.ctx as AudioContext | undefined) ?? null;
  }

  /** From a user gesture: browsers allow sound only then. */
  unlock(): void {
    if (!this.mix && !this.muted) {
      this.mix = new Mixdown(new AudioContext({ latencyHint: 'interactive' }));
      for (const fn of this.listeners) fn(this.mix);
      this.listeners.clear();
    }
    this.settle();
  }

  toggle(): void {
    this.muted = !this.muted;
    save('muted', this.muted);
    this.unlock();
    this.onMusicSwitch();
    this.toast(this.muted ? T.sound.off : T.sound.on);
  }

  toggleMusic(): void {
    this.musicOff = !this.musicOff;
    save('music-off', this.musicOff);
    this.onMusicSwitch();
    this.toast(this.musicOff ? T.sound.musicOff : T.sound.musicOn);
  }

  private settle(): void {
    const { mix, context } = this;
    if (!mix || !context) return;
    const quiet = this.muted || document.hidden, now = context.currentTime;
    // A short fade, then the whole graph sleeps and costs nothing.
    mix.master.gain.cancelScheduledValues(now);
    mix.master.gain.setTargetAtTime(quiet ? 0 : MASTER, now, 0.025);
    if (!quiet) void context.resume();
    else
      setTimeout(() => {
        if (this.muted || document.hidden) void context.suspend();
      }, 180);
  }

  private note: HTMLElement | null = null;
  private noteTimer = 0;

  private toast(text: string): void {
    const n = (this.note ??= Object.assign(document.createElement('div'), { className: 'sound-note' }));
    n.textContent = text;
    n.setAttribute('role', 'status');
    document.body.append(n);
    clearTimeout(this.noteTimer);
    this.noteTimer = window.setTimeout(() => n.remove(), 1500);
  }
}

export const output = new Output();

import { MUSIC_RATE } from './band';
import type { Played, Request } from './music-worker';
import { output } from './output';
import type { Tune } from './score';

export type { Tune } from './score';

/** Loudness under everything else: in a race the engines come first. */
const LEVEL: Record<Tune, number> = { menu: 0.62, race: 0.3, results: 0.62 };
/** Seconds: a tune leaves, the next one enters. */
const LEAVE = 0.9;
const ENTER: Record<Tune, number> = { menu: 0.6, race: 0.4, results: 0.02 };

/** Asks for one section; the answer may come much later. */
export type Studio = (tune: Tune, index: number, start: number) => Promise<Omit<Played, 'id'>>;

/**
 * Plays one tune: sections follow each other on the clock of the context, each written while
 * the one before it sounds. At most three are in memory, however long the menu stays open.
 */
export class Player {
  /** Fades in. */
  private readonly gain: GainNode;
  /** Fades out: a second knob, so that leaving in the middle of an entrance does not jump. */
  private readonly door: GainNode;
  private readonly playing = new Set<AudioBufferSourceNode>();
  private stopped = false;
  /** When the tune began, seconds of the context. */
  private began = 0;

  constructor(private readonly ctx: BaseAudioContext, out: AudioNode, readonly tune: Tune, private readonly studio: Studio) {
    this.gain = ctx.createGain();
    this.door = ctx.createGain();
    this.gain.connect(this.door).connect(out);
    this.next(0, 0);
  }

  private next(index: number, start: number): void {
    void this.studio(this.tune, index, start).then(({ channels, seconds, last }) => {
      if (this.stopped) return;
      const { ctx, gain, playing } = this;
      const buffer = new AudioBuffer({ length: channels[0].length, numberOfChannels: 2, sampleRate: MUSIC_RATE });
      channels.forEach((c, i) => buffer.copyToChannel(c as Float32Array<ArrayBuffer>, i));
      if (index === 0) {
        this.began = ctx.currentTime + 0.06;
        gain.gain.setValueAtTime(0, this.began);
        gain.gain.linearRampToValueAtTime(LEVEL[this.tune], this.began + ENTER[this.tune]);
      }
      // A computer that slept or choked is late: the tune moves on from now instead of rushing.
      if (this.began + start < ctx.currentTime) this.began = ctx.currentTime + 0.06 - start;
      const source = new AudioBufferSourceNode(ctx, { buffer });
      source.connect(gain);
      source.start(this.began + start);
      playing.add(source);
      source.onended = () => {
        source.disconnect();
        playing.delete(source);
      };
      if (last) return;
      const more = (): void => this.next(index + 1, start + seconds);
      // The second section is ordered at once, the others as soon as an old one has faded.
      if (playing.size < 2) more();
      else [...playing][0].addEventListener('ended', () => this.stopped || more(), { once: true });
    });
  }

  leave(): void {
    if (this.stopped) return;
    this.stopped = true;
    const { ctx, door, playing } = this, now = ctx.currentTime;
    door.gain.setTargetAtTime(0, now, LEAVE / 4);
    for (const s of playing) s.stop(now + LEAVE);
    setTimeout(() => door.disconnect(), LEAVE * 1000 + 100);
  }
}

let worker: Worker | null = null, orders = 0;
const waiting = new Map<number, (p: Played) => void>();
const studio: Studio = (tune, index, start) => {
  if (!worker) {
    worker = new Worker(new URL('./music-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<Played>) => {
      waiting.get(data.id)?.(data);
      waiting.delete(data.id);
    };
  }
  const order: Request = { id: ++orders, tune, index, start };
  worker.postMessage(order);
  return new Promise((resolve) => waiting.set(order.id, resolve));
};

let wanted: Tune | null = null, player: Player | null = null;

/** Starts, changes or ends the music when the wish or the switches have changed. */
function settle(): void {
  const { mix } = output;
  if (!mix) {
    if (wanted) output.use(settle);
    return;
  }
  // Muted, the clock of the context stands still: a tune started then would never end and never be freed.
  const tune = output.musicOff || output.muted ? null : wanted;
  if (player?.tune === tune) return;
  player?.leave();
  player = tune ? new Player(mix.ctx, mix.music, tune, studio) : null;
}
output.onMusicSwitch = settle;

/** Background music. Screens call it as often as they like: the same tune just plays on. */
export const music = {
  play(tune: Tune): void {
    wanted = tune;
    settle();
  },
  stop(): void {
    wanted = null;
    settle();
  },
};

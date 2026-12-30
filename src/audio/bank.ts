import { orderKey, type Delivery, type Order, type Rendered } from './render';

export interface Clip {
  buffer: AudioBuffer;
  rpm: number;
}

export type Clips = ReadonlyMap<string, Clip>;

/** AudioBuffers need no AudioContext, so everything can be made before the first click. */
export function toClips(items: readonly Rendered[]): Clips {
  return new Map(
    items.map(({ key, rate, channels, rpm }) => {
      const buffer = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate: rate });
      channels.forEach((c, i) => buffer.copyToChannel(c as Float32Array<ArrayBuffer>, i));
      return [key, { buffer, rpm: rpm ?? 0 }];
    }),
  );
}

/** Orders sounds from the worker and keeps them: eight cars take about 9 MB. */
export class Bank {
  private readonly ready = new Map<string, Promise<Clips>>();
  private readonly waiting = new Map<string, (c: Clips) => void>();
  private worker: Worker | null = null;

  get(order: Order): Promise<Clips> {
    const key = orderKey(order);
    let p = this.ready.get(key);
    if (!p) {
      if (!this.worker) {
        this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
        this.worker.onmessage = ({ data }: MessageEvent<Delivery>) => {
          this.waiting.get(data.order)?.(toClips(data.items));
          this.waiting.delete(data.order);
        };
      }
      p = new Promise((resolve) => this.waiting.set(key, resolve));
      this.ready.set(key, p);
      this.worker.postMessage(order);
    }
    return p;
  }
}

import { makeRng } from '../../../core/math';
import { N } from './brush';
import { SHEETS, Sheet, paintShops, type Canvas2 } from './shopfronts';

/** Sheets of a kind of shop that lie behind the glass, all but the facade. */
export const ROOM_SHEETS = SHEETS - 1;
/** Kinds of shops, four windows each. */
export const KINDS = 4;
/** A little light reaches everything in a room. */
const DIM = 0.05;

/** The same shop on the facade and behind the glass: both are painted from the same numbers. */
export const shopRng = (kind: number): (() => number) => makeRng(706 + kind);

/**
 * What is behind the glass of all shops, `ROOM_SHEETS` layers per kind, rows bottom up: colour
 * times light times cover, so that it blends right at any size, and the cover in alpha. No letters
 * in here, so it needs no font and can be painted by a worker.
 */
export function paintRooms(context: () => CanvasRenderingContext2D): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(N * N * 4 * KINDS * ROOM_SHEETS), sheets: Canvas2[] = Array.from({ length: SHEETS }, () => ({ c: context(), e: context() }));
  const linear = Float32Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
  const STEPS = 4095, back = Uint8Array.from({ length: STEPS + 1 }, (_, i) => Math.round(255 * (i / STEPS <= 0.0031308 ? (i / STEPS) * 12.92 : 1.055 * (i / STEPS) ** (1 / 2.4) - 0.055)));
  for (let kind = 0; kind < KINDS; kind++) {
    for (const s of sheets) for (const ctx of [s.c, s.e]) ctx.clearRect(0, 0, N, N);
    paintShops(kind, sheets, shopRng(kind));
    for (let sheet = Sheet.Near; sheet < SHEETS; sheet++) {
      const [colour, light] = [sheets[sheet].c, sheets[sheet].e].map((ctx) => ctx.getImageData(0, 0, N, N).data), layer = kind * ROOM_SHEETS + sheet - 1;
      for (let y = 0; y < N; y++) {
        let from = (N - 1 - y) * N * 4, to = (layer * N + y) * N * 4;
        for (let x = 0; x < N; x++, from += 4, to += 4) {
          const a = colour[from + 3];
          if (!a) continue;
          const k = ((DIM + ((1 - DIM) * light[from]) / 255) * a * STEPS) / 255;
          out[to] = back[(linear[colour[from]] * k) | 0];
          out[to + 1] = back[(linear[colour[from + 1]] * k) | 0];
          out[to + 2] = back[(linear[colour[from + 2]] * k) | 0];
          out[to + 3] = a;
        }
      }
    }
  }
  return out;
}

/** Has them painted beside the main thread, which puts up the houses meanwhile. */
export function orderRooms(done: (texels: Uint8Array<ArrayBuffer>) => void): void {
  const worker = new Worker(new URL('./rooms-worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<Uint8Array<ArrayBuffer>>) => {
    done(data);
    worker.terminate();
  };
  // A browser that cannot draw in a worker paints here, and the city waits for it.
  worker.onerror = () => {
    worker.terminate();
    done(paintRooms(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = N;
      return canvas.getContext('2d', { willReadFrequently: true })!;
    }));
  };
}

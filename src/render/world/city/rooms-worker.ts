import { N } from './brush';
import { paintRooms } from './rooms';

/** Paints once and hands the picture over, see `orderRooms`. */
const scope = globalThis as unknown as { postMessage(m: Uint8Array, t: Transferable[]): void };
const texels = paintRooms(() => new OffscreenCanvas(N, N).getContext('2d', { willReadFrequently: true }) as unknown as CanvasRenderingContext2D);
scope.postMessage(texels, [texels.buffer]);

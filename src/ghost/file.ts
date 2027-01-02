/**
 * A lap as a file: who drove what where, the time, and the way of the car. gzip over this, little-endian:
 *
 *   4  "SGTG"
 *   u8  version of the format
 *   u8  TIMES_VERSION it was driven under
 *   u16 length of the head, then the head: UTF-8 JSON of `GhostHead`
 *   the frames, as src/ghost packs them
 *
 * The server opens the head only. It keeps the file as it came and never trusts it: whoever plays one back checks every number.
 */
export const GHOST_FORMAT = 1;

export interface GhostHead {
  track: string;
  /** Id in CARS. */
  car: string;
  /** #rrggbb */
  paint: string;
  ms: number;
  /** Frames a second, and how many there are. */
  hz: number;
  frames: number;
}

/** The most a file may unpack to, bytes: a small file must not blow up. */
export const GHOST_UNPACKED = 512 * 1024;

export interface GhostOpened {
  head: GhostHead;
  /** TIMES_VERSION it was driven under. */
  times: number;
  /** The packed frames. */
  body: Uint8Array;
}

const MAGIC = [0x53, 0x47, 0x54, 0x47];
const START = 8;

async function through(data: Uint8Array, stream: CompressionStream | DecompressionStream, most: number): Promise<Uint8Array | null> {
  const reader = new Blob([data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(stream).getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > most) {
        await reader.cancel();
        return null;
      }
      parts.push(value);
    }
  } catch {
    return null;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

export async function packGhost(head: GhostHead, times: number, body: Uint8Array): Promise<Uint8Array> {
  const text = new TextEncoder().encode(JSON.stringify(head));
  const raw = new Uint8Array(START + text.length + body.length);
  raw.set(MAGIC);
  raw[4] = GHOST_FORMAT;
  raw[5] = times;
  new DataView(raw.buffer).setUint16(6, text.length, true);
  raw.set(text, START);
  raw.set(body, START + text.length);
  return (await through(raw, new CompressionStream('gzip'), Infinity))!;
}

/** Null for anything that is not a whole ghost of this format. */
export async function openGhost(file: Uint8Array): Promise<GhostOpened | null> {
  const raw = await through(file, new DecompressionStream('gzip'), GHOST_UNPACKED);
  if (!raw || raw.length < START || MAGIC.some((b, i) => raw[i] !== b) || raw[4] !== GHOST_FORMAT) return null;
  const end = START + new DataView(raw.buffer).getUint16(6, true);
  if (end > raw.length) return null;
  let head: Partial<GhostHead> | null;
  try {
    head = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw.subarray(START, end)));
  } catch {
    return null;
  }
  if (typeof head !== 'object' || !head) return null;
  const { track, car, paint, ms, hz, frames } = head;
  const count = (v: unknown, most: number): v is number => Number.isInteger(v) && (v as number) > 0 && (v as number) <= most;
  if (typeof track !== 'string' || typeof car !== 'string' || typeof paint !== 'string' || !/^#[0-9a-f]{6}$/i.test(paint)) return null;
  if (!count(ms, 1_800_000) || !count(hz, 60) || !count(frames, 60 * 1800)) return null;
  return { head: { track, car, paint, ms, hz, frames }, times: raw[5], body: raw.slice(end) };
}

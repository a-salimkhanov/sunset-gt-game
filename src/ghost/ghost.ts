import { S, W, type CarState } from '../core/carstate';
import { Surface } from '../sim/types';
import { makeFrame, type Track } from '../track/track';
import { openGhost, type GhostHead } from './file';
import { BRAKING, C, CHANNELS, GROUNDED, unpackFrames } from './frames';
import { straighten } from './recorder';

/** Metres between two frames at 30 Hz that no car covers: it was put back on the road. */
const JUMP = 4;
/** How far from the line a lap may begin and end, and how far from the road it may lead, m. */
const AT_LINE = 3, ASTRAY = 120;
/** A lap with more jumps than this is no lap. Each of them takes a look at the whole track, and a wicked file is full of them. */
const JUMPS = 30;
/** Every so many frames the track is asked where the car is. That is the dear part of a ghost, and it has to be ready the moment its lap is over. */
const MARK = 4;
/** Nothing here laps faster than this on average, m/s. */
const FASTEST = 110;

/** A lap to drive against. Where the car is depends on the lap time and on nothing else, so it cannot fall behind or get lost. */
export class Ghost {
  /** Its lap time, s. */
  readonly time: number;
  private readonly count: number;
  /** True where a frame does not continue the one before it. */
  private readonly cut: Uint8Array;
  /** Frames that were looked up on the track, and the furthest the car had got along the lap by then, m. */
  private readonly marks: number[] = [];
  private readonly reached: number[] = [];
  /** How far the wheels had rolled by each frame, m. */
  private readonly rolled: Float64Array;

  private constructor(readonly head: GhostHead, private readonly rows: Float32Array, private readonly length: number) {
    this.time = head.ms / 1000;
    this.count = rows.length / CHANNELS;
    this.cut = new Uint8Array(this.count + 1);
    this.rolled = new Float64Array(this.count);
  }

  /** Null for a lap that cannot have been driven here. */
  static of(head: GhostHead, rows: Float32Array, track: Track): Ghost | null {
    if (head.track !== track.data.id || rows.length !== head.frames * CHANNELS || head.frames < 2) return null;
    straighten(rows);
    const ghost = new Ghost(head, rows, track.length);
    return track.length / ghost.time < FASTEST && ghost.follow(track) ? ghost : null;
  }

  /** From a file of this browser or of the server. */
  static async open(file: Uint8Array, times: number, track: Track): Promise<Ghost | null> {
    const opened = await openGhost(file);
    if (!opened || opened.times !== times) return null;
    const rows = unpackFrames(opened.body, opened.head.frames);
    return rows && Ghost.of(opened.head, rows, track);
  }

  /** Goes round the lap once to see where the car was when. False if it was not a lap of this track. */
  private follow(track: Track): boolean {
    const { rows, cut, marks, reached, rolled, count } = this, f = makeFrame();
    const jump = (JUMP * this.time * 30) / (count - 1);
    let s = 0, guess = NaN, way = 0, most = -Infinity, jumps = 0;
    for (let k = 0, o = 0; k < count; k++, o += CHANNELS) {
      const x = rows[o], z = rows[o + C.z];
      let dx = 0, dy = 0, dz = 0;
      if (k) [dx, dy, dz] = [x - rows[o - CHANNELS], rows[o + C.y] - rows[o + C.y - CHANNELS], z - rows[o + C.z - CHANNELS]];
      const gone = Math.hypot(dx, dy, dz);
      cut[k] = gone > jump ? 1 : 0;
      if ((jumps += cut[k]) > JUMPS) return false;
      if (k % MARK === 0 || cut[k] || k === count - 1) {
        if (Math.abs(track.project(x, z, cut[k] ? NaN : guess + gone, f)) > ASTRAY || Math.abs(rows[o + C.y] - f.y) > ASTRAY) return false;
        way += track.delta(s, f.s);
        guess = s = f.s;
        marks.push(k);
        reached.push((most = Math.max(most, way)));
      } else guess += gone;
      const [qx, qy, qz, qw] = rows.subarray(o + C.qx, o + C.qw + 1);
      const ahead = 2 * (qx * qz + qw * qy) * dx + 2 * (qy * qz - qw * qx) * dy + (1 - 2 * (qx * qx + qy * qy)) * dz;
      rolled[k] = k ? rolled[k - 1] + (cut[k] ? 0 : Math.sign(ahead) * gone) : 0;
    }
    return Math.abs(reached[0]) < AT_LINE && Math.abs(way - this.length) < AT_LINE;
  }

  /** Lap time at which it came to a point `way` m after the line. */
  when(way: number): number {
    const { marks, reached, count } = this;
    let low = 0, high = marks.length - 1;
    if (way <= reached[low]) return 0;
    if (way >= reached[high]) return this.time;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (reached[mid] < way) low = mid;
      else high = mid;
    }
    const share = (way - reached[low]) / (reached[high] - reached[low]);
    return ((marks[low] + share * (marks[high] - marks[low])) / (count - 1)) * this.time;
  }

  /**
   * The car at a lap time. Its view reads it like the state of any other car. A little before the line and after the lap
   * it goes straight on at the speed it had.
   */
  sample(time: number, radius: number, out: CarState): CarState {
    const { rows, count, cut, rolled } = this;
    const u = (time / this.time) * (count - 1), i = Math.min(Math.max(0, Math.floor(u)), count - 2), t = u - i;
    const inside = t >= 0 && t <= 1, held = cut[i + 1] === 1;
    const b = i * CHANNELS, c = b + CHANNELS, a = i > 0 && !cut[i] ? b - CHANNELS : -1, d = i + 2 < count && !cut[i + 2] ? c + CHANNELS : -1;
    const at = (ch: number): number => {
      const p1 = rows[b + ch], p2 = rows[c + ch];
      if (held) return t < 0.5 ? p1 : p2;
      if (!inside) return p1 + (p2 - p1) * t;
      // A curve through four frames: a straight line between two of them would bend the way thirty times a second.
      const p0 = a < 0 ? 2 * p1 - p2 : rows[a + ch], p3 = d < 0 ? 2 * p2 - p1 : rows[d + ch];
      return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
    };
    out.fill(0);
    for (let k = 0; k < 3; k++) out[S.x + k] = at(C.x + k);
    let size = 0;
    for (let k = 0; k < 4; k++) size += (out[S.qx + k] = at(C.qx + k)) ** 2;
    size = Math.sqrt(size) || 1;
    for (let k = 0; k < 4; k++) out[S.qx + k] /= size;
    const flags = rows[(t < 0.5 ? b : c) + C.flags], steer = at(C.steer);
    const step = held ? 0 : rolled[i + 1] - rolled[i], speed = (step * (count - 1)) / this.time;
    out[S.gear] = 1;
    out[S.speed] = speed;
    out[S.brake] = flags & BRAKING ? 1 : 0;
    for (let w = 0; w < 4; w++) {
      const o = S.wheel + w * S.wheelStride;
      out[o + W.spin] = ((rolled[i] + step * t) / radius) % (2 * Math.PI);
      out[o + W.steer] = w < 2 ? steer : 0;
      out[o + W.travel] = at(C.travel + w);
      out[o + W.surface] = flags & (GROUNDED << w) ? Surface.Asphalt : -1;
      out[o + W.omega] = speed / radius;
    }
    return out;
  }
}

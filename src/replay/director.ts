import { clamp, makeRng } from '../core/math';
import { makeFrame, type Track } from '../track/track';

/**
 * Chooses the pictures of a replay the way a broadcast does: the lap is cut into shots of a few
 * seconds, each with a camera of its own, and the choice depends only on where the car is and
 * which lap it drives. So rewinding shows the same pictures again.
 */
export type ShotKind =
  /** A tripod beside the road that follows the car with a long lens. */
  | 'pan'
  /** A camera left on the ground: the car comes, passes and is gone. */
  | 'still'
  /** Flying along. */
  | 'air'
  /** Bolted to the car. */
  | 'left' | 'right' | 'nose' | 'tail';

export const ON_BOARD: readonly ShotKind[] = ['right', 'nose', 'left', 'tail'];

export interface Segment {
  index: number;
  /** Lap distance this shot covers, m. `to` may lie beyond the line. */
  from: number;
  to: number;
  tunnel: boolean;
  /** Largest curvature in the segment with its sign, 1/m. */
  bend: number;
}

/** A place a tripod can stand on. */
export interface Spot {
  x: number;
  y: number;
  z: number;
  /** Where along the lap and on which side it stands. */
  s: number;
  lateral: number;
}

/** True when nothing solid stands between two points. */
export type Sees = (from: Spot, x: number, y: number, z: number) => boolean;

/** Rough speed at a lap distance, for the length of shots only. */
const pace = (curvature: number): number => clamp(Math.sqrt(8.5 / Math.max(1e-4, Math.abs(curvature))), 15, 46);

/** Cuts the lap into shots of 4 to 7 seconds that change on the straighter bits of road. */
export function cutLap(track: Track): Segment[] {
  const rng = makeRng(311), marks = [0];
  let s = 0;
  while (track.length - s > 1) {
    let left = 4 + rng() * 2.8, to = s;
    while (left > 0) {
      left -= track.ds / pace(track.curvature[Math.floor(to / track.ds) % track.count]);
      to += track.ds;
    }
    // Never leave a scrap at the end of the lap.
    if (track.length - to < 90) to = track.length;
    else {
      let best = Infinity, at = to;
      for (let d = -24; d <= 24; d += track.ds) {
        const c = Math.abs(track.curvature[Math.floor(track.wrap(to + d) / track.ds) % track.count]) + Math.abs(d) * 1e-4;
        if (c < best) {
          best = c;
          at = to + d;
        }
      }
      to = at;
    }
    marks.push(to);
    s = to;
  }
  return marks.slice(1).map((to, index) => {
    const from = marks[index];
    let bend = 0, dark = 0, n = 0;
    for (let d = from; d < to; d += track.ds, n++) {
      const c = track.curvature[Math.floor(d / track.ds) % track.count];
      if (Math.abs(c) > Math.abs(bend)) bend = c;
      dark += track.tunnelAt(d);
    }
    return { index, from, to, tunnel: dark / n > 0.35, bend };
  });
}

/** What follows what. Tripods lead, every third or fourth picture moves with the car. */
const REEL: readonly ShotKind[] = ['pan', 'pan', 'right', 'pan', 'still', 'air', 'pan', 'nose', 'pan', 'pan', 'left', 'still', 'pan', 'air', 'pan', 'tail'];

export function kindOf(seg: Segment, lap: number): ShotKind {
  const kind = REEL[(seg.index + lap * 5) % REEL.length];
  // No room for a flight inside a tunnel, and a wide bend wants a tripod.
  if (seg.tunnel) return kind === 'air' || kind === 'still' ? ON_BOARD[(seg.index + lap) % ON_BOARD.length] : kind;
  if (kind === 'still' && Math.abs(seg.bend) > 0.02) return 'pan';
  return kind;
}

/** Places worth trying for a segment, the usual first choice in front. */
export function spotsFor(track: Track, seg: Segment, kind: ShotKind): Spot[] {
  const f = makeFrame(), out: Spot[] = [], p = { x: 0, y: 0, z: 0 };
  const outside = seg.bend > 0 ? -1 : 1, len = seg.to - seg.from;
  const heights = seg.tunnel ? [2.2] : kind === 'still' ? [0.45, 0.9] : [[1.7, 4.2, 7.5], [4.2, 1.7, 7.5], [7.5, 1.7, 4.2]][seg.index % 3];
  // A tripod stands past the middle: the car comes closer for most of the shot.
  const along = kind === 'still' ? [0.86, 0.78] : [0.62, 0.45, 0.78];
  for (const h of heights)
    for (const u of along)
      for (const side of [outside, -outside]) {
        const s = track.wrap(seg.from + len * u);
        track.frameAt(s, f);
        const wall = side > 0 ? f.barrierLeft : -f.barrierRight;
        // On the ground it hides at the foot of the rail, on a mast it stands right behind it.
        const lateral = side * (seg.tunnel ? wall * 0.86 : kind === 'still' ? wall - 0.4 : wall + 0.25);
        track.point(s, lateral, p);
        out.push({ x: p.x, y: p.y + h, z: p.z, s, lateral });
      }
  return out;
}

/** Points of the segment the camera should be able to see, at roof height. */
function targets(track: Track, seg: Segment): { x: number; y: number; z: number }[] {
  return [0.08, 0.27, 0.46, 0.65, 0.82, 0.96].map((u) => {
    const p = { x: 0, y: 0, z: 0 };
    track.point(track.wrap(seg.from + (seg.to - seg.from) * u), 0, p);
    p.y += 0.9;
    return p;
  });
}

/** How good a place is before asking what it can see: close when the car passes, sun behind the camera. */
function appeal(points: readonly { x: number; y: number; z: number }[], spot: Spot, order: number, sunX: number, sunZ: number): number {
  let near = Infinity, lit = 0;
  for (const p of points) {
    const dx = p.x - spot.x, dz = p.z - spot.z, d = Math.hypot(dx, p.y - spot.y, dz);
    near = Math.min(near, d);
    lit -= (dx * sunX + dz * sunZ) / d;
  }
  return -(near < 4 ? 3 : 0) - Math.max(0, near - 35) * 0.05 + (lit / points.length) * 0.8 - order * 0.12;
}

/** What seeing the car all the way is worth against everything else. */
const SIGHT = 10;

interface Search {
  key: string;
  points: { x: number; y: number; z: number }[];
  spots: Spot[];
  /** Place being tried, sight lines already drawn from it and how many were free. */
  next: number;
  drawn: number;
  seen: number;
  best: Spot;
  score: number;
}

/**
 * Finds the best place for every shot, one or two sight lines per frame: a look through trees
 * and rock takes milliseconds, and a cut must never cost a frame.
 */
export class Scout {
  private readonly done = new Map<string, Spot>();
  private readonly queue: Search[] = [];

  constructor(private readonly track: Track, private readonly sees: Sees, private readonly sunX: number, private readonly sunZ: number) {}

  /** Asks for a place in advance. */
  want(seg: Segment, kind: 'pan' | 'still'): void {
    const key = `${seg.index}:${kind}`;
    if (this.done.has(key) || this.queue.some((q) => q.key === key)) return;
    const spots = spotsFor(this.track, seg, kind);
    this.queue.push({ key, points: targets(this.track, seg), spots, next: 0, drawn: 0, seen: 0, best: spots[0], score: -Infinity });
  }

  /** Draws up to `n` sight lines for the oldest request. */
  work(n: number): void {
    while (n > 0 && this.queue.length) {
      const q = this.queue[0], { points } = q, spot = q.spots[q.next], all = points.length;
      const base = appeal(points, spot, q.next, this.sunX, this.sunZ);
      const hopeless = base + (SIGHT * (q.seen + all - q.drawn)) / all <= q.score;
      if (!hopeless && q.drawn < all) {
        const p = points[q.drawn++];
        if (this.sees(spot, p.x, p.y, p.z)) q.seen++;
        n--;
        continue;
      }
      if (!hopeless) {
        q.score = base + (SIGHT * q.seen) / all;
        q.best = spot;
      }
      // A clear view of everything is good enough: the first choices come first for a reason.
      if (q.seen === all || ++q.next === q.spots.length) {
        this.done.set(q.key, q.best);
        this.queue.shift();
      }
      q.drawn = q.seen = 0;
    }
  }

  /**
   * The place for a shot that starts now. After a jump nothing is prepared, so a few sight
   * lines are drawn on the spot and the best place so far has to do.
   */
  spot(seg: Segment, kind: 'pan' | 'still', hurry: number): Spot {
    const key = `${seg.index}:${kind}`;
    if (!this.done.has(key)) {
      this.want(seg, kind);
      const i = this.queue.findIndex((q) => q.key === key);
      this.queue.unshift(...this.queue.splice(i, 1));
      this.work(hurry);
    }
    return this.done.get(key) ?? this.queue[0].best;
  }
}

/** Remembers which shot is on air and when to cut. */
export class Director {
  readonly segments: Segment[];
  private current = -1;
  private lap = 0;

  constructor(private readonly track: Track) {
    this.segments = cutLap(track);
  }

  /** Forget the running shot, e.g. after a jump in time. */
  cut(): void {
    this.current = -1;
  }

  at(s: number): number {
    const { segments } = this;
    let lo = 0, hi = segments.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (segments[mid].from <= s) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  /**
   * Shot for a car at lap distance `s`. Returns `fresh` on the frame of a cut. A car that stands
   * or spins on the border of two shots does not make the picture flicker.
   */
  update(s: number, lap: number): { segment: Segment; kind: ShotKind; fresh: boolean } {
    const { segments, track } = this;
    let fresh = false;
    if (this.current < 0) {
      this.current = this.at(s);
      this.lap = lap;
      fresh = true;
    } else {
      const seg = segments[this.current], into = track.delta(seg.from, s), len = seg.to - seg.from;
      if (into > len || into < -12) {
        this.current = this.at(s);
        this.lap = lap;
        fresh = true;
      }
    }
    const segment = segments[this.current];
    return { segment, kind: kindOf(segment, this.lap), fresh };
  }

  /** The shot after the running one, to prepare its place. */
  next(ahead = 1): { segment: Segment; kind: ShotKind } {
    const i = this.current + ahead, n = this.segments.length;
    const segment = this.segments[((i % n) + n) % n];
    return { segment, kind: kindOf(segment, this.lap + (i >= n ? 1 : 0)) };
  }
}

/** Follows a point with the lag of a human arm and keeps the car the same size with the zoom. */
export class Operator {
  yaw = 0;
  pitch = 0;
  /** Vertical field of view, degrees. */
  fov = 30;
  private t = 0;
  private fresh = true;

  /** `height` is how many metres of the scene fit into the picture at the car. */
  constructor(private readonly min = 7, private readonly max = 50) {}

  cut(): void {
    this.fresh = true;
  }

  update(dx: number, dy: number, dz: number, height: number, dt: number): void {
    const d = Math.hypot(dx, dy, dz) || 1;
    const yaw = Math.atan2(dx, dz), pitch = Math.asin(clamp(dy / d, -1, 1));
    const fov = clamp((2 * Math.atan(height / 2 / d) * 180) / Math.PI, this.min, this.max);
    if (this.fresh) {
      this.yaw = yaw;
      this.pitch = pitch;
      this.fov = fov;
      this.fresh = false;
      return;
    }
    const k = 1 - Math.exp(-dt / 0.07);
    let turn = (yaw - this.yaw) % (2 * Math.PI);
    if (turn > Math.PI) turn -= 2 * Math.PI;
    if (turn < -Math.PI) turn += 2 * Math.PI;
    this.yaw += turn * k;
    this.pitch += (pitch - this.pitch) * k;
    // Zoom in calmly, open up quickly when the car comes close.
    this.fov *= Math.pow(fov / this.fov, 1 - Math.exp(-dt / (fov > this.fov ? 0.16 : 0.5)));
    this.t += dt;
  }

  /** A hand on the tripod: barely visible, more so with a long lens. Radians. */
  get sway(): readonly [number, number] {
    const a = 0.00042, { t } = this;
    return [a * (Math.sin(t * 1.9) + 0.6 * Math.sin(t * 4.3 + 1)), a * 0.7 * (Math.sin(t * 2.6 + 2) + 0.5 * Math.sin(t * 5.1))];
  }
}

import { clamp, makeRng } from '../core/math';
import { S, type CarState } from '../core/carstate';
import type { CarSpec } from '../sim/spec';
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
  /** On the verge below a crest or in a hairpin of a dirt track: the car jumps over it or slides past. */
  | 'low'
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
  /** The road is loose: a car drags a cloud behind it, and no camera should stand in it. */
  loose: boolean;
  /** What a dirt track is loved for: where the crest or the middle of the hairpin is. */
  scene?: { kind: 'crest' | 'hairpin'; s: number };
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

/** A crest that a car leaves at some 45 m/s, 1/m, and a bend one drives around the handbrake. The next best on the lap are far below. */
const LEAP = 0.004, TIGHT = 0.034;
/** How far a shot of either reaches before and behind the place, m. */
const REACH = { crest: [46, 58], hairpin: [48, 52] } as const;

/** Crests and hairpins of a dirt track, the best first; none on asphalt. */
export function scenesOf(track: Track): NonNullable<Segment['scene']>[] {
  if (track.data.road !== 'gravel') return [];
  const { count, ds, py, curvature } = track, out: (NonNullable<Segment['scene']> & { worth: number })[] = [], w = Math.max(1, Math.round(9 / ds));
  const at = (i: number): number => ((i % count) + count) % count;
  for (let i = 0; i < count; i++) {
    const over = (2 * py[i] - py[at(i - w)] - py[at(i + w)]) / (w * ds) ** 2, turn = Math.abs(curvature[i]);
    if (over > LEAP) out.push({ kind: 'crest', s: i * ds, worth: over / LEAP });
    if (turn > TIGHT) out.push({ kind: 'hairpin', s: i * ds, worth: turn / TIGHT });
  }
  out.sort((a, b) => b.worth - a.worth);
  const picked: typeof out = [];
  for (const o of out) {
    const [before, after] = REACH[o.kind];
    // One picture per place, and none across the finish line.
    if (o.s < before || o.s > track.length - after || picked.some((p) => Math.abs(p.s - o.s) < 130)) continue;
    picked.push(o);
  }
  return picked.map(({ kind, s }) => ({ kind, s }));
}

/** Gives every scene a segment of its own and joins the scraps around it to their neighbours. */
function makeRoom(marks: readonly number[], scenes: readonly NonNullable<Segment['scene']>[]): number[] {
  const rooms = scenes.map(({ kind, s }) => [s - REACH[kind][0], s + REACH[kind][1]] as const).sort((a, b) => a[0] - b[0]);
  const last = marks[marks.length - 1], edges = rooms.flat();
  const kept = marks.filter((m) => m === 0 || m === last || edges.every((e) => Math.abs(e - m) > 55) && !rooms.some(([a, b]) => m > a && m < b));
  return [...new Set([...kept, ...edges.map((e) => (e < 55 ? 0 : last - e < 55 ? last : e))])].sort((a, b) => a - b).filter((m, i, all) => {
    // Two scenes close together share the cut between them.
    const before = all[i - 1];
    return i === 0 || m === last || m - before > 40;
  });
}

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
  const scenes = scenesOf(track), loose = track.data.road === 'gravel', cuts = scenes.length ? makeRoom(marks, scenes) : marks;
  return cuts.slice(1).map((to, index) => {
    const from = cuts[index];
    let bend = 0, dark = 0, n = 0;
    for (let d = from; d < to; d += track.ds, n++) {
      const c = track.curvature[Math.floor(d / track.ds) % track.count];
      if (Math.abs(c) > Math.abs(bend)) bend = c;
      dark += track.tunnelAt(d);
    }
    const scene = scenes.find((e) => e.s > from + 15 && e.s < to - 15);
    return { index, from, to, tunnel: dark / n > 0.35, bend, loose, ...(scene && { scene }) };
  });
}

/** What follows what. Tripods lead, every third or fourth picture moves with the car. */
const REEL: readonly ShotKind[] = ['pan', 'pan', 'right', 'pan', 'still', 'air', 'pan', 'nose', 'pan', 'pan', 'left', 'still', 'pan', 'air', 'pan', 'tail'];

export function kindOf(seg: Segment, lap: number): ShotKind {
  const kind = REEL[(seg.index + lap * 5) % REEL.length];
  if (seg.scene && !seg.tunnel) return 'low';
  // Behind a car on gravel there is nothing to see but its own dust.
  if (seg.loose && kind === 'tail') return 'right';
  // No room for a flight inside a tunnel, and a wide bend wants a tripod.
  if (seg.tunnel) return kind === 'air' || kind === 'still' ? ON_BOARD[(seg.index + lap) % ON_BOARD.length] : kind;
  if (kind === 'still' && Math.abs(seg.bend) > 0.02) return 'pan';
  return kind;
}

/** Places worth trying for a segment, the usual first choice in front. */
export function spotsFor(track: Track, seg: Segment, kind: ShotKind): Spot[] {
  const f = makeFrame(), out: Spot[] = [], p = { x: 0, y: 0, z: 0 };
  const outside = seg.bend > 0 ? -1 : 1, len = seg.to - seg.from;
  if (kind === 'low' && seg.scene) return lowSpots(track, seg, outside);
  const heights = seg.tunnel ? [2.2] : kind === 'still' ? [0.45, 0.9] : [[1.7, 4.2, 7.5], [4.2, 1.7, 7.5], [7.5, 1.7, 4.2]][seg.index % 3];
  // A tripod stands past the middle: the car comes closer for most of the shot.
  // On gravel it stands near the end: once the car has passed, its cloud hides it.
  // Where the wood and the houses leave no view from there, it moves up the road; one that cannot turn after the car would show an empty road from there.
  const along = kind === 'still' ? [0.86, 0.78] : seg.loose ? [0.88, 0.8, 0.94, 0.7, 0.6] : [0.62, 0.45, 0.78];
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

/** On the ground at the edge of the road: behind a crest, where the car is still in the air, or outside of a hairpin. */
function lowSpots(track: Track, { scene }: Segment, outside: number): Spot[] {
  const f = makeFrame(), out: Spot[] = [], p = { x: 0, y: 0, z: 0 }, crest = scene!.kind === 'crest';
  for (const d of crest ? [17, 24, 31] : [6, 14, -4])
    for (const side of [outside, -outside]) {
      const s = track.wrap(scene!.s + d);
      track.frameAt(s, f);
      const wall = side > 0 ? f.barrierLeft : -f.barrierRight, h = crest ? 0.32 : 0.75;
      const lateral = side * Math.min(f.half + (crest ? 0.7 : 1.4), wall - 0.35);
      track.point(s, lateral, p);
      out.push({ x: p.x, y: p.y + h, z: p.z, s, lateral });
    }
  return out;
}

/** Whether a car is about to drive over a camera on the ground: the lens would show the inside of its body. */
export function runsOver({ x, y, z }: Spot, state: CarState, { body, wheelbase, frontWeight }: CarSpec): boolean {
  const dx = x - state[S.x], dy = y - state[S.y], dz = z - state[S.z];
  if (Math.abs(dy) > 2 || dx * dx + dz * dz > 64) return false;
  const qx = state[S.qx], qy = state[S.qy], qz = state[S.qz], qw = state[S.qw];
  const fx = 2 * (qx * qz + qw * qy), fz = 1 - 2 * (qx * qx + qy * qy), flat = Math.hypot(fx, fz) || 1;
  // Where the lens is from the middle of the body, along it and across, and how fast it comes nearer.
  const along = (dx * fx + dz * fz) / flat - body.centerZ + wheelbase * (frontWeight - 0.5), across = (dx * fz - dz * fx) / flat;
  const way = (state[S.vx] * fx + state[S.vz] * fz) / flat, slip = (state[S.vx] * fz - state[S.vz] * fx) / flat, soon = 0.08;
  const near = (at: number, v: number, half: number): boolean => Math.min(Math.abs(at), Math.abs(at - v * soon)) < half || at * (at - v * soon) < 0;
  return near(along, way, body.length / 2 + 0.5) && near(across, slip, body.width / 2 + 0.35);
}

/** Points of the segment the camera should be able to see, at roof height. */
function targets(track: Track, seg: Segment): { x: number; y: number; z: number }[] {
  // Between birches a gap of ten metres is a long one.
  return (seg.loose ? [0.06, 0.15, 0.24, 0.33, 0.42, 0.51, 0.6, 0.69, 0.78, 0.87, 0.96] : [0.08, 0.27, 0.46, 0.65, 0.82, 0.96]).map((u) => {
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

/** Shots from a place beside the road. */
export type Tripod = 'pan' | 'still' | 'low';
export const onTripod = (kind: ShotKind): kind is Tripod => kind === 'pan' || kind === 'still' || kind === 'low';

/** What seeing the car all the way is worth against everything else. */
const SIGHT = 10;
/** On a dirt track a place that sees less of the road than this is no place for a tripod. */
export const SEEN = 0.72;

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
  /** Share of the points the best place sees. */
  share: number;
}

/**
 * Finds the best place for every shot, one or two sight lines per frame: a look through trees
 * and rock takes milliseconds, and a cut must never cost a frame.
 */
export class Scout {
  private readonly done = new Map<string, { spot: Spot; share: number }>();
  private readonly queue: Search[] = [];

  constructor(private readonly track: Track, private readonly sees: Sees, private readonly sunX: number, private readonly sunZ: number) {}

  /** Asks for a place in advance. */
  want(seg: Segment, kind: Tripod): void {
    const key = `${seg.index}:${kind}`;
    if (this.done.has(key) || this.queue.some((q) => q.key === key)) return;
    const spots = spotsFor(this.track, seg, kind);
    this.queue.push({ key, points: targets(this.track, seg), spots, next: 0, drawn: 0, seen: 0, best: spots[0], score: -Infinity, share: 1 });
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
        q.share = q.seen / all;
        q.best = spot;
      }
      // A clear view of everything is good enough: the first choices come first for a reason.
      if (q.seen === all || ++q.next === q.spots.length) {
        this.done.set(q.key, { spot: q.best, share: q.share });
        this.queue.shift();
      }
      q.drawn = q.seen = 0;
    }
  }

  /**
   * The place for a shot that starts now. After a jump nothing is prepared, so a few sight
   * lines are drawn on the spot and the best place so far has to do.
   */
  spot(seg: Segment, kind: Tripod, hurry: number): Spot {
    const key = `${seg.index}:${kind}`;
    if (!this.done.has(key)) {
      this.want(seg, kind);
      const i = this.queue.findIndex((q) => q.key === key);
      this.queue.unshift(...this.queue.splice(i, 1));
      this.work(hurry);
    }
    return this.done.get(key)?.spot ?? this.queue[0].best;
  }

  /** Share of the road the place for a shot sees, 1 while nobody has looked yet. */
  share(seg: Segment, kind: Tripod): number {
    return this.done.get(`${seg.index}:${kind}`)?.share ?? 1;
  }
}

/** Remembers which shot is on air and when to cut. */
export class Director {
  readonly segments: Segment[];
  private current = -1;
  private lap = 0;
  /** The running shot began before the car reached its part of the road. */
  private early = false;
  private skipped = false;

  constructor(private readonly track: Track) {
    this.segments = cutLap(track);
  }

  /** Forget the running shot, e.g. after a jump in time. */
  cut(): void {
    this.current = -1;
    this.early = this.skipped = false;
  }

  /** Ends the running shot ahead of time: the next one starts with the next update. */
  skip(): void {
    if (this.current < 0 || this.early) return;
    this.lap += this.current + 1 === this.segments.length ? 1 : 0;
    this.current = (this.current + 1) % this.segments.length;
    this.early = this.skipped = true;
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
    let fresh = this.skipped;
    this.skipped = false;
    if (this.current < 0) {
      this.current = this.at(s);
      this.lap = lap;
      fresh = true;
    } else {
      const seg = segments[this.current], into = track.delta(seg.from, s), len = seg.to - seg.from;
      if (into >= 0) this.early = false;
      if (into > len || into < (this.early ? -200 : -12)) {
        this.current = this.at(s);
        this.lap = lap;
        this.early = false;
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

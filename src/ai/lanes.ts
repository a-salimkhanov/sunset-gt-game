import { clamp } from '../core/math';
import { measurePath, type Path, type RacingLine } from '../track/line';

/** Fixed lanes from the right edge to the left one, for driving next to other cars. */
export const LANES = 9;
/** Index of the racing line among the paths. */
export const LINE = LANES;
/** Distance of the outermost lane centres from the edge of the road, m. */
const EDGE = 1.3;
/** The two lanes half on the verge of a dirt road: distance from its edge and at least from the fence, m. */
const VERGE = 0.1;
const FENCE = 1.03;

/**
 * Every way round the lap the drivers choose from: the fixed lanes, then the racing line. A dirt road is so narrow
 * that a car standing across it blocks every lane: there two more follow, along the verges, for getting past it.
 */
export interface Lanes {
  readonly line: RacingLine;
  readonly paths: readonly Path[];
}

const known = new WeakMap<RacingLine, Lanes>();

/** Lanes depend on the track only, so all drivers share one set. */
export function lanesOf(line: RacingLine): Lanes {
  let lanes = known.get(line);
  if (!lanes) {
    const { track } = line;
    const paths: Path[] = [];
    const add = (offset: Float64Array): void => void paths.push({ track, offset, ...measurePath(track, offset) });
    for (let j = 0; j < LANES; j++) {
      const side = (j / (LANES - 1)) * 2 - 1;
      add(Float64Array.from(track.half, (half) => side * (half - EDGE)));
    }
    paths.push(line);
    if (track.data.road === 'gravel') {
      add(Float64Array.from(track.half, (half, i) => -Math.min(half - VERGE, -track.barrierR[i] - FENCE)));
      add(Float64Array.from(track.half, (half, i) => Math.min(half - VERGE, track.barrierL[i] - FENCE)));
    }
    lanes = { line, paths };
    known.set(line, lanes);
  }
  return lanes;
}

/** Interpolated value of a per-sample array at lap distance s. */
export function sampleAt(line: RacingLine, a: Float64Array, s: number): number {
  const { track } = line;
  const u = track.wrap(s) / track.ds;
  const i = Math.floor(u);
  const p = a[i % track.count];
  return p + (a[(i + 1) % track.count] - p) * clamp(u - i, 0, 1);
}

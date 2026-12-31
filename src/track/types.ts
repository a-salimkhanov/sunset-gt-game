/** Track data as stored in src/data/tracks/*.json. Metres, Y up, driven in the order of the nodes. */
export interface TrackNode {
  /** Control point of a closed cubic B-spline: the road passes near it, not through it. */
  x: number;
  y: number;
  z: number;
  /** Half width of the asphalt. Default from the track. */
  half?: number;
  /** Extra bank in radians added to the automatic superelevation, + raises the right side. */
  bank?: number;
  /** Distance from the asphalt edge to the barrier on each side. Defaults from the track. */
  left?: number;
  right?: number;
}

export interface TrackData {
  id: string;
  name: string;
  /** Default half width of the asphalt and default run-off, m. */
  half: number;
  runoff: number;
  kerbWidth: number;
  /** Superelevation: bank = clamp(curvature * superelevation, ±maxBank). */
  superelevation: number;
  maxBank: number;
  /** Ranges in metres of lap distance. `to` below `from` wraps over the line. */
  tunnels: { from: number; to: number }[];
  /** What the road is made of, asphalt when left out. A gravel road has no kerbs, and its `runoffs` are gravel as well. */
  road?: 'gravel';
  /** Stretches of asphalt on a gravel road. */
  tarmac?: { from: number; to: number }[];
  /** Timber bridges on a gravel road: planks from barrier to barrier. */
  planks?: { from: number; to: number }[];
  /** Paved run-off beyond the edge of the road: `width` metres of asphalt, tapered at both ends. */
  runoffs?: { from: number; to: number; side: 'left' | 'right'; width: number }[];
  /** Distance of the start line from the spline origin, m. */
  startOffset: number;
  /** Direction towards the sun: compass from +Z towards +X, and height above the horizon, degrees. */
  sun: { azimuth: number; elevation: number };
  /** Lap distances of the timing checkpoints between start and finish. */
  checkpoints: number[];
  nodes: TrackNode[];
}

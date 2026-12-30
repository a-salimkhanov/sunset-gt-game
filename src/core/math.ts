/**
 * Small allocation-free maths used by the simulation. No three.js here, so
 * everything in src/sim, src/track and src/ai also runs in plain Node.
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const quat = (): Quat => ({ x: 0, y: 0, z: 0, w: 1 });

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const saturate = (v: number): number => clamp(v, 0, 1);
export const smoothstep = (a: number, b: number, v: number): number => {
  const t = saturate((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const moveToward = (v: number, target: number, maxDelta: number): number =>
  v < target ? Math.min(v + maxDelta, target) : Math.max(v - maxDelta, target);
export const wrapAngle = (a: number): number => {
  let r = a % (2 * Math.PI);
  if (r > Math.PI) r -= 2 * Math.PI;
  if (r < -Math.PI) r += 2 * Math.PI;
  return r;
};

export const setV = (o: Vec3, x: number, y: number, z: number): Vec3 => {
  o.x = x;
  o.y = y;
  o.z = z;
  return o;
};
export const copyV = (o: Vec3, a: Vec3): Vec3 => setV(o, a.x, a.y, a.z);
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const len = (a: Vec3): number => Math.sqrt(dot(a, a));
export const cross = (o: Vec3, a: Vec3, b: Vec3): Vec3 =>
  setV(o, a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const addScaled = (o: Vec3, a: Vec3, s: number): Vec3 => {
  o.x += a.x * s;
  o.y += a.y * s;
  o.z += a.z * s;
  return o;
};
export const normalize = (o: Vec3): Vec3 => {
  const l = len(o) || 1;
  o.x /= l;
  o.y /= l;
  o.z /= l;
  return o;
};

export const quatFromYaw = (o: Quat, yaw: number): Quat => {
  o.x = 0;
  o.y = Math.sin(yaw / 2);
  o.z = 0;
  o.w = Math.cos(yaw / 2);
  return o;
};

/** Quaternion from an orthonormal basis given as columns: left (X), up (Y), forward (Z). */
export const quatFromBasis = (o: Quat, left: Vec3, up: Vec3, fwd: Vec3): Quat => {
  const m00 = left.x, m10 = left.y, m20 = left.z;
  const m01 = up.x, m11 = up.y, m21 = up.z;
  const m02 = fwd.x, m12 = fwd.y, m22 = fwd.z;
  const tr = m00 + m11 + m22;
  if (tr > 0) {
    const s = 0.5 / Math.sqrt(tr + 1);
    o.w = 0.25 / s;
    o.x = (m21 - m12) * s;
    o.y = (m02 - m20) * s;
    o.z = (m10 - m01) * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    o.w = (m21 - m12) / s;
    o.x = 0.25 * s;
    o.y = (m01 + m10) / s;
    o.z = (m02 + m20) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    o.w = (m02 - m20) / s;
    o.x = (m01 + m10) / s;
    o.y = 0.25 * s;
    o.z = (m12 + m21) / s;
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    o.w = (m10 - m01) / s;
    o.x = (m02 + m20) / s;
    o.y = (m12 + m21) / s;
    o.z = 0.25 * s;
  }
  return o;
};

/** Deterministic RNG (mulberry32). Never use Math.random in sim, track or scenery. */
export const makeRng = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Linear lookup in a table of [x, y] pairs sorted by x; clamps at the ends. */
export const lookup = (table: readonly (readonly [number, number])[], x: number): number => {
  const n = table.length;
  if (x <= table[0]![0]) return table[0]![1];
  if (x >= table[n - 1]![0]) return table[n - 1]![1];
  let i = 1;
  while (table[i]![0] < x) i++;
  const [x0, y0] = table[i - 1]!;
  const [x1, y1] = table[i]!;
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
};

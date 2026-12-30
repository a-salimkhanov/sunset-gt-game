/**
 * What the material names in the GLB files mean. tools/blender/carkit.py only names the
 * parts; colour, gloss, picture and lamp circuit are decided here. No imports, so tests can
 * check that every name used by a model is known.
 */

/** Which lamp circuit or special rule a part belongs to. The number is an index into `uGlow`. */
export const Kind = { Plain: 0, Paint: 1, Tail: 2, Head: 3, Reverse: 4, Amber: 5 } as const;

/** Pictures in the atlas (atlas.ts). `badge` and `plate` have one cell per car. */
export type Cell = 'plain' | 'lamp' | 'lamp_round' | 'lens' | 'tail_round' | 'grille' | 'mesh' | 'disc' | 'blur' | 'number' | 'flap' | 'badge' | 'plate';

export interface Part {
  color: string;
  roughness: number;
  metalness: number;
  /** Strength of reflections, 0..2. */
  env: number;
  kind?: number;
  cell?: Cell;
  /** Goes to the see-through mesh with this opacity. */
  alpha?: number;
  /** How much of a gravel road sticks to it, see dirt.ts; 1 when left out. */
  dirt?: number;
}

export const PARTS: Readonly<Record<string, Part>> = {
  paint: { color: '#ffffff', roughness: 0.17, metalness: 0, env: 1.55, kind: Kind.Paint },
  badge: { color: '#ffffff', roughness: 0.17, metalness: 0, env: 1.55, kind: Kind.Paint, cell: 'badge' },
  flap: { color: '#ffffff', roughness: 0.17, metalness: 0, env: 1.55, kind: Kind.Paint, cell: 'flap' },
  paint_dark: { color: '#0b0b0e', roughness: 0.16, metalness: 0, env: 1.5 },
  white: { color: '#e9e4d6', roughness: 0.18, metalness: 0, env: 1.7 },
  stripe: { color: '#c0141c', roughness: 0.2, metalness: 0, env: 1.6 },
  number: { color: '#ffffff', roughness: 0.4, metalness: 0, env: 0.8, cell: 'number', dirt: 0.8 },
  glass: { color: '#0a0e12', roughness: 0.05, metalness: 0, env: 2, alpha: 0.52, dirt: 0.95 },
  lens: { color: '#dfe6ee', roughness: 0.05, metalness: 0, env: 2, alpha: 0.1, dirt: 0.3 },
  trim: { color: '#101013', roughness: 0.72, metalness: 0, env: 0.4 },
  under: { color: '#050506', roughness: 1, metalness: 0, env: 0 },
  interior: { color: '#1d1a1a', roughness: 0.95, metalness: 0, env: 0.25, dirt: 0.3 },
  seat: { color: '#4a3024', roughness: 0.8, metalness: 0, env: 0.35, dirt: 0.3 },
  suit: { color: '#24365f', roughness: 0.9, metalness: 0, env: 0.35, dirt: 0.3 },
  helmet: { color: '#e6e2d8', roughness: 0.25, metalness: 0, env: 1.2, dirt: 0.2 },
  lamp: { color: '#dfe3e6', roughness: 0.22, metalness: 0.55, env: 1.4, kind: Kind.Head, cell: 'lamp', dirt: 0.4 },
  lamp_round: { color: '#dfe3e6', roughness: 0.22, metalness: 0.55, env: 1.4, kind: Kind.Head, cell: 'lamp_round', dirt: 0.4 },
  tail: { color: '#b3100c', roughness: 0.2, metalness: 0, env: 1.2, kind: Kind.Tail, cell: 'lens', dirt: 0.45 },
  tail_round: { color: '#b3100c', roughness: 0.2, metalness: 0, env: 1.2, kind: Kind.Tail, cell: 'tail_round', dirt: 0.45 },
  reverse: { color: '#d8d8d4', roughness: 0.2, metalness: 0, env: 1.2, kind: Kind.Reverse, cell: 'lens', dirt: 0.5 },
  amber: { color: '#e06a0c', roughness: 0.25, metalness: 0, env: 1.1, kind: Kind.Amber, cell: 'lens', dirt: 0.5 },
  chrome: { color: '#cfd0d4', roughness: 0.12, metalness: 1, env: 1.15 },
  grille: { color: '#ffffff', roughness: 0.65, metalness: 0.2, env: 0.5, cell: 'grille' },
  mesh: { color: '#ffffff', roughness: 0.65, metalness: 0.2, env: 0.5, cell: 'mesh' },
  plate: { color: '#ffffff', roughness: 0.55, metalness: 0, env: 0.5, cell: 'plate', dirt: 1.3 },
  rim: { color: '#bfc2c9', roughness: 0.28, metalness: 0.85, env: 1 },
  lip: { color: '#c6c8ce', roughness: 0.18, metalness: 0.95, env: 1.05 },
  blur: { color: '#bfc2c9', roughness: 0.4, metalness: 0.7, env: 0.9, cell: 'blur' },
  tire: { color: '#131315', roughness: 0.92, metalness: 0, env: 0.25 },
  disc: { color: '#8a8c93', roughness: 0.35, metalness: 0.9, env: 0.7, cell: 'disc', dirt: 0.6 },
  // Only on cars with the gravel kit, made in rally.ts.
  lug: { color: '#17171a', roughness: 0.95, metalness: 0, env: 0.2 },
  mudflap: { color: '#7d1512', roughness: 0.7, metalness: 0, env: 0.35 },
  pod: { color: '#0c0c0e', roughness: 0.45, metalness: 0, env: 0.7, dirt: 0.7 },
  spot: { color: '#eceff0', roughness: 0.2, metalness: 0.45, env: 1.5, kind: Kind.Head, cell: 'lamp_round', dirt: 0.35 },
  caliper: { color: '#a81a16', roughness: 0.4, metalness: 0, env: 0.7 },
};

/** Parts that only exist while the wheel turns slowly, and the disc shown instead at speed. */
export const SPOKES = 'rim';
export const BLUR = 'blur';

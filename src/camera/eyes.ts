import type { CarSpec } from '../sim/spec';

/**
 * Bonnet camera per model: height above the road and distance ahead of the middle of the
 * wheelbase, m. Just in front of the windscreen, high enough to look over scoops and vents.
 */
const EYES: Record<string, readonly [y: number, z: number]> = {
  'nori.glb': [1.08, 1.02],
  'piko.glb': [1.13, 1.05],
  'tarn.glb': [1.03, 0.76],
  'vela.glb': [1.05, 0.86],
  'fjell.glb': [1.24, 1.04],
  'corvo.glb': [0.98, 1.22],
  'ostra.glb': [1.12, 0.78],
  'rook.glb': [0.99, 0.96],
};

/** Eye point relative to the centre of mass: up and forward along the car's axes. */
export function hoodEye(spec: CarSpec): readonly [up: number, forward: number] {
  const [y, z] = EYES[spec.model] ?? [spec.body.height * 0.8, spec.wheelbase * 0.32];
  return [y + (spec.lift ?? 0) - spec.cgHeight, z - spec.wheelbase * (spec.frontWeight - 0.5)];
}

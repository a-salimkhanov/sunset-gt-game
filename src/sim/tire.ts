import type { TireSpec } from './spec';
import { Surface } from './types';

/** Grip, rolling drag and peak-slip stretch of each surface. */
export interface SurfaceProps {
  grip: number;
  /** Added to the tyre's own rolling resistance coefficient. */
  drag: number;
  /** Loose surfaces reach their peak at larger slip. */
  slipScale: number;
  /** Height noise amplitude, m, and wavelength, m. */
  roughness: number;
  roughLength: number;
}

export const SURFACES: Readonly<Record<Surface, SurfaceProps>> = {
  [Surface.Asphalt]: { grip: 1, drag: 0, slipScale: 1, roughness: 0, roughLength: 1 },
  [Surface.Kerb]: { grip: 0.92, drag: 0, slipScale: 1, roughness: 0.006, roughLength: 0.9 },
  [Surface.Grass]: { grip: 0.5, drag: 0.07, slipScale: 2.2, roughness: 0.016, roughLength: 3.1 },
  // For a road tyre. TireSpec.gravel says how much better a gravel tyre is.
  [Surface.Gravel]: { grip: 0.62, drag: 0.016, slipScale: 1.9, roughness: 0.01, roughLength: 2.3 },
};

/** Friction on a surface as a share of what the same tyre has on dry asphalt. */
export const gripOn = (surface: Surface, tire: TireSpec): number => SURFACES[surface].grip * (surface === Surface.Gravel ? (tire.gravel ?? 1) : 1);

/**
 * Normalised Pacejka curve: 0 at rho = 0, exactly 1 at rho = 1, falling to
 * sin(C * pi / 2) in a full slide. B follows from C so the peak stays at 1.
 */
export const pacejka = (rho: number, c: number, b: number): number => Math.sin(c * Math.atan(b * rho));
export const pacejkaB = (c: number): number => Math.tan(Math.PI / (2 * c));

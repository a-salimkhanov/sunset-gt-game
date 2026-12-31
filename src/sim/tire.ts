import type { TireSpec } from './spec';
import { Surface, isDirt } from './types';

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
  /** What loose stones change about the tyre. Hard ground has none of it. */
  loose?: LooseProps;
}

export interface LooseProps {
  /** Pacejka C up to the peak instead of the tyre's own, and the share of the peak a full slide keeps. */
  shape: number;
  keep: number;
  /** Stretches the relaxation lengths: the stones have to move before they hold. */
  relax: number;
  /** Largest push of the stones that pile up before a wheel that slides instead of rolling, share of its load. */
  plough: number;
  /** A spinning wheel digs in and keeps some hold sideways: how little of its slip beyond the peak counts. */
  dig: number;
}

/** For a road tyre. TireSpec.gravel says how much better a gravel tyre is. */
const GRAVEL: SurfaceProps = { grip: 0.56, drag: 0.018, slipScale: 2.1, roughness: 0.01, roughLength: 2.3, loose: { shape: 1.4, keep: 0.95, relax: 1.5, plough: 0.09, dig: 0.7 } };

export const SURFACES: Readonly<Record<Surface, SurfaceProps>> = {
  [Surface.Asphalt]: { grip: 1, drag: 0, slipScale: 1, roughness: 0, roughLength: 1 },
  [Surface.Kerb]: { grip: 0.92, drag: 0, slipScale: 1, roughness: 0.006, roughLength: 0.9 },
  [Surface.Grass]: { grip: 0.5, drag: 0.07, slipScale: 2.2, roughness: 0.016, roughLength: 3.1 },
  [Surface.Gravel]: GRAVEL,
  [Surface.Planks]: GRAVEL,
};

/** Friction on a surface as a share of what the same tyre has on dry asphalt. */
export const gripOn = (surface: Surface, tire: TireSpec): number => SURFACES[surface].grip * (isDirt(surface) ? (tire.gravel ?? 1) : 1);

/**
 * Normalised Pacejka curve: 0 at rho = 0, exactly 1 at rho = 1, falling to
 * sin(C * pi / 2) in a full slide. B follows from C so the peak stays at 1.
 */
export const pacejka = (rho: number, c: number, b: number): number => Math.sin(c * Math.atan(b * rho));
export const pacejkaB = (c: number): number => Math.tan(Math.PI / (2 * c));

/** The same on loose ground: up to the peak it builds just as gradually, behind it there is no edge to fall over. */
export const looseGrip = (rho: number, { shape, keep }: LooseProps, b: number): number =>
  rho < 1 ? pacejka(rho, shape, b) : 1 - (1 - keep) * (1 - 1 / (1 + (rho - 1) ** 2));

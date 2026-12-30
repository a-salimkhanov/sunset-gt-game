import type { Texture } from 'three';

/** A car as the night sees it: something that shines, throws a shadow and is lit by lamps. */
export interface CarAtNight {
  x: number;
  y: number;
  z: number;
  /** Where it points, unit vector. */
  dirX: number;
  dirZ: number;
  brake: boolean;
  width: number;
  length: number;
  height: number;
}

/** What the street does to a car. Linear colours. */
export interface StreetLight {
  /** Light from all sides. */
  around: [number, number, number];
  /** Colour and strength of the lamp whose shadow the car throws. */
  lamp: [number, number, number];
  /** Rows of lamps the paint mirrors: height above the car, distance to each side, step along the road, all m; how strong. */
  row: [number, number, number, number];
  /** Distance to the next lamp of the row, m. */
  phase: number;
  rowColour: [number, number, number];
}

/**
 * A world at night knows every lamp. It travels with the reflections it gives to its cars, so
 * a car needs no other way to ask, and cars in a showroom or in the sun never do.
 */
export interface Street {
  /** Every car reports once per frame and learns how it is lit. */
  meet(car: CarAtNight, out: StreetLight): void;
}

export const streetOf = (environment: Texture | null): Street | null => (environment?.userData.street as Street | undefined) ?? null;

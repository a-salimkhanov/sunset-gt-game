/** Linear colour. */
type RGB = readonly [number, number, number];

/** What the road of a dirt track is made of, as light finds it. Dust in the air, dust on the cars and mud share these, so they match. */
export const DUST: RGB = [0.46, 0.35, 0.235];
/** The same earth under grass and leaves, and wet. */
export const EARTH: RGB = [0.25, 0.18, 0.115];
export const MUD: RGB = [0.105, 0.069, 0.041];
/** Water thrown up from a puddle carries a little of it. */
export const SPRAY: RGB = [0.52, 0.5, 0.46];

import type { Impact } from './impacts';

/**
 * What the frame being drawn shows, live or from a recording. The replay module, which runs
 * first, fills it; effects and sound read it and never ask whether the race is live.
 */
export const now = {
  /** Seconds of the race that passed since the last frame. 0 while paused, scrubbing or right after a jump. */
  dt: 0,
  /** Seconds of the race per second at the screen: 1 live, less in slow motion, 0 when nothing should move or sound. */
  pace: 1,
  /** The picture jumped in time: what lies on the road and hangs in the air belongs to another moment. */
  cut: false,
  /** Contacts that happened within `dt`. */
  impacts: [] as Impact[],
};

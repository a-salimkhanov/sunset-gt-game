export type Tune = 'menu' | 'race' | 'results';

/** Background music. Screens call it, src/audio plays it. Silent until it is written. */
export const music = {
  play(_tune: Tune): void {},
  stop(): void {},
};

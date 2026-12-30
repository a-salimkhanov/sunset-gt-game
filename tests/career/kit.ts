import { SLOTS, stagesOf, type Fitted } from '../../src/career/tune';

/** Every part group at its last stage. */
export const EVERYTHING: Fitted = Object.fromEntries(SLOTS.map((s) => [s, stagesOf(s)]));

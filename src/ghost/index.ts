import type { GhostShelf } from '../net/types';

/** Nothing is recorded yet. */
export const shelf: GhostShelf = {
  unsent: async () => [],
  sent: async () => {},
};

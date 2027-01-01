import type { Online } from './types';

/** No server yet: everybody is a guest. */
export const online: Online = {
  accounts: false,
  me: null,
  board: async () => null,
  ghost: async () => null,
  send: async () => null,
  watch: () => () => {},
};

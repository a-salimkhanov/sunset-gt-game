import { Shelf } from './shelf';

/** The ghosts of this browser. `src/net` asks for it too, so nothing here may ask for `src/net`: see module.ts for the rest. */
export const shelf = new Shelf();

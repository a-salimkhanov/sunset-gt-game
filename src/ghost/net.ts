import { online } from '../net';
import type { Online } from '../net/types';

/** The boards, as the ghosts and the table of times see them. In tests and behind the debug hook a stand-in takes the place of the server. */
export const net: { online: Online } = { online };

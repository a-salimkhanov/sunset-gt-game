import type { TimeRow } from '../net/types';

/** Whom a free drive meets: nobody, the player's own best lap, the best of the table, or one chosen there. */
export const WHO = ['none', 'mine', 'best', 'rival'] as const;
export type Who = (typeof WHO)[number];

/** A row of the table to drive against. */
export type Rival = Pick<TimeRow, 'nickname' | 'car' | 'ghost'> & { track: string };

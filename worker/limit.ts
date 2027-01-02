import { seconds, type Online } from './env';

/** Changes a player can make at once, and seconds until he has one more: a day of driving needs far less than that. */
export const BURST = 60;
const REFILL = 10;

/** Takes one of the player's changes. False when there is none left; that costs no write. */
export async function spend({ DB }: Online, player: string): Promise<boolean> {
  const left = `MIN(${BURST}, changes + (?1 - stamp) / ${REFILL}.0)`;
  const row = await DB.prepare(`UPDATE players SET changes = ${left} - 1, stamp = ?1 WHERE id = ?2 AND ${left} >= 1 RETURNING changes`).bind(seconds(), player).first();
  return !!row;
}

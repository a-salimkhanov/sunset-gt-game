import { NICKNAME, NICKNAME_LENGTH } from './types';

/** A name as it goes on the boards, or null when it may not. What looks the same is written the same: ｆull width, double spaces. */
export function readNickname(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 200) return null;
  const name = raw.normalize('NFKC').trim().replace(/\s+/g, ' ');
  const { length } = [...name];
  // Some letters have no picture at all, like the Hangul fillers: a name of these would be an empty line.
  const blank = /\p{Default_Ignorable_Code_Point}/u.test(name);
  return !blank && length >= NICKNAME_LENGTH.min && length <= NICKNAME_LENGTH.max && NICKNAME.test(name) ? name : null;
}

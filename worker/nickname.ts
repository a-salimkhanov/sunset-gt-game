/**
 * Letters that look like others, small ones and big ones together: who is "Ivan" on a board must not meet an "lvan" with
 * an L, a "Іvаn" in Cyrillic letters or an "I.Van". Each group is read as its first letter.
 */
const GROUPS = [
  'aаα', 'bвьβ', 'cсς', 'dԁđ', 'eеεє', 'hнһη', 'i1lıіӏłι|', 'jј', 'kкκ', 'mмμ', 'nпν', 'o0оοøσ', 'pрρ', 'qԛ', 'rг', 'sѕ', 'tтτ', 'uυ', 'wԝω', 'xхχ', 'yуүγ', 'zζ', '3зε', '6б', 'əә',
];
const TWINS = new Map(GROUPS.flatMap((g) => [...g].map((c) => [c, g[0]] as const)));

/** What two names may not have in common. Marks over and under letters, spaces and dots do not make another name. */
export const nicknameKey = (name: string): string =>
  [...name.normalize('NFKD').toLowerCase().normalize('NFKD').replace(/[\p{M} ._-]/gu, '')].map((c) => TWINS.get(c) ?? c).join('');

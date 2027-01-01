/**
 * What the game and its server say to each other, one file for both sides (`worker/` imports it too).
 *
 * Everything online is optional. Nobody has to sign in, and a copy of the game on a plain static host has no server at
 * all: then `GET /api/me` gives no such answer, and the game shows none of this.
 */

/**
 * Raise it when the physics, a stock car or a track changes, so that old times are no longer fair. The boards start anew and
 * old ghosts are not shown.
 */
export const TIMES_VERSION = 1;

/** Letters and digits of any script, with single spaces, dots, dashes and underscores between them. */
export const NICKNAME = /^[\p{L}\p{N}]+(?:[ ._-][\p{L}\p{N}]+)*$/u;
export const NICKNAME_LENGTH = { min: 2, max: 16 } as const;

/** The most the server takes, bytes. */
export const SAVE_LIMIT = 256 * 1024;
export const GHOST_LIMIT = 96 * 1024;

/** GET /api/me. A server without accounts answers 404. */
export interface MeAnswer {
  accounts: true;
  /** Null for a guest. */
  me: Me | null;
}

export interface Me {
  /** Null until the player has chosen one: until then no lap of his is on a board. */
  nickname: string | null;
}

/** Every refusal carries one. The player reads the game's own words for it, never the server's. */
export type Refusal = 'signed-out' | 'nickname-taken' | 'nickname-bad' | 'too-big' | 'bad' | 'too-often' | 'conflict';

// ------------------------------------------------------------------ the save

/** Progress: what moves with the player. Settings, keys, language and sound belong to the device and stay there. */
export type Progress = Record<string, unknown>;

/** GET /api/save (204 when there is none) and the answer to PUT. */
export interface CloudSave {
  /** Grows by one with every PUT. */
  revision: number;
  /** ISO 8601, by the clock of the server. */
  saved: string;
  data: Progress;
}

/**
 * PUT /api/save. `base` is the revision this device had last, 0 for none. If the server has another one meanwhile, it
 * changes nothing and answers 409 with its own `CloudSave`.
 */
export interface SavePut {
  base: number;
  data: Progress;
}

// ------------------------------------------------------------------ the boards

/** One lap on a board: the best of a player with a stock car on a track. */
export interface TimeRow {
  /** 1 is the fastest. Equal times share a place. */
  place: number;
  nickname: string;
  /** Id in CARS. */
  car: string;
  ms: number;
  /** ISO 8601. */
  when: string;
  /** For GET /api/ghosts/:id. */
  ghost: string;
  /** True for the player who asks. */
  mine: boolean;
}

/** GET /api/times?track=…&car=…: without `car` the best lap of every player with any stock car. */
export interface Board {
  track: string;
  car: string | null;
  top: TimeRow[];
  /** The player's own row when it is not in `top`. */
  mine: TimeRow | null;
  /** Players on this board. */
  players: number;
}

/**
 * PUT /api/times/:track/:car with a ghost file (src/ghost/file.ts) as the body: the time is read from the file, so a lap
 * and its ghost never part. A slower lap than the one on the board changes nothing.
 */
export interface TimeAnswer {
  better: boolean;
  place: number;
  ms: number;
}

// ------------------------------------------------------------------ inside the game

/**
 * What the rest of the game may ask of `src/net`. The boards and the ghosts know only this, so they can be built and
 * tested with a stand-in. Nothing here throws: null is "no answer now", and the game goes on.
 */
export interface Online {
  /** False on a host without a server, and until the first answer. */
  readonly accounts: boolean;
  readonly me: Me | null;
  board(track: string, car: string | null): Promise<Board | null>;
  ghost(id: string): Promise<Uint8Array | null>;
  /** Sends a lap. Null when nobody is signed in or there is no connection: `GhostShelf.unsent` keeps it for later. */
  send(track: string, car: string, file: Uint8Array): Promise<TimeAnswer | null>;
  /** Called after every change of `accounts` or `me`. Returns the way to stop it. */
  watch(fn: () => void): () => void;
}

/** The player's own best ghosts in this browser, kept by `src/ghost`. After a sign-in `src/net` sends what is still unsent. */
export interface GhostShelf {
  unsent(): Promise<{ track: string; car: string; file: Uint8Array }[]>;
  sent(track: string, car: string, file: Uint8Array): Promise<void>;
}

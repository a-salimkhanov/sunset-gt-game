-- Accounts, saves in the cloud, and the boards of lap times. Times in `expires` and `stamp` are seconds since 1970.

CREATE TABLE players (
  id TEXT PRIMARY KEY,
  -- The number Google knows the player by (`sub`). The name, the mail and the picture never get here.
  google TEXT NOT NULL UNIQUE,
  nickname TEXT,
  -- What two names may not share, see nickname.ts.
  nickname_key TEXT UNIQUE,
  -- How many changes the player may still make, and when that was counted: see limit.ts.
  changes REAL NOT NULL,
  stamp INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE sessions (
  -- SHA-256 of the token in the cookie: whoever reads this table cannot sign in with it.
  hash TEXT PRIMARY KEY,
  player TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX sessions_player ON sessions (player);
CREATE INDEX sessions_expires ON sessions (expires);

CREATE TABLE saves (
  player TEXT PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  saved TEXT NOT NULL,
  data TEXT NOT NULL
);

-- The best lap of a player with each car on each track.
CREATE TABLE laps (
  player TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  -- TIMES_VERSION
  version INTEGER NOT NULL,
  track TEXT NOT NULL,
  car TEXT NOT NULL,
  ms INTEGER NOT NULL,
  driven TEXT NOT NULL,
  ghost TEXT NOT NULL,
  -- 1 on the fastest of the player's cars there: the board of all cars shows these.
  best INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (player, version, track, car)
) WITHOUT ROWID;
CREATE INDEX laps_car ON laps (version, track, car, ms, driven);
CREATE INDEX laps_any ON laps (version, track, ms, driven) WHERE best = 1;

-- Apart from the laps, so that a board never reads a file.
CREATE TABLE ghosts (
  id TEXT PRIMARY KEY,
  player TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
  file BLOB NOT NULL
);
CREATE INDEX ghosts_player ON ghosts (player);

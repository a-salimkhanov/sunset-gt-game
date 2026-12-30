import { makeRng } from '../core/math';

/**
 * The music as notes: own chords, own melodies. No sound in here, src/audio/band.ts plays it.
 * A tune is an endless row of short sections. Themes are written out, solos are made up
 * from the section number, so two rounds of the same tune never sound quite the same.
 */
export type Tune = 'menu' | 'race' | 'results';
export type Instrument = 'keys' | 'vibes' | 'guitar' | 'lead' | 'pad' | 'bass' | 'slap' | Drum;
export type Drum = 'kick' | 'thump' | 'snare' | 'rim' | 'hat' | 'open' | 'shaker' | 'ride' | 'crash';

export interface Note {
  by: Instrument;
  /** Seconds from the start of the section. */
  at: number;
  len: number;
  /** MIDI number; 0 for drums. */
  midi: number;
  /** 0..1 */
  vel: number;
}

export interface Section {
  name: string;
  /** Seconds until the next section starts; notes may ring on. */
  seconds: number;
  notes: Note[];
  /** The tune ends here. */
  last: boolean;
}

export interface Chord {
  name: string;
  /** Pitch class of the bass. */
  root: number;
  /** Four notes above the bass, as pitch classes. */
  tones: number[];
  /** Notes that sound right over it, held or on a beat. */
  scale: number[];
  /** Grid steps from the start of the section. */
  at: number;
  len: number;
}

/** Four notes for the keys, then everything that may be held over the chord; both from the root. */
const QUALITY: Record<string, [tones: number[], scale: number[]]> = {
  maj9: [[4, 7, 11, 2], [0, 2, 4, 6, 7, 9, 11]],
  m9: [[3, 7, 10, 2], [0, 2, 3, 5, 7, 10]],
  m7: [[3, 7, 10, 5], [0, 3, 5, 7, 10]],
  '13': [[4, 10, 2, 9], [0, 2, 4, 7, 9, 10]],
  '13sus': [[5, 10, 2, 9], [0, 2, 5, 7, 9, 10]],
  '7b13': [[4, 10, 0, 8], [0, 1, 4, 7, 8, 10]],
  '7b9': [[4, 10, 1, 7], [0, 1, 4, 7, 10]],
  '7#9': [[4, 10, 3, 7], [0, 3, 4, 7, 10]],
  '69': [[4, 9, 2, 7], [0, 2, 4, 7, 9]],
};

const LETTERS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const pitchClass = (s: string): number => (LETTERS[s[0]] + (s[1] === 'b' ? 11 : s[1] === '#' ? 1 : 0)) % 12;

/** "Eb4" to a MIDI number. */
export function midiOf(name: string): number {
  const m = /^([A-G])([b#]?)(\d)$/.exec(name);
  if (!m) throw new Error(`Not a note: ${name}`);
  return LETTERS[m[1]] + (m[2] === 'b' ? -1 : m[2] === '#' ? 1 : 0) + 12 * (Number(m[3]) + 1);
}

/** Bars split by "|", chords within a bar by spaces: they share it equally. */
export function readChords(text: string, perBar: number): Chord[] {
  return text.split('|').flatMap((bar, b) => {
    const names = bar.trim().split(/\s+/), len = perBar / names.length;
    return names.map((name, i) => {
      const m = /^([A-G][b#]?)(.+)$/.exec(name), q = m && QUALITY[m[2]];
      if (!q) throw new Error(`Not a chord: ${name}`);
      const root = pitchClass(m[1]), up = (v: number): number => (root + v) % 12;
      return { name, root, tones: q[0].map(up), scale: q[1].map(up), at: b * perBar + i * len, len };
    });
  });
}

export interface Melodic {
  at: number;
  len: number;
  midi: number;
}

/** "G4.3 -.1 Bb4.4 | ..." : note, dot, length in grid steps; "-" is a rest. Every bar must add up. */
export function readMelody(text: string, perBar: number): Melodic[] {
  const out: Melodic[] = [];
  text.split('|').forEach((bar, b) => {
    let at = 0;
    for (const word of bar.trim().split(/\s+/)) {
      const [name, len] = word.split('.');
      if (name !== '-') out.push({ at: b * perBar + at, len: Number(len), midi: midiOf(name) });
      at += Number(len);
    }
    if (at !== perBar) throw new Error(`Bar ${b + 1} has ${at} steps instead of ${perBar}: ${bar}`);
  });
  return out;
}

interface Part {
  chords: string;
  /** Theme; a part without one leaves the room to the rhythm or to a solo. */
  melody?: string;
}

interface Style {
  bpm: number;
  /** Grid steps in a bar of four beats. */
  perBar: number;
  parts: Record<string, Part>;
  /** Sections in order: "part", "part+instrument" for a solo, "part-" for a quiet one. */
  opening: string[];
  round: string[];
  theme: Instrument;
}

export const STYLES: Record<Tune, Style> = {
  // A showroom on a slow afternoon: soft bossa, electric piano and vibraphone.
  menu: {
    bpm: 100,
    perBar: 8,
    theme: 'vibes',
    opening: ['in-'],
    round: ['a', 'b', 'bridge', 'b', 'turn+guitar', 'turn+vibes', 'bridge', 'b', 'turn-'],
    parts: {
      in: { chords: 'Ebmaj9 | Dbmaj9 | Ebmaj9 | Bb13sus' },
      a: {
        chords: 'Ebmaj9 | Dbmaj9 | Cm9 | Abmaj9 | Fm9 | Gm7 | Abmaj9 | Bb13sus',
        melody: `-.2 G4.1 Bb4.1 D5.3 C5.1 | C5.2 Ab4.1 F4.4 -.1 | -.2 G4.1 Bb4.1 D5.2 Eb5.2 | C5.5 -.1 Bb4.1 C5.1 |
          Eb5.3 C5.1 Ab4.2 G4.2 | F4.2 G4.1 Bb4.3 D5.2 | C5.3 D5.1 Eb5.2 G5.2 | F5.5 -.3`,
      },
      b: {
        chords: 'Ebmaj9 | Dbmaj9 | Cm9 | Abmaj9 | Fm9 | Gm7 | Abmaj9 | Bb13sus',
        melody: `-.2 G4.1 Bb4.1 D5.2 F5.2 | Eb5.3 C5.1 Ab4.4 | -.1 G4.1 Bb4.1 D5.1 Eb5.2 D5.2 | C5.3 Eb5.1 G4.3 -.1 |
          Ab4.2 C5.1 Eb5.3 F5.1 Eb5.1 | D5.3 Bb4.1 F4.2 G4.2 | Bb4.2 C5.2 Eb5.1 D5.3 | C5.2 Bb4.4 -.2`,
      },
      bridge: {
        chords: 'Bmaj9 | Bmaj9 | Bbm9 | Eb13 | Abmaj9 | Abm9 Db13 | Gm9 C7b13 | Fm9 Bb13sus',
        melody: `Bb4.3 Db5.1 Eb5.4 | Db5.2 Bb4.2 Gb4.3 -.1 | -.1 F4.1 Ab4.1 C5.1 Db5.2 C5.2 | Bb4.3 C5.1 G4.3 -.1 |
          -.1 Ab4.1 C5.1 Eb5.1 G5.4 | Gb5.2 Eb5.2 F5.2 Eb5.2 | D5.2 Bb4.2 Ab4.2 G4.2 | Ab4.2 C5.2 Bb4.3 -.1`,
      },
      turn: { chords: 'Cm9 | F13 | Cm9 | F13 | Abmaj9 | Gm7 | Fm9 | Bb13sus' },
    },
  },
  // Quick jazz-funk that leaves room for the engines.
  race: {
    bpm: 126,
    perBar: 16,
    theme: 'lead',
    opening: ['in-'],
    round: ['a', 'a', 'lift', 'run+keys', 'a', 'lift', 'run+lead', 'run-'],
    parts: {
      in: { chords: 'Em9 | Em9 | A13 | A13' },
      a: {
        chords: 'Em9 | Em9 | A13 | A13 | Cmaj9 | D13sus | Em9 | B7#9',
        melody: `-.2 B4.2 D5.1 E5.3 -.2 D5.2 B4.4 | A4.2 B4.4 G4.2 E4.6 -.2 | -.2 C#5.2 E5.1 F#5.3 -.2 E5.2 C#5.4 | B4.2 C#5.4 A4.2 G4.6 -.2 |
          E5.3 D5.3 B4.4 G4.2 B4.4 | C5.3 B4.3 A4.4 D5.6 | B4.3 D5.3 F#5.4 E5.6 | D5.3 B4.3 A4.2 F#4.6 -.2`,
      },
      lift: {
        chords: 'Cmaj9 | Cmaj9 | Bm9 | Bm9 | Am9 | Am9 | B13sus | B7b9',
        melody: `G5.6 E5.2 D5.8 | B4.4 D5.4 E5.6 -.2 | F#5.6 D5.2 C#5.8 | A4.4 C#5.4 D5.6 -.2 |
          E5.6 C5.2 B4.8 | G4.4 B4.4 C5.4 E5.4 | F#5.6 E5.2 C#5.4 B4.4 | D#5.8 F#5.6 -.2`,
      },
      run: { chords: 'Em9 | Em9 | Gmaj9 | A13 | Em9 | Em9 | Cmaj9 | D13sus' },
    },
  },
  // Five bars for the table of results, played once.
  results: {
    bpm: 96,
    perBar: 8,
    theme: 'vibes',
    opening: ['end'],
    round: [],
    parts: {
      end: {
        chords: 'Bbmaj9 C13sus | Am9 Dm9 | Gm9 C13sus | F69 | F69',
        melody: 'F4.1 Bb4.1 D5.2 C5.1 D5.1 F5.2 | E5.3 C5.1 F5.3 E5.1 | D5.2 F5.2 G5.3 A5.1 | A5.4 G5.1 C5.3 | F5.8',
      },
    },
  },
};

/** Close voicings between E3 and A4 that move as little as possible from chord to chord. */
export function voicings(chords: readonly Chord[]): number[][] {
  let last = [55, 58, 62, 65];
  return chords.map(({ tones }) => {
    let best = last, least = Infinity;
    for (let low = 52; low < 64; low++) {
      if (!tones.includes(low % 12)) continue;
      const notes = tones.map((t) => low + ((t - (low % 12) + 12) % 12)).sort((a, b) => a - b);
      if (notes[3] > 69) continue;
      const move = notes.reduce((s, n, i) => s + Math.abs(n - last[i]), 0);
      if (move < least) [best, least] = [notes, move];
    }
    return (last = best);
  });
}

/** Rhythms of a solo over two bars, in beats: start and length. */
const LICKS: [at: number, len: number][][] = [
  [[0.5, 0.5], [1, 0.5], [1.5, 1], [3, 0.5], [3.5, 1.5], [5.5, 0.5], [6, 1.5]],
  [[1, 0.5], [1.5, 0.5], [2, 0.5], [2.5, 1.5], [4.5, 0.5], [5, 1], [6, 1]],
  [[0, 1.5], [1.5, 0.5], [2, 1], [4.5, 0.5], [5, 0.5], [5.5, 0.5], [6, 1.5]],
  [[1.5, 0.5], [2, 1.5], [3.5, 0.5], [4, 2]],
  [[0.5, 0.5], [1, 0.5], [1.5, 0.5], [2, 0.5], [2.5, 0.5], [3, 1], [5, 0.5], [5.5, 2]],
];

/** A line that walks along the scale and lands on chord notes where it counts. */
export function solo(chords: readonly Chord[], perBar: number, rng: () => number, low: number, high: number): Melodic[] {
  const out: Melodic[] = [], beat = perBar / 4, end = chords.at(-1)!.at + chords.at(-1)!.len;
  let at = Math.round((low + high) / 2), way = rng() < 0.5 ? 1 : -1, lick = -1;
  for (let from = 0; from < end; from += perBar * 2) {
    lick = (lick + 1 + Math.floor(rng() * (LICKS.length - 1))) % LICKS.length;
    for (const [a, len] of LICKS[lick]) {
      const t = from + a * beat, chord = chords.findLast((c) => c.at <= t)!;
      const strong = a % 1 === 0 || len >= 1, allowed = strong ? chord.tones : chord.scale;
      if (at > high - 4) way = -1;
      else if (at < low + 4) way = 1;
      else if (rng() < 0.28) way = -way;
      // The next allowed note in the direction of travel; now and then a leap over one.
      let next = at + way;
      while (!allowed.includes(((next % 12) + 12) % 12)) next += way;
      if (rng() < 0.18) {
        let far = next + way;
        while (!allowed.includes(((far % 12) + 12) % 12)) far += way;
        if (far >= low && far <= high) next = far;
      }
      at = next;
      out.push({ at: t, len: len * beat, midi: at });
    }
  }
  return out;
}

/** Name of section `i` in the order of play. */
export function sectionName(tune: Tune, i: number): string | null {
  const { opening, round } = STYLES[tune];
  return i < opening.length ? opening[i] : round.length ? round[(i - opening.length) % round.length] : null;
}

/** Writes section `i` of a tune down as notes. */
export function compose(tune: Tune, i: number): Section {
  const style = STYLES[tune], name = sectionName(tune, i);
  if (!name) throw new Error(`${tune} has no section ${i}`);
  const [key, soloist] = name.replace(/-$/, '').split('+') as [string, Instrument?], quiet = name.endsWith('-');
  const { perBar } = style, part = style.parts[key], step = 240 / style.bpm / perBar;
  const chords = readChords(part.chords, perBar), bars = part.chords.split('|').length;
  const rng = makeRng(7919 * (i + 1) + tune.length), notes: Note[] = [];
  const add = (by: Instrument, at: number, len: number, midi: number, vel: number): void => {
    // Nobody plays exactly on the grid or twice equally loud.
    const late = by === 'pad' ? 0 : rng() * 0.008;
    notes.push({ by, at: at * step + late, len: len * step, midi, vel: Math.min(1, vel * (0.92 + rng() * 0.16)) });
  };

  if (part.melody) for (const m of readMelody(part.melody, perBar)) add(style.theme, m.at, m.len, m.midi, m.at % (perBar / 4) ? 0.66 : 0.78);
  // A solo on the keys stays above the chords.
  if (soloist) for (const m of solo(chords, perBar, rng, soloist === 'guitar' ? 60 : 65, soloist === 'guitar' ? 77 : 81)) add(soloist, m.at, m.len, m.midi, m.at % (perBar / 4) ? 0.6 : 0.74);

  const hands = voicings(chords), next = (c: number): number => chords[(c + 1) % chords.length].root;
  const low = (pc: number, from: number): number => from + ((pc - (from % 12) + 12) % 12);
  if (tune === 'menu') bossa();
  else if (tune === 'race') funk();
  else finale();
  return { name, seconds: bars * perBar * step, notes: notes.sort((a, b) => a.at - b.at), last: !sectionName(tune, i + 1) };

  function bossa(): void {
    chords.forEach((c, k) => {
      const root = low(c.root, 31), fifth = root + 7 > 45 ? root - 5 : root + 7;
      for (const n of hands[k]) add('pad', c.at, c.len, n, quiet ? 0.5 : 0.36);
      const strum = (at: number, len: number, v: number): void => hands[k].forEach((n, j) => add('keys', c.at + at + j * 0.03, len, n, v));
      // Approach the next root by a semitone from whichever side is nearer.
      const goal = low(next(k), 31), lead = goal > root ? goal - 1 : goal + 1;
      add('bass', c.at, 2.8, root, 0.8);
      if (c.len === 8) {
        if ((c.at / 8) % 2) (strum(1, 2, 0.5), strum(4, 2.5, 0.6), strum(7, 1, 0.42));
        else (strum(0, 2.6, 0.62), strum(3, 1, 0.42), strum(6, 1.8, 0.52));
        add('bass', c.at + 3, 1, fifth, 0.55);
        add('bass', c.at + 4, 2.8, fifth, 0.7);
        add('bass', c.at + 7, 0.9, lead, 0.5);
      } else {
        strum(0, 2.4, 0.58);
        strum(3, 0.9, 0.42);
        add('bass', c.at + 3, 0.9, lead, 0.55);
      }
    });
    for (let b = 0; b < bars; b++) {
      const t = b * 8;
      for (let e = 0; e < 8; e++) for (const half of [0, 0.5]) add('shaker', t + e + half, 0.5, 0, (half ? 0.22 : e % 2 ? 0.52 : 0.36) * (quiet ? 0.7 : 1));
      add('thump', t, 1, 0, 0.6);
      add('thump', t + 3, 1, 0, 0.32);
      add('thump', t + 4, 1, 0, 0.5);
      if (quiet) continue;
      add('thump', t + 7, 1, 0, 0.3);
      for (const e of b % 2 ? [2, 5] : [0, 3, 6]) add('rim', t + e, 1, 0, 0.5);
      if (soloist) for (const [e, v] of [[0, 0.4], [2, 0.5], [3, 0.3], [4, 0.4], [6, 0.5], [7, 0.3]]) add('ride', t + e, 2, 0, v);
    }
  }

  function funk(): void {
    chords.forEach((c, k) => {
      const root = low(c.root, 28), t = c.at, odd = (t / 16) % 2;
      const seventh = root + (c.name.includes('maj') ? 9 : 10), goal = low(next(k), 28), lead = goal > root ? goal - 1 : goal + 1;
      const line: [number, number, number, number][] = odd
        ? [[0, 2, root, 0.9], [3, 1, root, 0.6], [6, 2, root + 12, 0.8], [8, 1, root, 0.7], [10, 2, seventh, 0.75], [12, 1, root + 7, 0.7], [14, 1, lead, 0.6], [15, 1, lead, 0.5]]
        : [[0, 3, root, 0.95], [3, 1, root + 12, 0.7], [6, 1, root, 0.6], [7, 1, root, 0.5], [8, 2, root + 7, 0.75], [11, 1, seventh, 0.7], [12, 2, root + 12, 0.75], [15, 1, root, 0.5]];
      for (const [at, len, n, v] of line) add('slap', t + at, len * 0.85, n, v);
      for (const n of hands[k]) {
        add('pad', t, c.len, n, quiet ? 0.42 : 0.3);
        for (const [at, len, v] of odd ? [[2, 1.4, 0.55], [7, 1, 0.42], [10, 2.4, 0.6]] : [[0, 2, 0.6], [6, 1, 0.45], [11, 1.4, 0.55]]) add('keys', t + at, len, n, v * (soloist === 'keys' ? 0.75 : 1));
      }
    });
    for (let b = 0; b < bars; b++) {
      const t = b * 16, fill = b === bars - 1;
      for (const [e, v] of b % 2 ? [[0, 0.9], [3, 0.5], [10, 0.8]] : [[0, 0.95], [6, 0.6], [10, 0.75]]) add('kick', t + e, 1, 0, v);
      for (let e = 0; e < 16; e++) if (!(e === 14 && b % 2)) add('hat', t + e, 1, 0, e % 4 === 2 ? 0.62 : e % 2 ? 0.2 : 0.4);
      if (b % 2) add('open', t + 14, 2, 0, 0.42);
      if (quiet && !fill) continue;
      add('snare', t + 4, 1, 0, 0.8);
      if (fill) for (const [e, v] of [[10, 0.35], [12, 0.8], [13, 0.4], [14, 0.6], [15, 0.7]]) add('snare', t + e, 1, 0, v);
      else for (const [e, v] of [[7, 0.18], [9, 0.22], [12, 0.8], [15, 0.16]]) add('snare', t + e, 1, 0, v);
    }
    if (!quiet) add('crash', 0, 8, 0, 0.45);
  }

  function finale(): void {
    chords.forEach((c, k) => {
      const root = low(c.root, 31), home = c.at >= 24;
      if (c.at >= 32) return;
      const len = home ? 16 : c.len;
      add('bass', c.at, home ? 12 : 3, root, 0.85);
      if (!home) add('bass', c.at + 3, 0.9, root + 7 > 45 ? root - 5 : root + 7, 0.55);
      hands[k].forEach((n, j) => {
        add('pad', c.at, len, n, 0.6);
        add('keys', c.at + j * (home ? 0.12 : 0.04), len * 0.9, n, 0.62);
        if (!home) add('keys', c.at + 3, 0.9, n, 0.4);
      });
    });
    for (let e = 0; e < 24; e++) add('ride', e, 2, 0, e % 2 ? 0.3 : 0.45);
    for (let b = 0; b < 3; b++) (add('thump', b * 8, 1, 0, 0.7), add('thump', b * 8 + 4, 1, 0, 0.55), add('rim', b * 8 + 2, 1, 0, 0.4), add('rim', b * 8 + 6, 1, 0, 0.45));
    add('crash', 24, 8, 0, 0.5);
    add('thump', 24, 1, 0, 0.8);
  }
}

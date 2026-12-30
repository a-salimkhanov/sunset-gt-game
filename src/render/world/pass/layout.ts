import type { Track } from '../../../track/track';
import { within, type Range, type Roadside, type Stretch } from '../roadside';

/**
 * What stands where on Amber Pass. Every part of the lap has one thing the driver can
 * recognise it by. Distances are metres of lap distance; `side` is +1 left, -1 right.
 *
 *   3900..450   start straight: grandstand, paddock, flags, walls with adverts
 *   600..780    first corner: tyre wall, boards, marshals
 *   790..880    farm: barn and hay bales
 *   1215        footbridge over the climb
 *   1400..1620  hairpin: spectators on the bank, tents, tyre wall
 *   1650..1900  crest: open plateau, radio mast
 *   1905..2085  corner after the crest: paved run-off, dragon's teeth on the road
 *   2290..2560  tunnel
 *   2570..2900  downhill into the sun: lake, village on the headland, damp road
 *   2960..3200  autumn grove with the lake on the right
 *   3215..3330  campsite by the water
 *   3540..3700  poplar avenue
 */
/** No rock face and hardly any trees beside the road: a view, or a line of sight through a corner. */
export const OPEN: Stretch[] = [
  { from: 3860, to: 520, side: -1 },
  { from: 3860, to: 520, side: 1 },
  { from: 585, to: 730, side: -1 },
  { from: 775, to: 885, side: -1 },
  { from: 1395, to: 1600, side: -1 },
  { from: 1470, to: 1560, side: 1 },
  { from: 1640, to: 1890, side: 1 },
  { from: 1880, to: 2110, side: -1 },
  { from: 2600, to: 3720, side: -1 },
];

/** The land falls away to the lake here, so that the village shows over the rail. */
export const LAKE_VIEW: Stretch = { from: 2790, to: 3190, side: -1 };

/** Flat ground for buildings: `near`..`far` metres behind the verge. Also free of trees and rocks. */
export interface Pad extends Stretch {
  near: number;
  far: number;
}

export const PADS: Record<'stand' | 'paddock' | 'farm' | 'bank' | 'camp', Pad> = {
  stand: { from: 3985, to: 95, side: -1, near: 0, far: 26 },
  paddock: { from: 3950, to: 70, side: 1, near: 0, far: 30 },
  farm: { from: 800, to: 862, side: -1, near: 4, far: 34 },
  bank: { from: 1470, to: 1570, side: -1, near: 0, far: 22 },
  camp: { from: 3225, to: 3322, side: -1, near: 1, far: 30 },
};

const TYRES: Stretch[] = [
  { from: 632, to: 760, side: -1 },
  { from: 1080, to: 1170, side: -1 },
  { from: 1478, to: 1572, side: -1 },
  { from: 1985, to: 2098, side: 1 },
  { from: 3000, to: 3120, side: -1 },
  { from: 3258, to: 3330, side: 1 },
  { from: 3452, to: 3530, side: -1 },
  { from: 3752, to: 3840, side: -1 },
];

/** On the right-hand side unless the corner hides it. */
const SIGNS: Roadside['signs'] = [
  { s: 480, side: 1, sign: '150' }, { s: 530, side: 1, sign: '100' }, { s: 580, side: 1, sign: '50' },
  { s: 890, side: -1, sign: 'bends' },
  { s: 1330, side: -1, sign: 'hairpin' },
  { s: 1340, side: 1, sign: '100' }, { s: 1390, side: 1, sign: '50' },
  { s: 1700, side: -1, sign: 'crest' },
  { s: 1790, side: 1, sign: '150' }, { s: 1840, side: 1, sign: '100' }, { s: 1890, side: 1, sign: '50' },
  { s: 1845, side: -1, sign: 'right' },
  { s: 2215, side: -1, sign: 'tunnel' },
  { s: 2790, side: -1, sign: 'left' },
  { s: 2830, side: 1, sign: '100' }, { s: 2880, side: 1, sign: '50' },
  { s: 3160, side: 1, sign: 'right' },
  { s: 3370, side: -1, sign: 'left' },
  { s: 3650, side: -1, sign: 'left' },
];

const ADVERTS: Roadside['adverts'] = [
  { s: 180, side: 1, count: 4 },
  { s: 300, side: -1, count: 3 },
  { s: 668, side: -1, count: 6 },
  { s: 1030, side: 1, count: 2 },
  { s: 1380, side: 1, count: 3 },
  { s: 1610, side: -1, count: 2 },
  { s: 1880, side: 1, count: 2 },
  { s: 2030, side: 1, count: 6 },
  { s: 2620, side: 1, count: 3 },
  { s: 3295, side: 1, count: 3 },
  { s: 3795, side: -1, count: 5 },
  { s: 3890, side: 1, count: 3 },
];

const MARSHALS: Roadside['marshals'] = [
  { s: 590, side: 1 }, { s: 1015, side: -1 }, { s: 1435, side: -1 }, { s: 1935, side: 1 }, { s: 2205, side: 1 }, { s: 2905, side: -1 }, { s: 3205, side: 1 }, { s: 3710, side: 1 },
];

/** Tall narrow trees at a fixed step on both sides. */
export const AVENUE = { from: 3545, to: 3705, step: 11 };

const DAMP: Roadside['damp'] = [
  { from: 960, to: 1060, amount: 0.3 },
  { from: 1560, to: 1650, amount: 0.34 },
  { from: 2200, to: 2570, amount: 0.34 },
  { from: 2570, to: 2960, amount: 0.42 },
  { from: 3400, to: 3560, amount: 0.3 },
];

/** The mountain part of the lap is a public road. */
const PUBLIC_ROAD: Range = { from: 830, to: 2240 };
/** Before the corner after the crest. */
const TEETH: Range = { from: 1868, to: 1938 };

export const ROADSIDE: Roadside = {
  // Concrete stands where the pit wall would be; steel rails everywhere else.
  fence: (track, s) => (track.wrap(s + 190) < 420 ? 'wall' : 'rail'),
  tyres: TYRES,
  signs: SIGNS,
  adverts: ADVERTS,
  marshals: MARSHALS,
  damp: DAMP,
  // A few polished patches remain wherever it is not damp.
  dampBase: 0.1,
  centreLine: [PUBLIC_ROAD],
  teeth: [TEETH],
};

/** World coordinates. The headland is raised out of the lake; the village sits on it. */
export const VILLAGE = { x: -905, z: -560, radius: 150, height: 21 };
export const TURBINES: { x: number; z: number; size: number }[] = [
  { x: -235, z: -30, size: 58 },
  { x: -170, z: 45, size: 52 },
  { x: -285, z: 65, size: 55 },
];
export const MAST = { s: 1765, side: 1 as const, back: 34 };
export const FOOTBRIDGE = 1215;

/** How open the view beside the road should be, 0..1. */
export const openAt = (track: Track, s: number, side: number): number => OPEN.reduce((v, o) => (o.side === side ? Math.max(v, within(track, s, o)) : v), 0);

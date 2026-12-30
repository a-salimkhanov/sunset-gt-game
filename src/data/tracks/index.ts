import type { TrackData } from '../../track/types';
import amberPass from './amber-pass.json';
import birchHollow from './birch-hollow.json';
import neonBay from './neon-bay.json';

/** The first one is the home track: licences, the town map and the light in the showroom belong to it. */
export const TRACKS: readonly TrackData[] = [amberPass as TrackData, neonBay as TrackData, birchHollow as TrackData];
export const HOME_TRACK = TRACKS[0].id;

export const trackById = (id: string): TrackData => {
  const t = TRACKS.find((d) => d.id === id);
  if (!t) throw new Error(`Unknown track "${id}"`);
  return t;
};

import type { TrackData } from '../../track/types';
import amberPass from './amber-pass.json';

export const TRACKS: readonly TrackData[] = [amberPass as TrackData];

export const trackById = (id: string): TrackData => {
  const t = TRACKS.find((d) => d.id === id);
  if (!t) throw new Error(`Unknown track "${id}"`);
  return t;
};

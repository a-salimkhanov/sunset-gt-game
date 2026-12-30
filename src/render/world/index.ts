import type { WebGLRenderer } from 'three';
import type { RacingLine } from '../../track/line';
import type { Track } from '../../track/track';
import { buildCity } from './city';
import { patchShaders } from './materials';
import { buildPass } from './pass';
import type { WorldBuilder, WorldView } from './stage';

export type { WorldView } from './stage';

/** What stands around each track. */
const WORLDS: Record<string, WorldBuilder> = {
  'amber-pass': buildPass,
  'neon-bay': buildCity,
  // A draft: the pass stands in until the dirt track has a world of its own.
  'birch-hollow': buildPass,
};

/** Builds what stands around a track. It stays out of sight until `enter`. */
export function buildWorld(track: Track, line: RacingLine, renderer: WebGLRenderer): WorldView {
  const build = WORLDS[track.data.id];
  if (!build) throw new Error(`No world for track "${track.data.id}"`);
  patchShaders();
  return build(track, line, renderer);
}

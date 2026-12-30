import { Color, DirectionalLight, Fog, Group, HemisphereLight, MeshLambertMaterial, Scene, Vector3, type PerspectiveCamera, type WebGLRenderer } from 'three';
import type { RacingLine } from '../../track/line';
import type { Track } from '../../track/track';
import { buildRoad } from './road';

/** Everything static around the cars, plus the light. */
export interface WorldView {
  readonly group: Group;
  /** Unit vector towards the sun. */
  readonly sunDir: Vector3;
  /** Call every frame with the point the shadows should be sharp around. */
  update(focus: Vector3, camera: PerspectiveCamera, dt: number): void;
  /** 0..1 light level at a lap distance: 1 outside, low inside tunnels. */
  lightAt(s: number): number;
}

export function buildWorld(scene: Scene, track: Track, line: RacingLine, _renderer: WebGLRenderer): WorldView {
  const group = new Group();
  scene.background = new Color('#9aa0a8');
  scene.fog = new Fog('#9aa0a8', 120, 900);
  const az = (track.data.sun.azimuth * Math.PI) / 180, el = (track.data.sun.elevation * Math.PI) / 180;
  const sunDir = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  const sun = new DirectionalLight('#ffffff', 2);
  sun.position.copy(sunDir).multiplyScalar(100);
  group.add(sun, new HemisphereLight('#dfe6f0', '#556', 1.6));
  const gray = (c: string): MeshLambertMaterial => new MeshLambertMaterial({ color: c, vertexColors: true });
  group.add(buildRoad(track, line, { asphalt: gray('#6a6a6e'), kerb: gray('#d05040'), verge: gray('#7c8a70') }, () => ({ sun: 1, ambient: 1 })));
  scene.add(group);
  return { group, sunDir, update() {}, lightAt: () => 1 };
}

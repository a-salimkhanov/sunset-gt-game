import {
  AdditiveBlending, BufferAttribute, BufferGeometry, CircleGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, ShaderMaterial, UniformsLib, UniformsUtils, Vector3,
  type Texture,
} from 'three';
import { makeRng } from '../../../core/math';
import { makeFrame, type Track } from '../../../track/track';
import { halo, haloGeometry, type Halo } from '../halo';
import { VILLAGE } from './layout';
import { AIR, TIME, withBakedSun } from '../materials';
import { Solid, type SunAt } from '../props';
import { WATER_Y, type Terrain } from './terrain';

/**
 * The lake: one flat disc that mirrors the baked sky and glitters towards the sun. Drawn
 * after the land, so only visible water is shaded.
 */
function lake(sky: Texture, ripples: Texture, sunDir: Vector3): Mesh {
  const material = new ShaderMaterial({
    fog: true,
    uniforms: UniformsUtils.merge([UniformsLib.fog, { sunDir: { value: sunDir.clone() } }]),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      varying vec3 vWorld;
      void main() {
        vec4 world = modelMatrix * vec4( position, 1.0 );
        vWorld = world.xyz;
        vec4 mvPosition = viewMatrix * world;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      uniform samplerCube sky;
      uniform sampler2D ripples;
      uniform float time;
      uniform vec3 sunDir;
      varying vec3 vWorld;
      void main() {
        vec3 view = vWorld - cameraPosition;
        float dist = length( view );
        view /= dist;
        vec2 p = vWorld.xz;
        float a = texture2D( ripples, p / 61.0 + vec2( time * 0.011, time * 0.004 ) ).g;
        float b = texture2D( ripples, p.yx / 23.0 - vec2( time * 0.017, time * 0.009 ) ).g;
        vec2 slope = vec2( a - 0.5, b - 0.5 );
        // Far waves are smaller than a pixel: calm the mirror, widen the sun path instead.
        float calm = 1.0 / ( 1.0 + dist * 0.0045 );
        vec3 n = normalize( vec3( slope.x * 0.16 * calm, 1.0, slope.y * 0.16 * calm ) );
        vec3 r = reflect( view, n );
        r.y = abs( r.y ) + 0.012;
        float fresnel = 0.04 + 0.96 * pow( 1.0 - max( dot( - view, n ), 0.0 ), 5.0 );
        vec3 col = mix( vec3( 0.028, 0.045, 0.075 ), textureCube( sky, r ).rgb, 0.18 + 0.72 * fresnel );
        // Glitter: ripples steep enough to throw the sun at the eye.
        vec3 g = normalize( vec3( slope.x * 0.85, 1.0, slope.y * 0.85 ) );
        float s = max( dot( reflect( view, g ), sunDir ), 0.0 );
        float path = max( dot( normalize( r.xz ), normalize( sunDir.xz ) ), 0.0 );
        col += vec3( 9.0, 4.4, 1.4 ) * pow( s, 160.0 ) + vec3( 1.5, 0.62, 0.17 ) * pow( path, 90.0 ) * ( 0.45 + 1.1 * smoothstep( 0.42, 0.75, a * b * 2.2 ) );
        gl_FragColor = vec4( col, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  // Shared by reference, so they stay out of the clone above.
  Object.assign(material.uniforms, { sky: { value: sky }, ripples: { value: ripples }, time: TIME, uAir: AIR });
  const water = new Mesh(new CircleGeometry(5200, 48), material);
  water.rotation.x = -Math.PI / 2;
  water.position.y = WATER_Y;
  water.matrixAutoUpdate = false;
  water.updateMatrix();
  water.renderOrder = 900;
  water.name = 'lake';
  return water;
}

/** The lake, and a village on the headland: houses, a church, lit windows and their shine on the water. */
export function buildLake(track: Track, terrain: Terrain, sunAt: SunAt, sky: Texture, ripples: Texture, sunDir: Vector3): Group {
  const group = new Group();
  group.name = 'shore';
  group.add(lake(sky, ripples, sunDir));

  const rng = makeRng(311);
  const solid = new Solid(sunAt);
  const lamps: Halo[] = [];
  const windows: number[] = [];
  // Windows and streaks look towards the downhill, where the village is ahead of the driver.
  const eye = track.frameAt(2780, makeFrame());
  const toEye = new Vector3(eye.x - VILLAGE.x, 0, eye.z - VILLAGE.z).normalize();
  const face = Math.atan2(toEye.x, toEye.z);
  const right = new Vector3(toEye.z, 0, -toEye.x);

  const window3 = (x: number, y: number, z: number, w: number, h: number): void => {
    const a = [x - right.x * w, y, z - right.z * w], b = [x + right.x * w, y, z + right.z * w];
    windows.push(...a, ...b, b[0], y + h, b[2], ...a, b[0], y + h, b[2], a[0], y + h, a[2]);
  };
  const walls = ['#d9cbb4', '#e4d8c2', '#c7a98a', '#cdb9a0', '#b98f74', '#e0c9a6'], roofs = ['#8c4632', '#7a3b2c', '#9a5438', '#6d4038', '#5c4a48'];
  const pick = <T>(a: readonly T[]): T => a[Math.floor(rng() * a.length)];
  const spots: { x: number; z: number }[] = [];
  for (let n = 0; n < 900 && spots.length < 58; n++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * VILLAGE.radius * 0.95;
    const x = VILLAGE.x + Math.cos(a) * r, z = VILLAGE.z + (Math.sin(a) * r) / 1.25;
    const y = terrain.height(x, z);
    if (y < WATER_Y + 1.2 || Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < 17 || spots.some((s) => Math.hypot(s.x - x, s.z - z) < 12.5)) continue;
    spots.push({ x, z });
    const w = 6 + rng() * 3, d = 7 + rng() * 5, h = 3.4 + rng() * 3.4;
    // Gables or eaves to the water, never at odd angles: it is an old village.
    const yaw = face + (rng() < 0.5 ? 0 : Math.PI / 2) + (rng() - 0.5) * 0.24;
    solid.at(x, y - 0.8, z, yaw).box(0, -2, 0, w, h + 2.8, d, pick(walls)).gable(0, h + 0.8, 0, w + 0.8, 2 + rng() * 1.4, d + 0.8, pick(roofs), pick(walls));
    if (rng() < 0.6) solid.box(w * 0.25, h + 1.2, d * 0.2, 0.9, 2.6, 0.9, '#7d5546');
    const reach = 1.35 + Math.max(w, d) / 2;
    const lit = rng() < 0.75 ? 1 + Math.floor(rng() * 3) : 0;
    for (let k = 0; k < lit; k++) {
      const across = (rng() - 0.5) * w * 0.7, up = y + 1 + Math.floor(rng() * 2) * 2.4 * (h > 5 ? 1 : 0);
      window3(x + toEye.x * reach + right.x * across, up, z + toEye.z * reach + right.z * across, 0.55, 1.15);
    }
    if (lit) lamps.push({ x: x + toEye.x * (reach + 0.6), y: y + 2, z: z + toEye.z * (reach + 0.6), size: 5, colour: [0.55, 0.26, 0.08], turn: Math.atan2(right.z, right.x) });
  }
  // The church on the top.
  const cy = terrain.height(VILLAGE.x, VILLAGE.z);
  solid.at(VILLAGE.x, cy - 1, VILLAGE.z, face + 0.5).box(0, -1, -8, 9, 9.5, 17, '#e9dfcc').gable(0, 8.5, -8, 10, 5, 18, '#7a3b2c', '#e9dfcc');
  solid.box(0, -1, 3.4, 5.4, 19, 5.4, '#efe6d6').pyramid(0, 18, 3.4, 6.2, 12, '#5a4a58', '#6d5a66').box(0, 14.2, 6.15, 1.1, 2.2, 0.1, '#3a2a30');
  window3(VILLAGE.x + toEye.x * 7, cy + 13, VILLAGE.z + toEye.z * 7, 0.7, 2.2);
  lamps.push({ x: VILLAGE.x + toEye.x * 9, y: cy + 5, z: VILLAGE.z + toEye.z * 9, size: 15, colour: [0.55, 0.32, 0.13], turn: Math.atan2(right.z, right.x) });
  // Cypresses between the houses.
  for (let n = 0; n < 60; n++) {
    const a = rng() * Math.PI * 2, r = (0.35 + 0.75 * rng()) * VILLAGE.radius;
    const x = VILLAGE.x + Math.cos(a) * r, z = VILLAGE.z + (Math.sin(a) * r) / 1.25, y = terrain.height(x, z);
    if (y < WATER_Y + 0.8 || spots.some((s) => Math.hypot(s.x - x, s.z - z) < 7.5)) continue;
    const h = 7 + rng() * 7;
    solid.at(x, y - 0.5, z, rng() * 3).post(0, 0, 0, h * 0.13, 0, h, 5, rng() < 0.5 ? '#2c3a26' : '#3b4426');
  }

  // Quay lamps along the shore, each with a streak on the water towards the track.
  const streaks: number[] = [], fade: number[] = [];
  for (let k = -9; k <= 9; k++) {
    const px = VILLAGE.x + right.x * k * 14, pz = VILLAGE.z + right.z * k * 14;
    let edge = -1;
    for (let d = 40; d < VILLAGE.radius * 1.6; d += 3)
      if (terrain.height(px + toEye.x * d, pz + toEye.z * d) < WATER_Y + 0.6) {
        edge = d;
        break;
      }
    if (edge < 0) continue;
    const x = px + toEye.x * (edge - 3), z = pz + toEye.z * (edge - 3), y = Math.max(WATER_Y + 1, terrain.height(x, z));
    solid.at(x, y - 1, z).box(0, 0, 0, 0.25, 6, 0.25, '#4a4248');
    lamps.push({ x, y: y + 5, z, size: 3.6, colour: [1.0, 0.5, 0.17], turn: Math.atan2(right.z, right.x) });
    const long = 35 + rng() * 40, near = [x + toEye.x * 5, z + toEye.z * 5], far = [x + toEye.x * (5 + long), z + toEye.z * (5 + long)];
    for (const [u, e] of [[-1, 0], [1, 1]] as const) {
      // Two triangles strips from the bright middle line to a dark edge.
      const o = u * (0.8 + 0.3 * e);
      const quad = [[near[0], near[1], 1], [far[0], far[1], 0.05], [far[0] + right.x * o * 1.8, far[1] + right.z * o * 1.8, 0], [near[0], near[1], 1], [far[0] + right.x * o * 1.8, far[1] + right.z * o * 1.8, 0], [near[0] + right.x * o, near[1] + right.z * o, 0]];
      for (const [qx, qz, g] of quad) {
        streaks.push(qx, WATER_Y + 0.12, qz);
        fade.push(0.42 * g, 0.2 * g, 0.06 * g);
      }
    }
  }

  // Sailing boats, moored and drifting home.
  for (const [x, z, yaw, size] of [[-800, -330, 0.6, 1], [-845, -300, 2.2, 0.9], [-770, -420, 1.1, 0.8], [-880, -120, 0.3, 1.2], [-835, 60, 1.9, 1], [-960, -20, 0.9, 1.1], [-800, 210, 2.6, 0.95]] as const) {
    if (terrain.height(x, z) > WATER_Y - 0.5) continue;
    solid.at(x, WATER_Y - 0.2, z, yaw);
    const s = size;
    solid.quad([1.1 * s, 0, -3 * s], [0, 0, 3.6 * s], [0, 1.1 * s, 3.8 * s], [1.3 * s, 1 * s, -3.2 * s], '#efe6d6').quad([0, 0, 3.6 * s], [-1.1 * s, 0, -3 * s], [-1.3 * s, 1 * s, -3.2 * s], [0, 1.1 * s, 3.8 * s], '#efe6d6');
    solid.quad([-1.1 * s, 0, -3 * s], [1.1 * s, 0, -3 * s], [1.3 * s, 1 * s, -3.2 * s], [-1.3 * s, 1 * s, -3.2 * s], '#c9402c').tri([1.3 * s, 1 * s, -3.2 * s], [0, 1.1 * s, 3.8 * s], [-1.3 * s, 1 * s, -3.2 * s], '#a5765a');
    solid.box(0, 1 * s, 0.4 * s, 0.12, 9.6 * s, 0.12, '#cfc6bb');
    solid.tri([0.02, 1.9 * s, 0.2 * s], [0.02, 1.9 * s, -3.4 * s], [0.02, 10.2 * s, 0.2 * s], '#f6ead6').tri([0.02, 1.5 * s, 3.6 * s], [0.02, 1.7 * s, 0.7 * s], [0.02, 9 * s, 0.6 * s], '#f0d9b8');
  }

  const village = new Mesh(solid.build(), withBakedSun(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })));
  village.name = 'village';
  const glass = new BufferGeometry();
  glass.setAttribute('position', new BufferAttribute(new Float32Array(windows), 3));
  glass.computeBoundingSphere();
  const shine = new BufferGeometry();
  shine.setAttribute('position', new BufferAttribute(new Float32Array(streaks), 3));
  shine.setAttribute('color', new BufferAttribute(new Float32Array(fade), 3));
  shine.computeBoundingSphere();
  const lit = new Mesh(glass, new MeshBasicMaterial({ color: '#ffb452', side: DoubleSide, fog: false }));
  lit.material.color.multiplyScalar(1.7);
  // After the lake, which is drawn late to save work.
  const onWater = new Mesh(shine, new MeshBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false }));
  const glows = new Mesh(haloGeometry(lamps), halo());
  group.add(village, lit, onWater, glows);
  return group;
}

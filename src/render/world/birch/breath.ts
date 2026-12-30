import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending, ShaderMaterial, UniformsLib, UniformsUtils, type IUniform, type Vector3 } from 'three';
import { makeRng } from '../../../core/math';
import { makeFrame, type Track } from '../../../track/track';
import { AIR, TIME } from '../materials';
import type { Morning } from './flora';
import type { Land, Place } from './land';
import { MEADOWS, WATER_Y, padAt, woodAt } from './layout';
import type { Shade } from './shade';

export interface Breath {
  group: Group;
  update(eye: Vector3, focus: Vector3, dt: number): void;
}

const quad = (): BufferGeometry => {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
};

/** One draw call of cards placed by a vertex shader. `at` becomes vec4 or vec3 attributes of every card. */
function cards(name: string, at: Record<string, Float32Array>, size: Record<string, number>, count: number, uniforms: Record<string, IUniform>, vertex: string, fragment: string, additive: boolean): Mesh<InstancedBufferGeometry, ShaderMaterial> {
  const g = new InstancedBufferGeometry(), base = quad();
  g.setAttribute('position', base.getAttribute('position'));
  g.setIndex(base.index);
  for (const k in at) g.setAttribute(k, new InstancedBufferAttribute(at[k], size[k]));
  g.instanceCount = count;
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, fog: true, blending: additive ? AdditiveBlending : NormalBlending,
    uniforms: { ...UniformsUtils.clone(UniformsLib.fog), ...uniforms, uTime: TIME, uAir: AIR },
    vertexShader: `#include <common>\n#include <fog_pars_vertex>\nuniform float uTime;\n${Object.keys(at).map((k) => `attribute vec${size[k]} ${k};`).join('\n')}\nvarying vec2 vCard;\nvarying vec4 vTone;\n${vertex}`,
    fragmentShader: `#include <common>\n${additive ? '' : '#include <fog_pars_fragment>'}\nvarying vec2 vCard;\nvarying vec4 vTone;\nvoid main() {\n${fragment}\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`,
  });
  if (additive) {
    // Light on top of the haze: fog must not paint it over.
    material.fog = false;
    material.vertexShader = material.vertexShader.replace('#include <fog_pars_vertex>', '').replace('#include <fog_vertex>', '');
  }
  const mesh = new Mesh(g, material);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  // Nothing stands in the way here, and only the shader knows where the cards are.
  mesh.raycast = () => {};
  return mesh;
}

const END = /* glsl */ `
	vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
	gl_Position = projectionMatrix * mvPosition;
	#include <fog_vertex>`;

const LEAVES = 170, WAKE = 110;

/** Everything in the hollow that floats: shafts of light, mist, smoke, falling leaves and those a car throws up. */
export function buildBreath(track: Track, land: Land, shade: Shade, morning: Morning, smoke: readonly { x: number; y: number; z: number; size: number }[]): Breath {
  const group = new Group(), rng = makeRng(909), f = makeFrame(), light = { uSunDir: { value: morning.dir }, uSunLight: { value: morning.sun } };
  group.name = 'breath';

  // Shafts: where the sun gets through between two crowns beside the road.
  {
    const list: number[] = [];
    for (let s = 0; s < track.length; s += 2.1)
      for (const side of [1, -1] as const) {
        const w = woodAt(track, s, side);
        if (w.near > 8 || rng() > 0.62 * w.dense) continue;
        track.frameAt(s, f);
        const lat = side * (3 + rng() * 11), x = f.x + f.lx * lat + (rng() - 0.5) * 3, z = f.z + f.lz * lat, sun = shade.sunAt(x, z);
        const aside = (shade.sunAt(x + shade.dz * 2.6, z - shade.dx * 2.6) + shade.sunAt(x - shade.dz * 2.6, z + shade.dx * 2.6)) / 2;
        if (sun < 0.62 || sun < aside + 0.08) continue;
        list.push(x, f.y - 0.6, z, 0.8 + 1.6 * rng());
      }
    const n = list.length / 4;
    group.add(cards('shafts', { place: new Float32Array(list) }, { place: 4 }, n, light, /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunLight;
void main() {
	vec3 foot = place.xyz, eye = foot + uSunDir * 12.0 - cameraPosition;
	float far = length( eye );
	vec3 across = normalize( cross( uSunDir, eye ) );
	float ahead = max( dot( eye / far, uSunDir ), 0.0 ), show = smoothstep( 7.0, 17.0, far ) * smoothstep( 90.0, 50.0, far ) * smoothstep( 0.1, 0.45, ahead );
	vec3 world = foot + uSunDir * ( position.y * 0.5 + 0.5 ) * 26.0 * step( 0.001, show ) + across * position.x * place.w * step( 0.001, show );
	vCard = position.xy;
	vTone = vec4( uSunLight * ( 0.012 + 0.036 * ahead * ahead * ahead ) * show * ( 0.75 + 0.25 * sin( uTime * 0.4 + foot.x ) ), 1.0 );
	${END}
}`, /* glsl */ `
	float a = ( 1.0 - vCard.x * vCard.x );
	a *= a * smoothstep( 1.0, - 0.4, vCard.y ) * smoothstep( - 1.0, - 0.35, vCard.y );
	gl_FragColor = vec4( vTone.rgb * a, 1.0 );`, true));
  }

  // Mist: long low clouds that lie over the water and the meadows and hardly move.
  {
    const list: number[] = [], at: Place = { s: 0, lateral: 0, dist: 0, side: 1, d: 0 };
    for (let k = 0; k < 9000 && list.length < 4 * 150; k++) {
      const s = rng() * track.length, side = rng() < 0.5 ? 1 : -1;
      track.frameAt(s, f);
      const lat = side * (14 + rng() * 60), x = f.x + f.lx * lat, z = f.z + f.lz * lat;
      const wet = land.shore(x, z), meadow = padAt(track, MEADOWS, s, side, Math.abs(lat) - 10, 4);
      if (wet > 16 && (meadow < 0.5 || rng() > 0.16)) continue;
      if (land.nearest(x, z, at).dist < 12) continue;
      list.push(x, Math.max(WATER_Y, land.height(x, z)) + 0.9 + rng() * 0.7, z, 9 + rng() * 10);
    }
    group.add(cards('mist', { place: new Float32Array(list) }, { place: 4 }, list.length / 4, {}, /* glsl */ `
void main() {
	vec3 at = place.xyz + vec3( sin( uTime * 0.05 + place.z ), 0.0, cos( uTime * 0.04 + place.x ) ) * 3.0, way = at - cameraPosition;
	float far = length( way.xz );
	float show = smoothstep( 16.0, 42.0, far ) * smoothstep( 260.0, 150.0, far );
	vec3 world = at + vec3( - way.z, 0.0, way.x ) / max( far, 0.1 ) * ( position.x * place.w * step( 0.001, show ) ) + vec3( 0.0, position.y * 1.7 * step( 0.001, show ), 0.0 );
	vCard = position.xy;
	vTone = vec4( normalize( way ), show );
	${END}
}`, /* glsl */ `
	float a = max( 0.0, 1.0 - dot( vCard, vCard ) );
	float s = max( dot( vTone.xyz, uAir[2] ), 0.0 );
	gl_FragColor = vec4( mix( uAir[0], uAir[1], 0.10 + 0.90 * s * s * s ) * 1.06, a * a * 0.30 * vTone.w );`, false));
  }

  // Smoke of the chimneys rises straight, then the morning air bends it.
  {
    const N = 9, list = new Float32Array(smoke.length * N * 4);
    smoke.forEach((c, i) => {
      for (let k = 0; k < N; k++) list.set([c.x, c.y, c.z, c.size * 100 + (k + 0.8 * rng()) / N], (i * N + k) * 4);
    });
    group.add(cards('smoke', { place: list }, { place: 4 }, smoke.length * N, light, /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunLight;
void main() {
	float size = floor( place.w ) * 0.01, age = fract( place.w + uTime * 0.045 ), t = age * age;
	vec3 at = place.xyz + vec3( 5.0 * t + 0.35 * sin( age * 9.0 + place.x ), 8.5 * age - 2.0 * t, - 3.0 * t ) * size;
	vec3 way = at - cameraPosition;
	float far = length( way ), r = ( 0.28 + 1.9 * age ) * size;
	vec3 side = normalize( vec3( - way.z, 0.0, way.x ) );
	vec3 world = at + side * position.x * r + vec3( 0.0, position.y * r, 0.0 );
	float ahead = max( dot( way / far, uSunDir ), 0.0 );
	vCard = position.xy;
	vTone = vec4( vec3( 0.25, 0.28, 0.35 ) + uSunLight * ( 0.05 + 0.40 * ahead * ahead * ahead ), 0.85 * smoothstep( 0.0, 0.06, age ) * ( 1.0 - age ) * smoothstep( 420.0, 200.0, far ) );
	${END}
}`, /* glsl */ `
	float a = max( 0.0, 1.0 - dot( vCard, vCard ) );
	gl_FragColor = vec4( vTone.rgb, a * a * vTone.w );`, false));
  }

  // Leaves that fall: a box of them travels with the camera, each one wraps around to the other side.
  const amount = { value: 1 };
  const tumble = /* glsl */ `
vec3 leafAt( vec3 at, float seed, float age ) {
	float a = age * ( 2.3 + 2.0 * fract( seed * 7.3 ) ) + seed * 40.0, b = age * 1.7 + seed * 17.0;
	vec3 u = vec3( cos( a ), sin( b ) * 0.8, sin( a ) ), v = normalize( cross( u, vec3( sin( b ), 0.7, cos( b ) ) ) );
	return at + ( u * position.x * 0.62 + v * position.y ) * ( 0.030 + 0.020 * fract( seed * 3.1 ) );
}
vec3 leafTone( float seed ) { return mix( vec3( 0.95, 0.52, 0.06 ), vec3( 0.80, 0.24, 0.03 ), fract( seed * 5.7 ) ); }`;
  const leafCard = /* glsl */ `
	if ( abs( vCard.x ) + 0.6 * abs( vCard.y ) > 0.95 ) discard;
	gl_FragColor = vec4( vTone.rgb, vTone.a );`;
  const fall = cards('leaves', { seed: Float32Array.from({ length: LEAVES * 4 }, () => rng()) }, { seed: 4 }, LEAVES, { ...light, amount }, /* glsl */ `
uniform vec3 uSunLight;
uniform float amount;
${tumble}
void main() {
	const float BOX = 34.0;
	vec3 drift = vec3( 0.55, - 0.95, - 0.35 ) * uTime * ( 0.75 + 0.5 * seed.w ) + 0.7 * sin( uTime * 1.3 + seed.zxy * 30.0 );
	vec3 p = mod( seed.xyz * BOX + drift - cameraPosition, BOX ) - BOX * 0.5;
	float show = step( seed.w, amount ) * smoothstep( 1.6, 3.0, length( p ) );
	vec3 world = leafAt( cameraPosition + p, seed.w, uTime * show );
	vCard = position.xy;
	vTone = vec4( leafTone( seed.w ) * ( 0.32 + 0.75 * uSunLight * ( 0.4 + 0.6 * fract( seed.x * 9.0 + uTime * 0.7 ) ) ), show * smoothstep( BOX * 0.5, BOX * 0.36, length( p ) ) );
	${END}
}`, leafCard, false);
  group.add(fall);

  // Leaves in the wake of the car: born behind it, thrown up and aside, then they sink.
  const born = new Float32Array(WAKE * 4), push = new Float32Array(WAKE * 4);
  for (let i = 0; i < WAKE; i++) born[i * 4 + 3] = -99;
  const wake = cards('wake', { born, push }, { born: 4, push: 4 }, WAKE, light, /* glsl */ `
uniform vec3 uSunLight;
${tumble}
void main() {
	float age = uTime - born.w, show = step( age, 3.4 ) * step( 0.0, age );
	float slow = ( 1.0 - exp( - 1.6 * age ) ) / 1.6;
	vec3 at = born.xyz + vec3( push.x, 0.0, push.z ) * slow + vec3( 0.25 * sin( age * 3.0 + push.w * 30.0 ), push.y * slow - 0.55 * age * age / ( 1.0 + 0.6 * age ), 0.25 * cos( age * 2.6 + push.w * 20.0 ) );
	at.y = max( at.y, born.y + 0.03 );
	vec3 world = leafAt( at, push.w, age * 2.2 * show );
	vCard = position.xy;
	vTone = vec4( leafTone( push.w ) * ( 0.32 + 0.6 * uSunLight ), show * smoothstep( 3.4, 2.6, age ) );
	${END}
}`, leafCard, false);
  for (const k of ['born', 'push']) (wake.geometry.getAttribute(k) as InstancedBufferAttribute).setUsage(DynamicDrawUsage);
  group.add(wake);

  const last = { x: 0, y: 0, z: 0, s: NaN }, here = makeFrame();
  let next = 0, owed = 0;
  /** Share of leaves in the air and on the road at a place. */
  const leafy = (s: number): number => {
    let v = 0;
    for (const side of [1, -1]) {
      const w = woodAt(track, s, side);
      v = Math.max(v, w.near < 9 ? w.dense * (1 - w.dark) * (1 - w.near / 12) : 0);
    }
    return Math.min(1, v);
  };
  return {
    group,
    update(eye, focus, dt) {
      const dx = focus.x - last.x, dz = focus.z - last.z, way = Math.hypot(dx, dz), jump = way > 12 || Number.isNaN(last.s);
      track.project(focus.x, focus.z, jump ? NaN : last.s, here);
      const share = leafy(here.s), speed = dt > 0 && !jump ? way / dt : 0;
      amount.value += (Math.max(0.05, share) - amount.value) * Math.min(1, dt * 1.5);
      fall.visible = amount.value > 0.06;
      if (speed > 13 && share > 0.2) {
        // About one leaf for every metre and a half of road.
        owed = Math.min(6, owed + way * 0.7 * share);
        const tx = dx / way, tz = dz / way;
        for (; owed >= 1; owed--) {
          const i = next++ % WAKE, side = rng() < 0.5 ? 1 : -1, off = side * (0.5 + rng() * 0.8);
          born.set([focus.x - tx * (1.8 + rng()) + tz * off, last.y + 0.06, focus.z - tz * (1.8 + rng()) - tx * off, TIME.value], i * 4);
          push.set([tx * speed * 0.16 * rng() + tz * side * (0.8 + 1.8 * rng()), 1.4 + rng() * 2.6 * Math.min(1.4, speed / 28), tz * speed * 0.16 * rng() - tx * side * (0.8 + 1.8 * rng()), rng()], i * 4);
        }
        for (const k of ['born', 'push']) wake.geometry.getAttribute(k).needsUpdate = true;
      }
      Object.assign(last, { x: focus.x, y: here.y, z: focus.z, s: here.s });
      void eye;
    },
  };
}

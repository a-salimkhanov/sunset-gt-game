import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending, Points, ShaderMaterial, UniformsLib, UniformsUtils, Vector4, type Vector3, type WebGLRenderer } from 'three';
import { makeRng } from '../../../core/math';
import type { Track } from '../../../track/track';
import { AIR, TIME } from '../materials';
import { within } from '../roadside';

export interface Life {
  readonly group: Group;
  /** `sun` is how much of the sun reaches the camera, `s` its lap distance. */
  update(sun: number, s: number): void;
}

/** Where leaves are in the air. */
const LEAFY = [{ from: 2960, to: 3210 }, { from: 3520, to: 3720 }, { from: 560, to: 700 }];

/** Things that move by themselves: birds, dust in the low sun, falling leaves. All in vertex shaders. */
export function buildLife(track: Track, sunDir: Vector3): Life {
  const group = new Group();
  group.name = 'life';
  const rng = makeRng(88);
  group.add(birds(rng, FLOCKS));
  const dust = motes(sunDir, rng, 260, 24, 0.022, new Color(2.6, 1.5, 0.7), true);
  const leaves = motes(sunDir, rng, 110, 30, 0.042, new Color(0.42, 0.13, 0.03), false);
  group.add(dust.points, leaves.points);
  return {
    group,
    update(sun, s) {
      dust.amount.value = sun * (1 - track.tunnelAt(s));
      leaves.amount.value = Math.max(...LEAFY.map((z) => within(track, s, z, 40))) * (0.35 + 0.65 * sun);
      dust.points.visible = dust.amount.value > 0.02;
      leaves.points.visible = leaves.amount.value > 0.02;
    },
  };
}

/** Centre and radius of the circle a flock flies, and the birds in it. */
export type Flock = readonly [x: number, y: number, z: number, radius: number, birds: number];
const FLOCKS: readonly Flock[] = [
  [-690, 62, -300, 85, 13], [-760, 40, 60, 110, 11], [430, 128, -330, 70, 10], [-120, 70, 330, 120, 12], [150, 118, -90, 90, 9],
];

export function birds(rng: () => number, flocks: readonly Flock[]): Mesh {
  const g = new InstancedBufferGeometry();
  // Two bent wings and a tail; x is the wing axis, z the way it flies.
  g.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0.35, 0, 0, -0.3, 0.55, 0.12, 0.1, 0.55, 0.12, 0.1, 0, 0, -0.3, 1.15, 0.02, -0.28, 0, 0, 0.35, -0.55, 0.12, 0.1, 0, 0, -0.3, -0.55, 0.12, 0.1, -1.15, 0.02, -0.28, 0, 0, -0.3]), 3));
  const home: number[] = [], way: number[] = [];
  for (const [x, y, z, r, n] of flocks) {
    const start = rng() * 6.28, speed = (8 + rng() * 3) / r;
    for (let i = 0; i < n; i++) {
      // A loose V: every bird a little behind and outside of the one before.
      const k = Math.ceil(i / 2), side = i % 2 ? 1 : -1;
      home.push(x, y, z, r);
      way.push(start - (k * 2.6 + rng()) / r, speed, side * k * 2.1 + rng(), rng() * 2.5);
    }
  }
  g.setAttribute('home', new InstancedBufferAttribute(new Float32Array(home), 4));
  g.setAttribute('way', new InstancedBufferAttribute(new Float32Array(way), 4));
  g.instanceCount = home.length / 4;
  const material = new ShaderMaterial({
    fog: true,
    side: 2,
    uniforms: UniformsUtils.clone(UniformsLib.fog),
    vertexShader: /* glsl */ `
      #include <common>
      #include <fog_pars_vertex>
      uniform float time;
      attribute vec4 home;
      attribute vec4 way;
      void main() {
        float a = way.x + time * way.y;
        float r = home.w + way.z;
        vec3 at = home.xyz + vec3( cos( a ) * r, way.w + 3.0 * sin( a * 2.0 ), sin( a ) * r * 0.7 );
        vec2 fly = normalize( vec2( - sin( a ), 0.7 * cos( a ) ) );
        // A few beats, then a glide.
        float beat = smoothstep( -0.2, 0.5, sin( time * 0.7 + way.x * 40.0 ) );
        float flap = sin( time * 10.5 + way.w * 9.0 ) * beat * 0.7 + 0.12;
        vec3 p = position;
        p.y += abs( p.x ) * flap;
        vec3 world = at + 0.75 * vec3( fly.y * p.x + fly.x * p.z, p.y, - fly.x * p.x + fly.y * p.z );
        vec4 mvPosition = viewMatrix * vec4( world, 1.0 );
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <fog_pars_fragment>
      void main() {
        gl_FragColor = vec4( 0.022, 0.018, 0.026, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  Object.assign(material.uniforms, { time: TIME, uAir: AIR });
  const mesh = new Mesh(g, material);
  mesh.name = 'birds';
  mesh.frustumCulled = false;
  return mesh;
}

/** A cube of particles that travels with the camera; each one wraps around to the other side. */
function motes(sunDir: Vector3, rng: () => number, count: number, box: number, size: number, colour: Color, glow: boolean): { points: Points; amount: { value: number } } {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(Array.from({ length: count * 3 }, () => rng())), 3));
  const amount = { value: 1 };
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: glow ? AdditiveBlending : NormalBlending,
    uniforms: { time: TIME, amount, box: { value: box }, size: { value: size }, colour: { value: colour }, sunDir: { value: sunDir.clone() }, uAir: AIR, lines: { value: 1080 } },
    vertexShader: /* glsl */ `
      uniform float time;
      uniform float box;
      uniform float size;
      uniform float lines;
      uniform vec3 sunDir;
      varying float vShine;
      void main() {
        vec3 drift = ${glow ? 'vec3( 0.35, 0.05, 0.2 ) * time + 0.4 * sin( time * 0.6 + position.yzx * 40.0 )' : 'vec3( 1.5, -1.1, 0.7 ) * time * ( 0.7 + 0.6 * position.y ) + 0.8 * sin( time * 1.7 + position.zxy * 30.0 )'};
        vec3 p = mod( position * box + drift - cameraPosition, box ) - box * 0.5;
        float d = length( p );
        gl_Position = projectionMatrix * viewMatrix * vec4( cameraPosition + p, 1.0 );
        gl_PointSize = max( 1.0, size * ( 0.6 + 0.8 * position.x ) * projectionMatrix[1][1] * lines * 0.5 / max( gl_Position.w, 0.1 ) );
        // Fades at the walls of the cube and right in front of the lens; dust shows against the sun.
        float edge = smoothstep( box * 0.5, box * 0.32, d ) * smoothstep( ${glow ? '1.2, 3.5' : '4.0, 8.0'}, d );
        float toSun = max( dot( p / d, sunDir ), 0.0 );
        vShine = edge * ${glow ? '( 0.04 + 0.96 * pow( toSun, 7.0 ) )' : '1.0'};
      }`,
    fragmentShader: /* glsl */ `
      uniform float amount;
      uniform vec3 colour;
      varying float vShine;
      void main() {
        ${glow ? 'vec2 q = gl_PointCoord * 2.0 - 1.0; float a = max( 0.0, 1.0 - dot( q, q ) );' : 'vec2 q = abs( gl_PointCoord * 2.0 - 1.0 ); float a = step( q.x + 0.6 * q.y, 0.9 );'}
        gl_FragColor = vec4( colour, a * amount * vShine );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const points = new Points(g, material);
  points.frustumCulled = false;
  points.renderOrder = 1100;
  const viewport = new Vector4();
  points.onBeforeRender = (renderer: WebGLRenderer) => {
    material.uniforms.lines.value = renderer.getCurrentViewport(viewport).w;
    material.uniformsNeedUpdate = true;
  };
  return { points, amount };
}

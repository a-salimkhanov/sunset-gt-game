import { BufferAttribute, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, type Vector3 } from 'three';
import { saturate } from '../core/math';
import { AIR } from '../render/world/materials';
import { SUNLIT, TO_SCREEN, type Daylight } from './daylight';
import { dustSheet } from './dust-sheet';

/** Clouds alive at once, all cars together. The oldest is reused first. */
export const CLOUDS = 620;

export interface Cloud {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds it lives, and its radius at the start and at the end, m. */
  life: number;
  size: number;
  grown: number;
  /** Colour of the stuff, without light, and opacity at its thickest. */
  r: number;
  g: number;
  b: number;
  alpha: number;
  /** 0..1 how much sun there is before trees and cars throw their shadows. */
  sun: number;
  /** Light from the sky, 0..1. */
  sky: number;
}

/** Air stops a cloud at this rate, 1/s. The shader and `thickness` both use it. */
const DRAG = 2.2;
/** Wind over the road, m/s. */
const WIND = [0.45, 0.28] as const;
/** Dust sinks this fast once it has lost its speed, m/s. */
const SINK = 0.13;

const f = (n: number): string => n.toFixed(3);

/**
 * The plume behind a car on gravel. Like smoke, a cloud is written once at birth and the vertex shader does the rest;
 * unlike smoke it is lit: by the sky, by the sun through the shadow map, and against the sun it glows at the thin
 * edges. Light is worked out at the corners of a cloud, a pixel costs one look at a small picture.
 */
export class Dust {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly start: InstancedBufferAttribute;
  private readonly move: InstancedBufferAttribute;
  private readonly look: InstancedBufferAttribute;
  private readonly shape: InstancedBufferAttribute;
  private next = 0;
  private time = 0;
  private until = 0;
  /** How much of its opacity near dust keeps, so that the road shows through. */
  private veil = 1;

  constructor(sunDir: Vector3, daylight: Daylight) {
    const g = new InstancedBufferGeometry();
    // An octagon with a corner in the middle, so that shadows can fall across it.
    const rim = new Float32Array(27), reach = 0.93 / Math.cos(Math.PI / 8), index: number[] = [];
    for (let i = 0; i < 8; i++) {
      rim.set([Math.cos((i * Math.PI) / 4) * reach, Math.sin((i * Math.PI) / 4) * reach, 0], i * 3 + 3);
      index.push(0, i + 1, ((i + 1) % 8) + 1);
    }
    g.setAttribute('position', new BufferAttribute(rim, 3));
    g.setIndex(index);
    const attr = (name: string): InstancedBufferAttribute => {
      const a = new InstancedBufferAttribute(new Float32Array(CLOUDS * 4), 4);
      a.setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    /** Place and birth, velocity and life, colour and opacity, sizes with sun and sky. */
    this.start = attr('start');
    this.move = attr('move');
    this.look = attr('look');
    this.shape = attr('shape');
    g.instanceCount = CLOUDS;
    const m = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: true,
      uniforms: { ...daylight.uniforms, uAir: AIR, fogColor: { value: new Color() }, fogDensity: { value: 0 }, time: { value: 0 }, sunDir: { value: sunDir }, veil: { value: 1 }, sheet: { value: dustSheet() } },
      vertexShader: /* glsl */ `
        #include <common>
        ${TO_SCREEN}
        ${SUNLIT}
        attribute vec4 start;
        attribute vec4 move;
        attribute vec4 look;
        attribute vec4 shape;
        uniform float time;
        uniform float veil;
        uniform vec3 sunDir;
        uniform vec3 uSun;
        uniform vec3 uSky;
        uniform vec3 uGround;
        varying vec3 vUv;
        varying vec4 vLit;
        varying vec4 vShade;
        varying vec3 vFrom;
        void main() {
          float age = time - start.w, t = age / move.w;
          vUv = vec3( 0.0 );
          vLit = vShade = vec4( 0.0 );
          vFrom = vec3( 0.0 );
          gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
          if ( move.w <= 0.0 || t < 0.0 || t >= 1.0 ) return;
          float slowed = ( 1.0 - exp( - ${f(DRAG)} * age ) ) / ${f(DRAG)};
          float size = mix( shape.x, shape.y, 1.0 - exp( - 2.4 * age ) * ( 1.0 - t ) );
          // Thrown up, carried off by the wind, then it settles.
          vec3 p = start.xyz + move.xyz * slowed + vec3( ${f(WIND[0])}, ${f(-SINK)}, ${f(WIND[1])} ) * age * min( 1.0, age * 0.8 );
          p.y += ( size - shape.x ) * 0.42;
          vec4 eye = viewMatrix * vec4( p, 1.0 );
          float d = - eye.z;
          float seed = fract( start.w * 7.31 + start.x * 3.7 ), thin = mix( veil, 1.0, smoothstep( 14.0, 40.0, d ) );
          // Too much dust: some clouds go and the others stay as they are, which looks the same and costs less.
          float share = min( 1.0, 0.25 + thin * 1.1 ), other = fract( seed * 57.0 );
          float a = look.a * min( 1.0, age * 16.0 ) * pow( 1.0 - t, 1.1 ) * thin / share * ( 1.0 - smoothstep( share - 0.06, share, other * 0.94 ) );
          // Right in front of the lens it would hide everything and cost the most. It comes in slowly: a sharp start would draw a clear circle around the car ahead of the lens.
          a *= smoothstep( 1.0 + size * 0.6, 3.4 + size * 2.0, d );
          if ( a < 0.03 ) return;
          float turn = seed * 6.283 + age * ( seed - 0.5 ) * 0.9;
          float cs = cos( turn ), sn = sin( turn );
          vec2 c = mat2( cs, sn, - sn, cs ) * position.xy * size * vec2( 1.12, 0.92 );
          vec3 right = vec3( viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0] ), up = vec3( viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1] );
          vec3 q = p + right * c.x + up * c.y;
          gl_Position = projectionMatrix * ( eye + vec4( c, 0.0, 0.0 ) );
          float cell = floor( seed * 4.0 );
          vUv = vec3( ( vec2( mod( cell, 2.0 ), floor( cell * 0.5 ) ) + 0.5 + 0.5 * position.xy ) * 0.5, 0.55 * t );

          // The sun as the picture lies: turned back by as much as the cloud is turned.
          vec3 s = ( viewMatrix * vec4( sunDir, 0.0 ) ).xyz;
          vFrom.xy = mat2( cs, - sn, sn, cs ) * s.xy;
          vec3 ray = p - cameraPosition;
          float against = max( dot( normalize( ray ), sunDir ), 0.0 );
          vFrom.z = against * against * against;
          // The bright dust all around lights the part that lies in the shadow of the car: without it that part looks like a hole.
          float seen = shape.z * ( 0.35 + 0.65 * sunlit( q ) );
          vec3 sky = mix( uGround, uSky, 0.62 + 0.3 * position.y * cs ) * shape.w;
          vec3 shade = look.rgb * sky;
          // Dust throws light on, much more than back.
          vec3 lit = shade + look.rgb * uSun * seen * ( 0.62 + 1.75 * vFrom.z );
          vShade = vec4( toScreen( shade + look.rgb * uSun * seen * 0.16, ray ), a );
          // Height above the road: it thins out there instead of being cut by it.
          vLit = vec4( toScreen( lit, ray ), q.y - start.y + shape.x );
        }`,
      fragmentShader: /* glsl */ `
        #include <common>
        uniform sampler2D sheet;
        varying vec3 vUv;
        varying vec4 vLit;
        varying vec4 vShade;
        varying vec3 vFrom;
        void main() {
          vec4 t = texture2D( sheet, uRetro.x > 0.0 ? ( floor( vUv.xy * 48.0 ) + 0.5 ) / 48.0 : vUv.xy );
          // Lit from the side the sun is on; with the sun behind it, where it is thin.
          float side = 0.5 + 0.5 * dot( t.xy * 2.0 - 1.0, vFrom.xy );
          float light = mix( side, 0.42 + 0.7 * t.z + 0.3 * side, vFrom.z );
          // An old cloud is eaten away from its thin edges.
          float a = vShade.a * smoothstep( vUv.z, 0.8 + 0.2 * vUv.z, t.a ) * clamp( vLit.a * 2.2, 0.0, 1.0 );
          if ( uRetro.x > 0.0 ) a = floor( a * 5.0 + 0.5 ) * 0.2;
          gl_FragColor = vec4( mix( vShade.rgb, vLit.rgb, min( light, 1.0 ) ), a );
        }`,
    });
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    // Over the panes of a car behind it, under the glow of its lamps.
    this.mesh.renderOrder = 4.5;
    this.mesh.visible = false;
    this.mesh.name = 'dust';
    this.mesh.onBeforeRender = () => daylight.follow();
  }

  add(c: Cloud): void {
    const i = this.next, { start, move, look, shape } = this;
    this.next = (i + 1) % CLOUDS;
    start.setXYZW(i, c.x, c.y, c.z, this.time);
    move.setXYZW(i, c.vx, c.vy, c.vz, c.life);
    look.setXYZW(i, c.r, c.g, c.b, c.alpha);
    shape.setXYZW(i, c.size, c.grown, c.sun, c.sky);
    for (const a of [start, move, look, shape]) {
      a.addUpdateRange(i * 4, 4);
      a.needsUpdate = true;
    }
    this.until = Math.max(this.until, this.time + c.life);
  }

  /** What lies between two points, as an optical depth: light through it falls to exp( - depth ). */
  thickness(ax: number, ay: number, az: number, bx: number, by: number, bz: number): number {
    const start = this.start.array, move = this.move.array, look = this.look.array, shape = this.shape.array;
    let dx = bx - ax, dy = by - ay, dz = bz - az, sum = 0;
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l;
    dy /= l;
    dz /= l;
    for (let i = 0; i < CLOUDS * 4; i += 4) {
      const age = this.time - start[i + 3], life = move[i + 3], t = age / life;
      if (life <= 0 || t < 0 || t >= 1) continue;
      const slowed = (1 - Math.exp(-DRAG * age)) / DRAG, drift = age * Math.min(1, age * 0.8), size = shape[i] + (shape[i + 1] - shape[i]) * (1 - Math.exp(-2.4 * age) * (1 - t));
      const x = start[i] + move[i] * slowed + WIND[0] * drift - ax, z = start[i + 2] + move[i + 2] * slowed + WIND[1] * drift - az;
      const y = start[i + 1] + move[i + 1] * slowed - SINK * drift + (size - shape[i]) * 0.42 - ay;
      const along = x * dx + y * dy + z * dz;
      if (along < 1 + size * 0.6 || along > l) continue;
      const off = Math.sqrt(Math.max(0, x * x + y * y + z * z - along * along)) / size;
      if (off < 1) sum -= Math.log(1 - 0.85 * look[i + 3] * Math.min(1, age * 16) * (1 - t) ** 1.1 * (1 - off * off));
    }
    return sum;
  }

  /** `excess`: how many times more dust than allowed the driver, or the camera, looks through right now. Near dust gets thinner then. */
  update(dt: number, excess: number): void {
    this.time += dt;
    // Opacity counts for more the thicker the dust is, so less than the full share has to go.
    const want = saturate(Math.max(excess, 1e-3) ** -0.75);
    this.veil += (want - this.veil) * (1 - Math.exp(-dt * (want < this.veil ? 9 : 2.5)));
    const { uniforms } = this.mesh.material;
    uniforms.time.value = this.time;
    uniforms.veil.value = this.veil;
    this.mesh.visible = this.time < this.until;
  }

  /** Clears the air. */
  clear(): void {
    this.time = Math.max(this.time, this.until) + 1;
    this.veil = 1;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}


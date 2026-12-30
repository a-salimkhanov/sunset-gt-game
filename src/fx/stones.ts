import { BufferAttribute, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial } from 'three';
import { AIR } from '../render/world/materials';
import { SUNLIT, TO_SCREEN, type Daylight } from './daylight';

export const STONES = 760;

/** Pebbles off the tyres, and drops where the road is wet: small solid things on a ballistic path with one bounce. */
export class Stones {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly start: InstancedBufferAttribute;
  private readonly move: InstancedBufferAttribute;
  private readonly look: InstancedBufferAttribute;
  private next = 0;
  private time = 0;
  private until = 0;

  constructor(daylight: Daylight) {
    const g = new InstancedBufferGeometry();
    // Five uneven corners: not one of them is a square.
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -0.5, 0, 0.35, -0.95, 0, 1, 0.1, 0, 0.25, 0.9, 0, -0.75, 0.6, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4]);
    const attr = (name: string): InstancedBufferAttribute => {
      const a = new InstancedBufferAttribute(new Float32Array(STONES * 4), 4);
      a.setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    /** Place and birth, velocity and life, then size (below zero: a drop), tone, sun and sky. */
    this.start = attr('start');
    this.move = attr('move');
    this.look = attr('look');
    g.instanceCount = STONES;
    const m = new ShaderMaterial({
      fog: true,
      uniforms: { ...daylight.uniforms, uAir: AIR, fogColor: { value: new Color() }, fogDensity: { value: 0 }, time: { value: 0 } },
      vertexShader: /* glsl */ `
        #include <common>
        ${TO_SCREEN}
        ${SUNLIT}
        attribute vec4 start;
        attribute vec4 move;
        attribute vec4 look;
        uniform float time;
        uniform vec3 uSun;
        uniform vec3 uSky;
        uniform vec3 uGround;
        varying vec3 vColour;
        vec3 at( float age ) {
          // Up and down again, then a bounce of a third of the speed.
          float land = ( move.y + sqrt( move.y * move.y + 0.4 ) ) / 9.81, later = max( 0.0, age - land );
          vec3 p = start.xyz;
          p.xz += move.xz * ( min( age, land ) + 0.45 * ( 1.0 - exp( - 3.0 * later ) ) / 3.0 );
          float up = later > 0.0 ? max( 0.0, 0.34 * move.y * later - 4.9 * later * later ) : move.y * age - 4.9 * age * age;
          p.y += max( up, - 0.02 );
          return p;
        }
        void main() {
          float age = time - start.w;
          vColour = vec3( 0.0 );
          gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
          if ( move.w <= 0.0 || age < 0.0 || age >= move.w ) return;
          bool drop = look.x < 0.0;
          vec3 p = at( age );
          vec4 b = viewMatrix * vec4( p, 1.0 ), a = viewMatrix * vec4( at( max( 0.0, age - ( drop ? 0.018 : 0.007 ) ) ), 1.0 );
          float far_ = - b.z;
          // The last moments it lies among the others.
          float size = abs( look.x ) * smoothstep( 0.0, 0.18, move.w - age ) * smoothstep( 0.45, 0.9, far_ );
          float turn = start.w * 91.0 + age * ( 9.0 + 20.0 * fract( start.w * 13.7 ) );
          vec2 c = drop ? position.xy * 0.6 : mat2( cos( turn ), sin( turn ), - sin( turn ), cos( turn ) ) * position.xy * vec2( 1.0, 0.72 );
          // Smeared along its way, as an open shutter sees it.
          vec2 way = b.xy - a.xy;
          float l = length( way );
          vec2 dir = l > 1e-4 ? way / l : vec2( 1.0, 0.0 );
          vec2 o = c * size;
          b.xy += o - dir * ( dot( c, dir ) < 0.0 ? l : 0.0 );
          float seen = look.z * sunlit( p );
          vec3 body = drop ? vec3( 0.55, 0.58, 0.6 ) : mix( vec3( 0.17, 0.135, 0.1 ), vec3( 0.5, 0.42, 0.33 ), look.y );
          vec3 ray = p - cameraPosition;
          vColour = toScreen( body * ( ( uSky * 0.6 + uGround ) * look.w + uSun * seen * ( 0.35 + 0.45 * fract( look.y * 7.0 ) ) ), ray );
          gl_Position = projectionMatrix * b;
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vColour;
        void main() {
          gl_FragColor = vec4( vColour, 1.0 );
        }`,
    });
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.name = 'stones';
    this.mesh.onBeforeRender = () => daylight.follow();
  }

  /** `size` in metres, below zero for a drop of water; `tone` 0 dark, 1 pale. */
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, tone: number, sun: number, sky: number): void {
    const i = this.next, { start, move, look } = this;
    this.next = (i + 1) % STONES;
    start.setXYZW(i, x, y, z, this.time);
    move.setXYZW(i, vx, vy, vz, life);
    look.setXYZW(i, size, tone, sun, sky);
    for (const a of [start, move, look]) {
      a.addUpdateRange(i * 4, 4);
      a.needsUpdate = true;
    }
    this.until = Math.max(this.until, this.time + life);
  }

  update(dt: number): void {
    this.time += dt;
    this.mesh.material.uniforms.time.value = this.time;
    this.mesh.visible = this.time < this.until;
  }

  clear(): void {
    this.time = Math.max(this.time, this.until) + 1;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

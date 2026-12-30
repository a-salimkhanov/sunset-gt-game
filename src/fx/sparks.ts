import { AdditiveBlending, BufferAttribute, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial } from 'three';
import { AIR } from '../render/world/materials';

export const SPARKS = 220;

/** Glowing splinters of a rail: streaks along their own flight, moved by the vertex shader. */
export class Sparks {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly start: InstancedBufferAttribute;
  private readonly move: InstancedBufferAttribute;
  private next = 0;
  private time = 0;
  private until = 0;

  constructor() {
    const g = new InstancedBufferGeometry();
    // x along the streak, y across it.
    g.setAttribute('position', new BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.start = new InstancedBufferAttribute(new Float32Array(SPARKS * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    this.move = new InstancedBufferAttribute(new Float32Array(SPARKS * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
    g.setAttribute('start', this.start);
    g.setAttribute('move', this.move);
    g.instanceCount = SPARKS;
    const m = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uAir: AIR, time: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec4 start;
        attribute vec4 move;
        uniform float time;
        varying vec2 vAlong;
        varying float vHeat;
        vec3 at( float age ) {
          float slowed = ( 1.0 - exp( - 1.6 * age ) ) / 1.6;
          vec3 p = start.xyz + move.xyz * slowed;
          float fall = move.y * slowed - 4.9 * age * age;
          // One flat bounce, then it rolls out.
          float floor_ = - 0.32;
          p.y = start.y + ( fall < floor_ ? floor_ + 0.22 * abs( sin( ( floor_ - fall ) * 2.0 ) ) * exp( fall ) : fall );
          return p;
        }
        void main() {
          float age = time - start.w, t = age / move.w;
          vAlong = position.xy;
          vHeat = 0.0;
          gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
          if ( move.w <= 0.0 || t < 0.0 || t >= 1.0 ) return;
          vec4 a = viewMatrix * vec4( at( max( 0.0, age - 0.022 ) ), 1.0 ), b = viewMatrix * vec4( at( age ), 1.0 );
          vec2 dir = b.xy - a.xy;
          float l = length( dir );
          dir = l > 1e-4 ? dir / l : vec2( 1.0, 0.0 );
          vec4 p = mix( a, b, position.x );
          float width = 0.005 - p.z * 0.0008;
          p.xy += vec2( - dir.y, dir.x ) * position.y * width + dir * ( position.x - 0.5 ) * width * 2.0;
          vHeat = ( 1.0 - t ) * ( 1.0 - t );
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vAlong;
        varying float vHeat;
        void main() {
          float edge = 1.0 - vAlong.y * vAlong.y;
          vec3 c = mix( vec3( 2.4, 0.5, 0.06 ), vec3( 4.5, 2.6, 1.1 ), vHeat ) * vHeat * edge * ( 0.25 + 0.75 * vAlong.x );
          gl_FragColor = vec4( c, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
    this.mesh.name = 'sparks';
  }

  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number): void {
    const i = this.next;
    this.next = (i + 1) % SPARKS;
    this.start.setXYZW(i, x, y, z, this.time);
    this.move.setXYZW(i, vx, vy, vz, life);
    for (const a of [this.start, this.move]) {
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

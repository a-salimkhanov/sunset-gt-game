import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, BufferAttribute, Mesh, ShaderMaterial, type Vector3 } from 'three';

/** Puffs alive at once, all cars together. The oldest is reused first. */
export const PUFFS = 360;

export interface Puff {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds it lives, and its size at the start and at the end, m. */
  life: number;
  size: number;
  grown: number;
  /** Linear colour, light included, and opacity at its thickest. */
  r: number;
  g: number;
  b: number;
  alpha: number;
  /** How much sun shines through it, 0..1. */
  sun: number;
}

/**
 * Smoke and dust. A puff is written once when it is born; the vertex shader moves, grows and
 * fades it by its age. So the processor does nothing per puff, and pausing time stops the smoke.
 */
export class Puffs {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly start: InstancedBufferAttribute;
  private readonly move: InstancedBufferAttribute;
  private readonly look: InstancedBufferAttribute;
  private readonly shape: InstancedBufferAttribute;
  private next = 0;
  private time = 0;
  /** Time at which the last living puff is gone. */
  private until = 0;

  constructor(sunDir: Vector3) {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (name: string, size: number): InstancedBufferAttribute => {
      const a = new InstancedBufferAttribute(new Float32Array(PUFFS * size), size);
      a.setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    /** Place and birth, velocity and life, colour and opacity, sizes, light and a random number. */
    this.start = attr('start', 4);
    this.move = attr('move', 4);
    this.look = attr('look', 4);
    this.shape = attr('shape', 4);
    g.instanceCount = PUFFS;
    const m = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { time: { value: 0 }, sunDir: { value: sunDir } },
      vertexShader: /* glsl */ `
        attribute vec4 start;
        attribute vec4 move;
        attribute vec4 look;
        attribute vec4 shape;
        uniform float time;
        uniform vec3 sunDir;
        varying vec2 vCorner;
        varying vec4 vLook;
        void main() {
          float age = time - start.w, t = age / move.w;
          vCorner = position.xy;
          vLook = vec4( 0.0 );
          gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
          if ( move.w <= 0.0 || t < 0.0 || t >= 1.0 ) return;
          // Air stops the puff quickly, then it only drifts and rises.
          float slowed = ( 1.0 - exp( - 2.6 * age ) ) / 2.6;
          vec3 p = start.xyz + move.xyz * slowed + vec3( 0.35, 0.22, 0.2 ) * age;
          float size = mix( shape.x, shape.y, sqrt( t ) );
          vec4 eye = viewMatrix * vec4( p, 1.0 );
          float d = - eye.z;
          // Puffs right in front of the lens cover everything and cost the most: let them go.
          float close = smoothstep( 0.8, 3.2, d );
          float a = look.a * close * min( 1.0, t * 9.0 ) * ( 1.0 - t ) * ( 1.0 - t );
          if ( a < 0.004 ) return;
          float turn = shape.w * 6.283 + age * ( shape.w - 0.5 ) * 1.4;
          vec2 c = mat2( cos( turn ), sin( turn ), - sin( turn ), cos( turn ) ) * position.xy;
          eye.xy += c * size;
          gl_Position = projectionMatrix * eye;
          // Against the sun smoke glows.
          vec3 view = normalize( p - cameraPosition );
          float through = max( dot( view, sunDir ), 0.0 );
          vLook = vec4( look.rgb + vec3( 1.15, 0.6, 0.27 ) * shape.z * ( 0.12 + 1.3 * through * through * through ), a );
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vCorner;
        varying vec4 vLook;
        void main() {
          // A lumpy ball: cheap waves instead of a texture.
          vec2 c = vCorner;
          float r = dot( c, c );
          if ( r > 1.0 ) discard;
          float lump = 0.82 + 0.18 * sin( c.x * 5.3 + 1.7 * sin( c.y * 4.1 ) ) * sin( c.y * 6.1 + c.x * 2.3 );
          float body = 1.0 - r;
          gl_FragColor = vec4( vLook.rgb, vLook.a * body * body * lump );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.visible = false;
    this.mesh.name = 'puffs';
  }

  add(p: Puff, seed: number): void {
    const i = this.next, { start, move, look, shape } = this;
    this.next = (i + 1) % PUFFS;
    start.setXYZW(i, p.x, p.y, p.z, this.time);
    move.setXYZW(i, p.vx, p.vy, p.vz, p.life);
    look.setXYZW(i, p.r, p.g, p.b, p.alpha);
    shape.setXYZW(i, p.size, p.grown, p.sun, seed);
    for (const a of [start, move, look, shape]) {
      a.addUpdateRange(i * 4, 4);
      a.needsUpdate = true;
    }
    this.until = Math.max(this.until, this.time + p.life);
  }

  update(dt: number): void {
    this.time += dt;
    this.mesh.material.uniforms.time.value = this.time;
    this.mesh.visible = this.time < this.until;
  }

  /** Clears the air. */
  clear(): void {
    this.time = Math.max(this.time, this.until) + 1;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, Mesh, ShaderMaterial } from 'three';
import type { CarGeometry } from './merge';

/**
 * Soft light around the lamps: four billboards in one draw call. They fade when the lamp
 * faces away and never write depth, so the body still covers them.
 */
export class LampGlow {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;

  /**
   * `extra`: with the lamps of the gravel kit on the nose. All of them together then give the light of the two that every
   * car has, and a long lens does not blow them up, or a field seen from afar is nothing but white spots.
   */
  constructor(car: CarGeometry, extra = false) {
    const share = extra ? Math.min(1, 2 / car.head.length) : 1;
    const all = [...car.head.map((l) => ({ ...l, tail: 0 })), ...car.tail.map((l) => ({ ...l, tail: 1 }))];
    const pos: number[] = [], corner: number[] = [], data: number[] = [], index: number[] = [];
    all.forEach((l, i) => {
      for (const [cx, cy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        pos.push(l.x, l.y, l.z);
        corner.push(cx, cy);
        data.push(l.nz, l.tail, l.tail ? 1 : share);
      }
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('corner', new BufferAttribute(new Float32Array(corner), 2));
    g.setAttribute('lamp', new BufferAttribute(new Float32Array(data), 3));
    g.setIndex(index);
    g.computeBoundingSphere();
    const m = new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { head: { value: new Color() }, tail: { value: new Color() }, lens: { value: extra ? 2.1 : 1e3 } },
      vertexShader: /* glsl */ `
        attribute vec2 corner;
        attribute vec3 lamp;
        uniform vec3 head;
        uniform vec3 tail;
        uniform float lens;
        varying vec2 vCorner;
        varying vec3 vTint;
        void main() {
          vec4 p = modelViewMatrix * vec4( position, 1.0 );
          vec3 n = normalize( normalMatrix * vec3( 0.0, 0.0, lamp.x ) );
          float facing = dot( n, normalize( - p.xyz ) );
          vCorner = corner;
          vTint = mix( head, tail, lamp.y ) * smoothstep( 0.0, 0.75, facing ) * lamp.z;
          float far_ = length( p.xyz );
          // Seen from a distance the glow keeps a minimum size on screen.
          float size = mix( 0.34, 0.24, lamp.y ) + far_ * 0.006 * min( 1.0, lens / projectionMatrix[1][1] );
          p.xyz += normalize( - p.xyz ) * 0.12;
          p.xy += corner * size * step( 0.004, max( vTint.r, vTint.g ) );
          gl_Position = projectionMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vCorner;
        varying vec3 vTint;
        void main() {
          float r = length( vCorner );
          float a = max( 0.0, 1.0 - r );
          gl_FragColor = vec4( vTint * ( a * a * 0.45 + pow( a, 6.0 ) * 0.9 ), 1.0 );
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new Mesh(g, m);
    this.mesh.renderOrder = 5;
  }

  /** `dark` 0..1: how little daylight there is around the car. */
  set(dark: number, brake: boolean): void {
    const { head, tail } = this.mesh.material.uniforms as { head: { value: Color }; tail: { value: Color } };
    const h = 0.1 + 0.5 * dark, t = brake ? 0.42 + 0.35 * dark : 0.02 + 0.12 * dark;
    head.value.setRGB(h, h * 0.86, h * 0.62);
    tail.value.setRGB(t, t * 0.07, t * 0.03);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

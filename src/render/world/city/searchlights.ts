import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, Mesh, ShaderMaterial } from 'three';
import { TIME } from '../materials';
import type { Site } from './site';

/** Where they stand: on roofs downtown and by the wheel, x and z. */
const PLACES = [[300, -70], [410, 10], [520, -90], [250, 40]] as const;
const LENGTH = 520;

/** Beams that sweep the clouds over downtown: they tell from far away where the avenue is. */
export function searchlights(site: Site): Mesh {
  const foot: number[] = [], corner: number[] = [], idx: number[] = [];
  PLACES.forEach(([x, z], i) => {
    for (const [u, v] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
      foot.push(x, site.ground(x, z) + 34, z);
      corner.push(u, v, i);
    }
    idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(foot), 3));
  g.setAttribute('corner', new BufferAttribute(new Float32Array(corner), 3));
  g.setIndex(idx);
  const mesh = new Mesh(g, new ShaderMaterial({
    name: 'searchlights', transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, uniforms: { time: TIME },
    vertexShader: /* glsl */ `
      attribute vec3 corner;
      uniform float time;
      varying vec2 vAt;
      void main() {
        float t = time * ( 0.11 + 0.017 * corner.z ) + corner.z * 1.9;
        vec3 way = normalize( vec3( 0.55 * sin( t ), 1.0, 0.45 * sin( t * 1.37 + corner.z ) ) );
        // A flat strip that always turns its broad side to the eye.
        vec3 side = normalize( cross( way, position - cameraPosition ) );
        vAt = corner.xy;
        gl_Position = projectionMatrix * viewMatrix * vec4( position + way * corner.y * ${LENGTH.toFixed(1)} + side * corner.x * ( 1.6 + corner.y * 21.0 ), 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt;
      void main() {
        float across = 1.0 - vAt.x * vAt.x;
        gl_FragColor = vec4( vec3( 0.42, 0.50, 0.74 ) * across * across * pow( 1.0 - vAt.y, 1.6 ) * 0.42, 1.0 );
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.raycast = () => {};
  mesh.name = 'searchlights';
  mesh.renderOrder = 5;
  return mesh;
}

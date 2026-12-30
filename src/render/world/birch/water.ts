import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, type Texture } from 'three';
import { TIME } from '../materials';
import type { Morning } from './flora';
import type { Land, Place } from './land';
import { BRIDGE, BROOK, POND, WATER_Y } from './layout';

const CELL = 7;

/** Pond and brook: one still sheet that mirrors the sky and, low above the shore, the gold of the wood. */
export function buildWater(land: Land, noise: Texture, mirror: Texture, morning: Morning): Mesh {
  const pos: number[] = [], idx: number[] = [], index = new Map<number, number>(), at: Place = { s: 0, lateral: 0, dist: 0, side: 1, d: 0 };
  const vertex = (i: number, j: number): number => {
    const k = i * 8192 + j;
    let v = index.get(k);
    if (v === undefined) {
      index.set(k, (v = pos.length / 3));
      pos.push(i * CELL, WATER_Y, j * CELL);
    }
    return v;
  };
  const xs = [...BROOK.map((b) => b.x), POND.x - POND.rx], zs = [...BROOK.map((b) => b.z), POND.z - POND.rz];
  for (let i = Math.floor(Math.min(...xs) / CELL) - 3; i <= Math.max(...xs) / CELL + 3; i++)
    for (let j = Math.floor(Math.min(...zs) / CELL) - 4; j <= Math.max(...zs) / CELL + 7; j++) {
      const x = (i + 0.5) * CELL, z = (j + 0.5) * CELL;
      if (land.shore(x, z) > CELL * 0.9) {
        // Under the bridge there is no land that would hide the end of the water: it goes on to the walls.
        const { s, d } = land.nearest(x, z, at);
        if (d > CELL || s < BRIDGE.from - CELL || s > BRIDGE.to + CELL) continue;
      }
      const a = vertex(i, j), b = vertex(i, j + 1), c = vertex(i + 1, j + 1), d = vertex(i + 1, j);
      idx.push(a, b, c, a, c, d);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const m = new MeshBasicMaterial();
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime: TIME, noiseMap: { value: noise }, mirrorMap: { value: mirror }, uSunDir: { value: morning.dir }, uSunLight: { value: morning.sun } });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWorld;').replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvWorld = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform sampler2D noiseMap;\nuniform samplerCube mirrorMap;\nuniform vec3 uSunDir;\nuniform vec3 uSunLight;\nvarying vec3 vWorld;')
      .replace('#include <map_fragment>', /* glsl */ `
	{
		vec3 eye = vWorld - cameraPosition;
		float far = length( eye );
		eye /= far;
		vec2 drift = vec2( 0.012, 0.018 ) * uTime;
		vec2 a = vec2( texture2D( noiseMap, vWorld.xz * 0.13 + drift ).r, texture2D( noiseMap, vWorld.zx * 0.11 - drift ).r ) - 0.5;
		vec3 n = normalize( vec3( a.x * 0.085, 1.0, a.y * 0.085 ) ), ray = reflect( eye, n );
		ray.y = abs( ray.y );
		// Trees on the far shore stand upside down in the water: a ragged edge around the horizon.
		float turn = atan( ray.x, ray.z ), crowns = 0.20 + 0.16 * texture2D( noiseMap, vec2( turn * 1.4, 0.3 ) ).r + 0.05 * texture2D( noiseMap, vec2( turn * 6.0, 0.7 ) ).r;
		float against = max( dot( normalize( vec3( ray.x, 0.0, ray.z ) ), normalize( vec3( uSunDir.x, 0.0, uSunDir.z ) ) ), 0.0 );
		vec3 wood = mix( vec3( 0.20, 0.115, 0.03 ), vec3( 0.52, 0.30, 0.075 ), texture2D( noiseMap, vec2( turn * 3.1, ray.y * 1.7 ) ).r ) * ( 0.7 + 0.9 * against );
		vec3 seen = mix( wood, textureCube( mirrorMap, ray ).rgb, smoothstep( crowns - 0.03, crowns + 0.03, ray.y ) );
		float fresnel = 0.04 + 0.96 * pow( 1.0 - max( - eye.y, 0.0 ), 4.0 );
		diffuseColor.rgb = mix( vec3( 0.030, 0.034, 0.024 ), seen, clamp( fresnel, 0.0, 1.0 ) ) + uSunLight * 9.0 * pow( max( dot( ray, uSunDir ), 0.0 ), 420.0 );
	}`);
  };
  m.customProgramCacheKey = () => 'birch-water';
  const mesh = new Mesh(g, m);
  mesh.name = 'water';
  mesh.matrixAutoUpdate = false;
  return mesh;
}

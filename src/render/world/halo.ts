import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, MeshBasicMaterial } from 'three';

export interface Halo {
  x: number;
  y: number;
  z: number;
  size: number;
  /** Linear RGB in the middle. */
  colour: readonly [number, number, number];
  /** Rotation about Y. */
  turn?: number;
  /** Height as a multiple of the width. */
  tall?: number;
}

/** Upright discs that fade from the middle to the rim. */
export function haloGeometry(list: readonly Halo[], sides = 8): BufferGeometry {
  const pos: number[] = [], col: number[] = [];
  for (const { x, y, z, size, colour, turn = 0, tall = 1 } of list)
    for (let k = 0; k < sides; k++) {
      const rim = (i: number): [number, number, number] => {
        const a = (i / sides) * Math.PI * 2;
        return [x + Math.cos(turn) * Math.cos(a) * size, y + Math.sin(a) * size * tall, z + Math.sin(turn) * Math.cos(a) * size];
      };
      pos.push(x, y, z, ...rim(k), ...rim(k + 1));
      col.push(...colour, 0, 0, 0, 0, 0, 0);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  g.computeBoundingSphere();
  return g;
}

/** Additive light for haloGeometry: needs no light source and no texture. */
export function halo(): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: false });
  m.onBeforeCompile = (shader) => {
    // Squaring the linear fade makes it round and soft.
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n\tdiffuseColor.rgb *= vColor.rgb;');
  };
  m.customProgramCacheKey = () => 'halo';
  return m;
}

import { Color, CustomBlending, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, OneFactor, OneMinusSrcAlphaFactor, RedFormat, RepeatWrapping, ShaderChunk, UnsignedByteType, Vector2, Vector3, Vector4, type Texture, type WebGLProgramParametersWithUniforms } from 'three';
import { makeRng } from '../../core/math';
import type { StreetLight } from '../street';
import { carAtlas } from './atlas';
import { DIRT_FRAGMENT, DIRT_FRAGMENT_HEAD, DIRT_VERTEX, DIRT_VERTEX_HEAD, splashTexture } from './dirt';
import { dress, liveryUniforms, paintLivery, type LiveryUniforms } from './livery';
import { Kind } from './parts';

/**
 * One material for everything solid on a car and one for its glass. What a surface is made of
 * comes from the vertices (merge.ts), so a whole car takes about ten draw calls.
 *
 * Reflections are the sunset sky with two additions that make the paint come alive while the
 * car moves: a wall of trees beside the road that slides through the paint, and in a tunnel
 * the row of lamps on the ceiling.
 */

let trees: DataTexture | null = null;

/** Tileable smooth noise: how high the trees reach in a direction. */
function treeNoise(): DataTexture {
  if (trees) return trees;
  const n = 64, data = new Uint8Array(n * n), rng = makeRng(5);
  const grid = (m: number): ((x: number, y: number) => number) => {
    const g = Array.from({ length: m * m }, rng);
    return (x, y) => {
      const fx = (x / n) * m, fy = (y / n) * m, ix = Math.floor(fx), iy = Math.floor(fy);
      const s = (t: number): number => t * t * (3 - 2 * t);
      const tx = s(fx - ix), ty = s(fy - iy);
      const at = (i: number, j: number): number => g[((j + m) % m) * m + ((i + m) % m)];
      return (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty;
    };
  };
  const a = grid(5), b = grid(13), c = grid(31);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) data[y * n + x] = 255 * (0.45 * a(x, y) + 0.33 * b(x, y) + 0.22 * c(x, y));
  trees = new DataTexture(data, n, n, RedFormat, UnsignedByteType);
  trees.wrapS = trees.wrapT = RepeatWrapping;
  trees.magFilter = LinearFilter;
  trees.minFilter = LinearMipmapLinearFilter;
  trees.generateMipmaps = true;
  trees.needsUpdate = true;
  return trees;
}

const VERTEX_HEAD = /* glsl */ `
attribute vec4 surf;
attribute float kind;
uniform vec3 uPaint;
uniform vec2 uFinish;
uniform float uGlow[ 6 ];
varying vec4 vSurf;
varying float vGlow;`;

const VERTEX_COLOR = /* glsl */ `
	vSurf = surf;
	int circuit = int( kind + 0.5 );
	vGlow = uGlow[ circuit ];
	if ( circuit == ${Kind.Paint} ) {
		vColor.rgb = uPaint;
		vSurf.xy = uFinish;
	}`;

const FRAGMENT_HEAD = /* glsl */ `
uniform float uSunVis;
uniform vec3 uCar;
uniform vec4 uTunnel;
uniform sampler2D uTrees;
uniform vec3 uAround;
uniform vec3 uLamp;
uniform vec4 uRow;
uniform vec3 uRowTint;
varying vec4 vSurf;
varying float vGlow;

/* What stands between a reflected ray and the sky. */
vec3 surroundings( const in vec3 r ) {
	float flat_ = max( length( r.xz ), 1e-3 );
	vec2 hit = uCar.xz + r.xz / flat_ * 13.0;
	float top = 0.04 + 0.62 * texture2D( uTrees, hit / 46.0 ).r;
	float open = smoothstep( top - 0.10, top + 0.05, r.y / flat_ );
	vec3 k = mix( vec3( 0.30, 0.27, 0.25 ), vec3( 1.0 ), max( open, step( r.y, -0.02 ) ) );
	if ( uTunnel.w > 0.0 ) {
		/* Two rows of lamps 4.4 m above the car and 6.2 m to the sides, 12 m apart along uTunnel.xy. */
		vec2 p = r.xz / max( r.y, 0.05 ) * 4.4;
		float along = fract( ( dot( p, uTunnel.xy ) + uTunnel.z ) / 12.0 ) - 0.5;
		float across = abs( abs( dot( p, vec2( uTunnel.y, - uTunnel.x ) ) ) - 6.2 );
		float lamp = smoothstep( 0.13, 0.06, abs( along ) ) * smoothstep( 0.9, 0.3, across ) * step( 0.05, r.y );
		k = mix( k, vec3( 0.12 ) + lamp * vec3( 30.0, 18.0, 8.0 ), uTunnel.w );
	}
	return k;
}

/* What shines along a street at night: two rows of lamps above, shop windows and neon beside the car. */
vec3 streetLights( const in vec3 r ) {
	if ( uRow.w <= 0.0 ) return vec3( 0.0 );
	float flat_ = max( length( r.xz ), 1e-3 );
	vec2 p = r.xz / max( r.y, 0.05 ) * uRow.x;
	float along = ( fract( ( dot( p, uTunnel.xy ) + uTunnel.z ) / uRow.z ) - 0.5 ) * uRow.z;
	float across = abs( abs( dot( p, vec2( uTunnel.y, - uTunnel.x ) ) ) - uRow.y );
	float lamp = smoothstep( 1.9, 0.3, abs( along ) ) * smoothstep( 1.7, 0.2, across ) * smoothstep( 0.12, 0.3, r.y );
	vec2 wall = uCar.xz + r.xz / flat_ * 10.0;
	float up = r.y / flat_ * 10.0;
	float n = texture2D( uTrees, wall / 61.0 ).r, m = texture2D( uTrees, wall.yx / 23.0 + 0.37 ).r;
	float shop = smoothstep( 0.47, 0.55, m ) * smoothstep( -0.6, 0.0, up ) * smoothstep( 3.2, 2.4, up );
	float neon = smoothstep( 0.56, 0.62, n ) * smoothstep( 3.6, 4.0, up ) * smoothstep( 5.6, 5.0, up );
	vec3 tube = m < 0.45 ? vec3( 1.0, 0.06, 0.35 ) : m < 0.55 ? vec3( 0.05, 0.75, 1.0 ) : vec3( 1.0, 0.42, 0.06 );
	return uRow.w * ( 9.0 * lamp * uRowTint + 0.9 * shop * vec3( 1.0, 0.72, 0.46 ) + 1.5 * neon * tube );
}`;

function replace(src: string, what: string, by: string): string {
  if (!src.includes(what)) console.warn(`three.js changed its shaders: "${what.slice(0, 40)}" not found, cars will look different`);
  return src.replace(what, by);
}

/** Uniforms of one car, shared by its two materials. */
interface Uniforms extends LiveryUniforms {
  uSunVis: { value: number };
  uPaint: { value: Color };
  uFinish: { value: Vector2 };
  uGlow: { value: number[] };
  uCar: { value: Vector3 };
  uTunnel: { value: Vector4 };
  uTrees: { value: Texture };
  /** Only for streets at night: light from all sides, the lamp above, and what the paint mirrors. */
  uAround: { value: Color };
  uLamp: { value: Color };
  uRow: { value: Vector4 };
  uRowTint: { value: Color };
  /** Only for cars that can get dirty, see dirt.ts. */
  uDirt?: { value: number };
  uMeasure?: { value: Vector3 };
  uSplash?: { value: Texture };
}

function patch(shader: WebGLProgramParametersWithUniforms, uniforms: Uniforms, glass: boolean): void {
  Object.assign(shader.uniforms, uniforms);
  let vs = shader.vertexShader, fs = shader.fragmentShader;
  vs = replace(vs, '#include <common>', `#include <common>${VERTEX_HEAD}`);
  vs = replace(vs, '#include <color_vertex>', `#include <color_vertex>${VERTEX_COLOR}`);
  // Irradiance first, then the first return inside getIBLRadiance.
  const env = ShaderChunk.envmap_physical_pars_fragment
    .replace('return PI * envMapColor.rgb * envMapIntensity;', 'return PI * envMapColor.rgb * envMapIntensity * 0.5;')
    .replace(/(vec3 getIBLRadiance\([\s\S]*?)return envMapColor\.rgb \* envMapIntensity;/, '$1return envMapColor.rgb * envMapIntensity * ( 2.0 * vSurf.z ) * surroundings( reflectVec ) + streetLights( reflectVec ) * vSurf.z;');
  if (!env.includes('surroundings(')) console.warn('three.js changed its environment chunk: cars lose moving reflections');
  // The hemisphere light is in both halves here: what the paint scatters and what it mirrors.
  const lights = `${ShaderChunk.lights_fragment_begin.replace(
    'getDirectionalLightInfo( directionalLight, directLight );',
    'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= uSunVis * uLamp;',
  )}\n#if defined( RE_IndirectDiffuse )\n\tirradiance *= uAround;\n#endif\n#if defined( RE_IndirectSpecular )\n\tradiance *= uAround;\n#endif`;
  fs = replace(fs, '#include <common>', `#include <common>${FRAGMENT_HEAD}`);
  fs = replace(fs, '#include <envmap_physical_pars_fragment>', env);
  fs = replace(fs, '#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;');
  fs = replace(fs, '#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;');
  fs = replace(fs, '#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vGlow;');
  fs = replace(fs, '#include <lights_fragment_begin>', lights);
  fs = replace(fs, '#include <aomap_fragment>', '#include <aomap_fragment>\n\treflectedLight.indirectDiffuse *= vSurf.w;\n\treflectedLight.indirectSpecular *= 0.35 + 0.65 * vSurf.w;');
  if (glass)
    // Highlights stay at full strength however clear the pane is; far away it turns solid.
    fs = replace(fs, '#include <opaque_fragment>', /* glsl */ `
	float pane = mix( diffuseColor.a, 1.0, smoothstep( 45.0, 130.0, length( vViewPosition ) ) );
	gl_FragColor = vec4( totalSpecular + totalDiffuse * pane, pane );`);
  if (uniforms.uDirt) {
    vs = replace(vs, VERTEX_HEAD, VERTEX_HEAD + DIRT_VERTEX_HEAD);
    vs = replace(vs, VERTEX_COLOR, VERTEX_COLOR + DIRT_VERTEX);
    fs = replace(fs, 'diffuseColor.rgb * vGlow', 'lampTint * vGlow');
    // From here on the surface is what the dirt left of it.
    fs = fs.replaceAll('vSurf.', 'vSkin.');
    fs = replace(fs, FRAGMENT_HEAD, FRAGMENT_HEAD + DIRT_FRAGMENT_HEAD);
    fs = replace(fs, '#include <color_fragment>', `#include <color_fragment>${DIRT_FRAGMENT}`);
  }
  shader.vertexShader = vs;
  shader.fragmentShader = fs;
  if (!glass) paintLivery(shader);
}

/** What a car that can get dirty has to say about its shape, m. */
export interface Measure {
  halfBase: number;
  radius: number;
  screen: number;
}

export class CarMaterials {
  readonly solid: MeshStandardMaterial;
  readonly glass: MeshStandardMaterial;
  private readonly uniforms: Uniforms;

  /** `measure` makes a car that can get dirty: it has shader programs of its own. */
  constructor(paint: string, metallic: boolean, environment: Texture | null, measure?: Measure) {
    this.uniforms = {
      ...liveryUniforms(paint),
      uSunVis: { value: 1 },
      uPaint: { value: new Color(paint) },
      uFinish: { value: new Vector2(metallic ? 0.27 : 0.17, metallic ? 0.42 : 0) },
      uGlow: { value: [0, 0, 0, 0, 0, 0] },
      uCar: { value: new Vector3() },
      uTunnel: { value: new Vector4(0, 1, 0, 0) },
      uTrees: { value: treeNoise() },
      uAround: { value: new Color(1, 1, 1) },
      uLamp: { value: new Color(1, 1, 1) },
      uRow: { value: new Vector4(8, 6, 30, 0) },
      uRowTint: { value: new Color(1, 1, 1) },
      ...(measure && { uDirt: { value: 0 }, uMeasure: { value: new Vector3(measure.halfBase, measure.radius, measure.screen) }, uSplash: { value: splashTexture() } }),
    };
    const base = { map: carAtlas(), vertexColors: true, envMap: environment };
    this.solid = new MeshStandardMaterial({ ...base, name: 'car' });
    this.glass = new MeshStandardMaterial({ ...base, name: 'car-glass', transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor });
    this.solid.onBeforeCompile = (s) => patch(s, this.uniforms, false);
    this.glass.onBeforeCompile = (s) => patch(s, this.uniforms, true);
    const key = measure ? '-dirt' : '';
    this.solid.customProgramCacheKey = () => `car-solid${key}`;
    this.glass.customProgramCacheKey = () => `car-glass${key}`;
    this.setLamps(false, false);
  }

  setPaint(color: string, metallic: boolean): void {
    dress(this.uniforms, color);
    this.uniforms.uPaint.value.set(color);
    this.uniforms.uFinish.value.set(metallic ? 0.27 : 0.17, metallic ? 0.42 : 0);
  }

  /** `ambient` scales reflections, `sun` the direct light. Lamps look brighter where it is darker. */
  setLight(ambient: number, sun: number): void {
    this.uniforms.uSunVis.value = sun;
    this.solid.envMapIntensity = this.glass.envMapIntensity = ambient;
    this.uniforms.uTunnel.value.w = Math.min(1, Math.max(0, (1 - ambient) / 0.7));
  }

  /** A street at night instead: what its lamps do to this car, see street.ts. */
  setStreet({ around, lamp, row, rowColour, phase }: StreetLight): void {
    const u = this.uniforms;
    u.uSunVis.value = 1;
    u.uAround.value.setRGB(...around);
    u.uLamp.value.setRGB(...lamp);
    u.uRow.value.set(...row);
    u.uRowTint.value.setRGB(...rowColour);
    u.uTunnel.value.z = phase;
    u.uTunnel.value.w = 0;
    this.solid.envMapIntensity = this.glass.envMapIntensity = 1;
  }

  /** 0 clean .. 1 as dirty as it gets. Does nothing to a car without the gravel kit. */
  setDirt(dirt: number): void {
    if (this.uniforms.uDirt) this.uniforms.uDirt.value = dirt;
  }

  setLamps(brake: boolean, reverse: boolean): void {
    const g = this.uniforms.uGlow.value;
    g[Kind.Tail] = brake ? 4.2 : 0.55;
    g[Kind.Head] = 1.5;
    g[Kind.Reverse] = reverse ? 2.6 : 0.03;
    g[Kind.Amber] = 0.1;
  }

  /** Where the car is and where it points, for the reflections. `travelled` is any distance that grows with the drive. */
  setPlace(x: number, y: number, z: number, dirX: number, dirZ: number, travelled: number): void {
    this.uniforms.uCar.value.set(x, y, z);
    const t = this.uniforms.uTunnel.value;
    t.set(dirX, dirZ, travelled, t.w);
  }

  dispose(): void {
    this.solid.dispose();
    this.glass.dispose();
  }
}

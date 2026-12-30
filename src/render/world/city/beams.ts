import {
  AdditiveBlending, BufferAttribute, DynamicDrawUsage, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, Mesh, OrthographicCamera, Scene, ShaderMaterial, Vector4, WebGLRenderTarget,
  type IUniform, type Material, type Vector3, type WebGLRenderer,
} from 'three';
import type { CarAtNight } from '../../street';

/** Side of the square of road that car lamps can light, m, and its picture in pixels. */
const SIDE = 176, PIXELS = 256;
const MOST = 12;
/** Share of the headlights that is lost to an eye behind them. */
const AWAY = 0.6;

export interface BeamUniforms extends Record<string, IUniform> {
  beams: IUniform;
  beamBox: IUniform<Vector4>;
}

/** GLSL: light of all car lamps on the ground at world x, z. */
export const BEAM_LIGHT = /* glsl */ `
  uniform sampler2D beams;
  uniform vec4 beamBox;
  vec3 beamAt( vec2 p ) {
    vec2 q = ( p - beamBox.xy ) * beamBox.z;
    float edge = max( abs( q.x ), abs( q.y ) );
    if ( edge > 0.5 ) return vec3( 0.0 );
    // Out at the edge of the picture the light fades instead of ending in a line.
    vec3 b = texture2D( beams, q + 0.5 ).rgb * ( beamBox.w * ( 1.0 - smoothstep( 0.46, 0.5, edge ) ) );
    // Lamps of five cars on the same spot: light grey tarmac, not a white hole.
    return b / ( 1.0 + 0.12 * max( b.r, b.g ) );
  }
  // A pale wall right in front of the lamps needs less than tarmac does.
  vec3 beamOnWall( vec2 p ) {
    vec3 b = beamAt( p );
    return b / ( 1.0 + 0.3 * max( b.r, b.g ) );
  }`;

/**
 * Headlights and tail lamps of all cars, drawn from above into a small picture of the road
 * around the player. Every surface of the street looks its light up there, so a dozen cars
 * cost as much as one and nothing needs a real light source.
 */
export class Beams {
  readonly uniforms: BeamUniforms;
  private readonly target = new WebGLRenderTarget(PIXELS, PIXELS, { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera();
  private readonly place: InstancedBufferAttribute;
  /** Strength of the tail lamps and of the headlights. */
  private readonly power: InstancedBufferAttribute;
  private readonly quads: InstancedBufferGeometry;

  constructor() {
    this.uniforms = { beams: { value: this.target.texture }, beamBox: { value: new Vector4(0, 0, 1 / SIDE, 13) } };
    const g = (this.quads = new InstancedBufferGeometry());
    // Two rectangles per car in its own frame, metres: x to the left, y ahead. z tells them apart.
    const rect = (x: number, y0: number, y1: number, k: number): number[] => [-x, y0, k, x, y0, k, x, y1, k, -x, y0, k, x, y1, k, -x, y1, k];
    g.setAttribute('position', new BufferAttribute(new Float32Array([...rect(17, 1.2, 64, 0), ...rect(4.5, -13, -1.2, 1)]), 3));
    this.place = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4);
    this.power = new InstancedBufferAttribute(new Float32Array(MOST * 2), 2);
    for (const [name, a] of [['place', this.place], ['power', this.power]] as const) {
      a.setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
    }
    g.instanceCount = 0;
    const mesh = new Mesh(g, new ShaderMaterial({
      name: 'beams', depthTest: false, depthWrite: false, transparent: true, blending: AdditiveBlending, side: 2,
      uniforms: { beamBox: this.uniforms.beamBox },
      vertexShader: /* glsl */ `
        attribute vec4 place;
        attribute vec2 power;
        uniform vec4 beamBox;
        varying vec3 vSpot;
        varying vec2 vPower;
        void main() {
          vSpot = position;
          vPower = power;
          vec2 p = place.xy + place.zw * position.y + vec2( place.w, - place.z ) * position.x;
          gl_Position = vec4( ( p - beamBox.xy ) * beamBox.z * 2.0, 0.0, 1.0 );
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vSpot;
        varying vec2 vPower;
        void main() {
          vec3 c;
          if ( vSpot.z < 0.5 ) {
            float e = 0.0;
            // Two lamps: a pool of light in front of the car, a weak spill to the sides and a narrow reach far ahead.
            for ( int i = 0; i < 2; i ++ ) {
              vec2 d = vec2( vSpot.x - ( i == 0 ? 0.66 : -0.66 ), vSpot.y - 1.2 );
              float r = length( d ), a = d.x / max( r, 0.1 );
              float pool = exp( - a * a * 26.0 ) * smoothstep( 1.5, 8.0, r ) * exp( - max( 0.0, r - 8.0 ) / 13.0 );
              float spill = 0.13 * exp( - a * a * 3.0 ) * smoothstep( 1.0, 5.0, r ) * exp( - r / 13.0 );
              float reach = 0.17 * exp( - a * a * 70.0 ) * smoothstep( 6.0, 20.0, r ) * smoothstep( 62.0, 26.0, r );
              e += pool + spill + reach;
            }
            c = vec3( 1.0, 0.89, 0.70 ) * e * vPower.y;
          } else {
            vec2 d = vec2( abs( vSpot.x ) - 0.55, vSpot.y + 2.3 );
            float e = exp( - dot( d, d ) * 0.42 ) + 0.35 * exp( - d.x * d.x * 0.3 - d.y * d.y * 0.045 );
            c = vec3( 1.0, 0.035, 0.012 ) * e * vPower.x;
          }
          gl_FragColor = vec4( c * smoothstep( 17.0, 12.0, abs( vSpot.x ) ), 1.0 );
        }`,
    }));
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  /** Takes the cars of the coming frame and where the picture should be. */
  aim(cars: readonly CarAtNight[], focus: Vector3, ahead: Vector3): void {
    const { place, power } = this, n = Math.min(MOST, cars.length), step = SIDE / PIXELS;
    const { value: box } = this.uniforms.beamBox;
    // Half of the way ahead is where the camera looks, the other half where the watched car shines: a camera in front of it looks the other way.
    let near = Infinity, dirX = ahead.x, dirZ = ahead.z;
    for (const c of cars) {
      const d = (c.x - focus.x) ** 2 + (c.z - focus.z) ** 2;
      if (d >= near) continue;
      near = d;
      dirX = c.dirX;
      dirZ = c.dirZ;
    }
    // In whole pixels, or the light would shimmer.
    box.x = Math.round((focus.x + (ahead.x + dirX) * 20) / step) * step;
    box.y = Math.round((focus.z + (ahead.z + dirZ) * 20) / step) * step;
    for (let i = 0; i < n; i++) {
      const c = cars[i];
      place.setXYZW(i, c.x, c.z, c.dirX, c.dirZ);
      // Wet tarmac throws light on, not back: lamps that shine the way the camera looks show little on the road, those that come towards it a lot.
      const along = ahead.x * c.dirX + ahead.z * c.dirZ;
      power.setXY(i, c.brake ? 0.15 : 0.035, 1 - AWAY * (0.5 + 0.5 * along));
    }
    place.needsUpdate = power.needsUpdate = true;
    this.quads.instanceCount = n;
  }

  render(renderer: WebGLRenderer): void {
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
  }
}

/** Adds the light of car lamps to a Lambert material that was patched already. `upright`: a fence, a sign, a person, not the road. */
export function litByCars<T extends Material>(material: T, uniforms: BeamUniforms, upright = false): T {
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStreet;')
      .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
	{
		vec4 place = vec4( transformed, 1.0 );
		#ifdef USE_INSTANCING
			place = instanceMatrix * place;
		#endif
		vStreet = ( modelMatrix * place ).xyz;
	}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vStreet;\n${BEAM_LIGHT}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n\treflectedLight.directDiffuse += ${upright ? 'beamOnWall' : 'beamAt'}( vStreet.xz ) * diffuseColor.rgb;`);
  };
  material.customProgramCacheKey = () => `${key} beams${upright ? ' upright' : ''}`;
  return material;
}

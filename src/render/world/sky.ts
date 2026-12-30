import {
  BackSide, CubeCamera, HalfFloatType, LessEqualDepth, LinearFilter, LinearMipmapLinearFilter, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, WebGLCubeRenderTarget,
  type IUniform, type Texture, type TextureDataType, type WebGLRenderer,
} from 'three';
import { AIR } from './materials';

/**
 * Skies are painted by a shader once and baked into cube maps: one that is drawn every frame,
 * one that the road mirrors and one, prefiltered, for the cars. This file knows how; what the
 * sky looks like belongs to each world.
 */

/** Smooth noise for painters of skies. */
export const SKY_NOISE = /* glsl */ `
      float hash( vec2 p ) { return fract( sin( dot( p, vec2( 41.3, 289.1 ) ) ) * 43758.5453 ); }
      float noise( vec2 p ) {
        vec2 i = floor( p ), f = fract( p );
        f = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );
        return mix( mix( hash( i ), hash( i + vec2( 1, 0 ) ), f.x ), mix( hash( i + vec2( 0, 1 ) ), hash( i + vec2( 1, 1 ) ), f.x ), f.y );
      }
      float fbm( vec2 p ) {
        float a = 0.5, v = 0.0;
        for ( int i = 0; i < 6; i ++ ) {
          v += a * noise( p );
          p = mat2( 0.8, 0.6, -0.6, 0.8 ) * p * 2.07 + 11.3;
          a *= 0.5;
        }
        return v;
      }`;

/** A ball around the eye whose fragment shader paints a direction, `vRay`. Only for baking. */
export function painting(uniforms: Record<string, IUniform>, fragmentShader: string): Mesh {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vRay;
      void main() {
        vRay = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }`,
    fragmentShader,
  });
  return new Mesh(new SphereGeometry(10, 32, 20), material);
}

const discard = (painted: Mesh): void => {
  painted.geometry.dispose();
  (painted.material as ShaderMaterial).dispose();
};

/** Renders a painted sky into a cube map once and throws the painting away. */
export function bakeCube(renderer: WebGLRenderer, size: number, type: TextureDataType, painted: Mesh, blurred = false): Texture {
  const target = new WebGLCubeRenderTarget(size, { type, minFilter: blurred ? LinearMipmapLinearFilter : LinearFilter, magFilter: LinearFilter, generateMipmaps: blurred });
  const scene = new Scene();
  scene.add(painted);
  new CubeCamera(0.1, 50, target).update(renderer, scene);
  discard(painted);
  return target.texture;
}

/** The sky as the road mirrors it. Smaller mip levels stand for rougher tarmac. */
export const bakeMirror = (renderer: WebGLRenderer, painted: Mesh): Texture => bakeCube(renderer, 128, HalfFloatType, painted, true);

/** Prefiltered sky for the reflections on cars. */
export function bakeEnvironment(renderer: WebGLRenderer, painted: Mesh): Texture {
  const scene = new Scene();
  scene.add(painted);
  const pmrem = new PMREMGenerator(renderer);
  const target = pmrem.fromScene(scene, 0.008, 0.1, 50);
  pmrem.dispose();
  discard(painted);
  return target.texture;
}

/** The sky that is drawn. After everything opaque, so hidden sky costs nothing. `vertex` may fill varyings from `position`. */
export function skyDome(uniforms: Record<string, IUniform>, pars: string, vertex: string, fragmentShader: string): Mesh<SphereGeometry, ShaderMaterial> {
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    depthFunc: LessEqualDepth,
    uniforms: { ...uniforms, uAir: AIR },
    vertexShader: /* glsl */ `
      ${pars}
      varying vec3 vRay;
      void main() {
        vRay = position;
        ${vertex}
        // Rotation only, pinned to the far plane: the sky stays infinitely far away.
        gl_Position = projectionMatrix * vec4( mat3( modelViewMatrix ) * position, 1.0 );
        gl_Position.z = gl_Position.w * 0.999999;
      }`,
    fragmentShader,
  });
  const mesh = new Mesh(new SphereGeometry(10, 24, 16), material);
  mesh.name = 'sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = 1000;
  return mesh;
}

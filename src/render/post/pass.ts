import {
  BufferAttribute, BufferGeometry, GLSL3, LinearFilter, Mesh, NoBlending, OrthographicCamera, RawShaderMaterial, SRGBColorSpace, WebGLRenderTarget,
  type Camera, type IUniform, type Scene, type ShaderMaterialParameters, type WebGLRenderer,
} from 'three';

const camera = new OrthographicCamera();

/**
 * A target that takes exactly what the canvas would: tone mapped sRGB in 8 bits. three picks
 * its shader variants by output, so with this mark every program works for both and changing
 * the look compiles nothing.
 */
export function screenTarget(width: number, height: number, samples: number): WebGLRenderTarget {
  const t = new WebGLRenderTarget(width, height, { samples, minFilter: LinearFilter, magFilter: LinearFilter, colorSpace: SRGBColorSpace, internalFormat: 'RGBA8', resolveDepthBuffer: false });
  (t as WebGLRenderTarget & { isXRRenderTarget?: boolean }).isXRRenderTarget = true;
  return t;
}

/** Pictures a world needs before it is drawn itself, such as reflections: a scene may bring a function in `userData.before`. */
export function before(scene: Scene, camera: Camera, width: number, height: number): void {
  (scene.userData.before as ((camera: Camera, width: number, height: number) => void) | undefined)?.(camera, width, height);
}

/** One fragment shader over the whole target. `uv` runs 0..1, the result goes to `outColor`. */
export class Pass {
  private readonly mesh: Mesh<BufferGeometry, RawShaderMaterial>;
  readonly uniforms: Record<string, IUniform>;

  /** `vertex` adds declarations and a `void perFrame()` that runs once per corner instead of once per pixel. */
  constructor(uniforms: Record<string, IUniform>, fragment: string, parameters: ShaderMaterialParameters = {}, vertex = 'void perFrame() {}') {
    // A single triangle that covers the screen: no seam along a diagonal.
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const material = new RawShaderMaterial({
      glslVersion: GLSL3,
      depthTest: false,
      depthWrite: false,
      blending: NoBlending,
      toneMapped: false,
      ...parameters,
      uniforms,
      vertexShader: /* glsl */ `
        precision highp float;
        precision highp int;
        in vec3 position;
        out vec2 uv;
        ${vertex}
        void main() {
          perFrame();
          uv = position.xy * 0.5 + 0.5;
          gl_Position = vec4( position.xy, 0.0, 1.0 );
        }`,
      fragmentShader: `precision highp float;\nprecision highp int;\nin vec2 uv;\nout vec4 outColor;\n${fragment}`,
    });
    this.uniforms = uniforms;
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }

  render(renderer: WebGLRenderer, target: WebGLRenderTarget | null): void {
    renderer.setRenderTarget(target);
    renderer.render(this.mesh, camera);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

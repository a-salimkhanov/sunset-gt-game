import {
  FogExp2, LinearFilter, LinearMipmapLinearFilter, Mesh, NearestFilter, LinearMipmapNearestFilter, NearestMipmapNearestFilter, Texture, Vector2, Vector3, Vector4,
  type Camera, type MagnificationTextureFilter, type Material, type MinificationTextureFilter, type Scene, type WebGLRenderer,
} from 'three';
import { breathe, type Air } from '../world/materials';
import type { PostPipeline } from './index';
import { Pass, before, screenTarget } from './pass';
import { warm } from './warm';

/** Lines of the picture we aim for; the real number divides the canvas height evenly. */
const LINES = 256;
/** Longest texture side the console would have had room for. */
const TEXELS = 128;
/** Share of affine texture mapping. Full strength bends long quads too much to drive by. */
const AFFINE = 0.55;
/** The haze closes in, as it had to. */
const FOG = 2.7;

/** What three keeps per program; its typings leave out the uniforms. */
interface Program {
  name: string;
  program: WebGLProgram;
  getUniforms(): { setValue(gl: WebGL2RenderingContext, name: string, value: Vector4): void };
}

interface Filters {
  min: MinificationTextureFilter;
  mag: MagnificationTextureFilter;
  anisotropy: number;
}

/**
 * The picture of a 1999 console on a tube television: about 270 lines, vertices that
 * sit on whole pixels, textures that swim a little, 15-bit colour with the ordered
 * dither of the original chip, and faint scan lines.
 *
 * Switching is immediate: vertex snapping is one uniform in every shader (see
 * world/materials.ts) and texture filters are changed in place, so nothing compiles
 * and nothing is uploaded again.
 */
export class RetroPipeline implements PostPipeline {
  readonly name = '1999';
  private target = screenTarget(4, 4, 0);
  private readonly grid = new Vector4();
  private readonly styled = new Map<Texture, Filters>();
  private programs = new WeakSet<object>();
  private readonly sun = new Vector3();
  private frame = 0;
  private uploaded = 0;

  private readonly tube = new Pass(
    { map: { value: null }, size: { value: new Vector2(4, 4) }, scale: { value: 4 }, sun: { value: new Vector3() } },
    /* glsl */ `
    uniform sampler2D map;
    uniform vec2 size;
    uniform float scale;
    uniform vec3 sun;
    flat in float glare;
    // The 4x4 matrix the original chip adds before it drops the low three bits.
    const float DITHER[16] = float[16]( -4.0, 0.0, -3.0, 1.0, 2.0, -2.0, 3.0, -1.0, -3.0, 1.0, -4.0, 0.0, 3.0, -1.0, 2.0, -2.0 );
    vec3 pixel( ivec2 p ) {
      p = clamp( p, ivec2( 0 ), ivec2( size ) - 1 );
      vec3 c = texelFetch( map, p, 0 ).rgb;
      if ( glare > 0.0 ) {
        // The glare every racing game of that year had, drawn into the picture before the dither.
        vec2 d = ( vec2( p ) + 0.5 - sun.xy ) / size.y;
        float r = length( d );
        c += ( 1.0 - c ) * glare * vec3( 1.0, 0.72, 0.42 ) * ( 0.55 * exp( - r * 9.0 ) + 0.22 * exp( - r * 2.6 ) );
      }
      ivec2 k = ivec2( p.x & 3, ( int( size.y ) - 1 - p.y ) & 3 );
      return floor( clamp( c * 255.0 + DITHER[ k.y * 4 + k.x ], 0.0, 255.0 ) / 8.0 ) / 31.0;
    }
    void main() {
      vec2 p = gl_FragCoord.xy / scale;
      ivec2 cell = ivec2( floor( p ) );
      vec2 f = p - floor( p );
      vec3 c = pixel( cell );
      // Pixels melt into each other sideways, as through a video cable.
      vec3 next = pixel( cell + ivec2( f.x < 0.5 ? -1 : 1, 0 ) );
      c = mix( c, next, 0.5 * smoothstep( 0.18, 0.5, abs( f.x - 0.5 ) ) );
      // The beam is widest where the picture is bright, so highlights fill the gaps between lines.
      float l = max( c.r, max( c.g, c.b ) );
      float gap = smoothstep( 0.18, 0.5, abs( f.y - 0.5 ) );
      c *= 1.07 - gap * mix( 0.30, 0.10, l );
      float stripe = mod( floor( gl_FragCoord.x ), 3.0 );
      c *= vec3( stripe == 0.0 ? 1.04 : 0.98, stripe == 1.0 ? 1.04 : 0.98, stripe == 2.0 ? 1.04 : 0.98 );
      vec2 v = uv - 0.5;
      outColor = vec4( c * ( 1.0 - 0.38 * dot( v, v ) ), 1.0 );
    }`,
    {},
    // Glare = the share of the sun disc that nothing hides, from nine pixels of the picture itself.
    /* glsl */ `
    uniform sampler2D map;
    uniform vec2 size;
    uniform vec3 sun;
    flat out float glare;
    void perFrame() {
      glare = 0.0;
      if ( sun.z <= 0.0 ) return;
      vec2 edge = min( sun.xy, size - sun.xy );
      for ( int i = 0; i < 9; i ++ ) {
        ivec2 p = ivec2( clamp( sun.xy + 1.5 * vec2( float( i % 3 - 1 ), float( i / 3 - 1 ) ), vec2( 0.0 ), size - 1.0 ) );
        glare += smoothstep( 0.80, 0.93, texelFetch( map, p, 0 ).g ) / 9.0;
      }
      glare *= smoothstep( -0.1 * size.y, 0.12 * size.y, min( edge.x, edge.y ) );
    }`,
  );

  constructor(private readonly renderer: WebGLRenderer) {
    renderer.info.autoReset = false;
    const size = renderer.getDrawingBufferSize(new Vector2());
    this.setSize(size.x, size.y, 1);
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    const w = Math.floor(width * pixelRatio), h = Math.floor(height * pixelRatio);
    const scale = Math.max(1, Math.round(h / LINES));
    const even = (v: number): number => Math.ceil(v / scale / 2) * 2;
    this.target.dispose();
    this.target = screenTarget(even(w), even(h), 0);
    this.tube.uniforms.map.value = this.target.texture;
    (this.tube.uniforms.size.value as Vector2).set(this.target.width, this.target.height);
    this.tube.uniforms.scale.value = scale;
    this.grid.set(this.target.width / 2, this.target.height / 2, AFFINE, 1);
    this.programs = new WeakSet();
  }

  prepare(scene: Scene, camera: Camera): void {
    warm(this.renderer, this.target, scene, camera);
  }

  render(scene: Scene, camera: Camera): void {
    const { renderer, target } = this;
    renderer.info.reset();
    renderer.toneMappingExposure = (scene.userData.exposure as number | undefined) ?? 1;
    const { sunDir, glare } = scene.userData.air as Air;
    breathe(scene.userData.air as Air);
    this.snapVertices(this.grid);
    // A texture can only be changed once three has uploaded it, so look again when there are more.
    const uploaded = renderer.info.memory.textures;
    if (this.frame++ % 20 === 0 || uploaded !== this.uploaded) this.sharpenTextures(scene);
    this.uploaded = uploaded;

    const fog = scene.fog instanceof FogExp2 ? scene.fog : null;
    const density = fog?.density ?? 0;
    if (fog) fog.density = density * FOG;
    before(scene, camera, target.width, target.height);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    if (fog) fog.density = density;

    const facing = camera.getWorldDirection(this.sun).dot(sunDir);
    this.sun.copy(sunDir).multiplyScalar(1000).add(camera.position).project(camera);
    const x = (this.sun.x * 0.5 + 0.5) * target.width, y = (this.sun.y * 0.5 + 0.5) * target.height;
    (this.tube.uniforms.sun.value as Vector3).set(x, y, glare > 0 && facing > 0.2 ? 1 : 0);
    this.tube.render(renderer, null);
  }

  /** Programs keep the value, so each one needs it only once. Shadow maps stay smooth. */
  private snapVertices(grid: Vector4): void {
    const { renderer } = this;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    for (const p of (renderer.info.programs ?? []) as unknown as Program[]) {
      if (this.programs.has(p) || p.name.startsWith('MeshD')) continue;
      this.programs.add(p);
      renderer.state.useProgram(p.program);
      p.getUniforms().setValue(gl, 'uRetro', grid);
    }
  }

  /** Hard texels and fewer of them: no new textures, the coarse mip levels are already there. */
  private sharpenTextures(scene: Scene): void {
    const maps = new Set<Texture>();
    scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      for (const m of Array.isArray(o.material) ? (o.material as Material[]) : [o.material as Material]) {
        // `userData.maps`: further pictures of a material with a shader of its own.
        for (const map of [(m as Material & { map?: Texture | null }).map, ...((m.userData.maps as Texture[] | undefined) ?? [])])
          if (map instanceof Texture && !this.styled.has(map)) maps.add(map);
      }
    });
    for (const t of maps) {
      if (!this.handle(t)) continue;
      this.styled.set(t, { min: t.minFilter, mag: t.magFilter, anisotropy: t.anisotropy });
      t.addEventListener('dispose', this.forget);
      const { width = 1, height = 1 } = (t.image ?? {}) as { width?: number; height?: number };
      const mips = t.generateMipmaps && t.minFilter === LinearMipmapLinearFilter;
      const own = t.userData.retroTexels as number | undefined;
      const texels = own ?? TEXELS;
      // Letters that shrink are blended, or they lose their strokes.
      this.apply(t, { min: mips ? (own ? LinearMipmapNearestFilter : NearestMipmapNearestFilter) : NearestFilter, mag: NearestFilter, anisotropy: 1 }, mips ? Math.max(0, Math.round(Math.log2(Math.max(width, height) / texels))) : 0);
    }
  }

  private readonly forget = (e: { target: Texture }): void => {
    this.styled.delete(e.target);
  };

  private handle(t: Texture): WebGLTexture | undefined {
    return (this.renderer.properties.get(t) as { __webglTexture?: WebGLTexture }).__webglTexture;
  }

  private apply(t: Texture, f: Filters, lod: number): void {
    const { renderer } = this;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const glFilter = (v: number): number =>
      v === LinearFilter ? gl.LINEAR : v === NearestFilter ? gl.NEAREST : v === NearestMipmapNearestFilter ? gl.NEAREST_MIPMAP_NEAREST : v === LinearMipmapNearestFilter ? gl.LINEAR_MIPMAP_NEAREST : gl.LINEAR_MIPMAP_LINEAR;
    // Keep three's own copy in step, in case it uploads the texture again.
    t.minFilter = f.min;
    t.magFilter = f.mag;
    t.anisotropy = f.anisotropy;
    const handle = this.handle(t);
    if (!handle) return;
    renderer.state.bindTexture(gl.TEXTURE_2D, handle);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, glFilter(f.min));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, glFilter(f.mag));
    gl.texParameterf(gl.TEXTURE_2D, gl.TEXTURE_MIN_LOD, lod || -1000);
    const ext = renderer.extensions.get('EXT_texture_filter_anisotropic') as EXT_texture_filter_anisotropic | null;
    if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, f.anisotropy);
    renderer.state.unbindTexture();
  }

  dispose(): void {
    this.programs = new WeakSet();
    this.snapVertices(this.grid.set(0, 0, 0, 0));
    for (const [t, original] of this.styled) {
      t.removeEventListener('dispose', this.forget);
      this.apply(t, original, 0);
    }
    this.styled.clear();
    this.target.dispose();
    this.tube.dispose();
  }
}

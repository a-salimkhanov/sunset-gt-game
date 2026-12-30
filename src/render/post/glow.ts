import { HalfFloatType, LinearFilter, Vector2, Vector3, Vector4, WebGLRenderTarget, type Camera, type Scene, type Texture, type WebGLRenderer } from 'three';
import { breathe, type Air } from '../world/materials';
import type { PostPipeline } from './index';
import { Pass, before, screenTarget } from './pass';
import { warm } from './warm';

/** Levels of the glow pyramid. The first one is a quarter of the screen height. */
const LEVELS = 5;

/**
 * The modern look. The scene is drawn once with 4x MSAA. A small glow pyramid, sun shafts
 * and a faint lens flare are made from it at a quarter of the resolution or less, and one
 * last pass puts them together on the canvas. That costs about a millisecond on top of the
 * scene. The canvas itself must not have MSAA, or every frame is resolved twice.
 */
export class GlowPipeline implements PostPipeline {
  readonly name = 'modern';
  private frame = screenTarget(4, 4, 0);
  private down: WebGLRenderTarget[] = [];
  private up: WebGLRenderTarget[] = [];
  private shafts: WebGLRenderTarget[] = [];
  private readonly size = new Vector2(4, 4);
  private readonly sun = new Vector3();

  private readonly bright = new Pass(
    { map: { value: null }, texel: { value: new Vector2() } },
    /* glsl */ `
    uniform sampler2D map;
    uniform vec2 texel;
    vec3 pick( vec2 d ) {
      vec3 c = texture( map, uv + d * texel ).rgb;
      // Squaring brings the display values back to linear light, roughly.
      c *= c;
      float l = max( c.r, max( c.g, c.b ) );
      return c * smoothstep( 0.62, 1.0, l ) / ( 0.4 + l );
    }
    void main() {
      outColor = vec4( ( pick( vec2( -1.0, -1.0 ) ) + pick( vec2( 1.0, -1.0 ) ) + pick( vec2( -1.0, 1.0 ) ) + pick( vec2( 1.0, 1.0 ) ) ) * 0.25, 1.0 );
    }`,
  );
  private readonly shrink = new Pass(
    { map: { value: null }, texel: { value: new Vector2() } },
    /* glsl */ `
    uniform sampler2D map;
    uniform vec2 texel;
    void main() {
      vec3 c = texture( map, uv ).rgb * 0.5;
      c += texture( map, uv + texel * vec2( -1.0, -1.0 ) ).rgb * 0.125;
      c += texture( map, uv + texel * vec2( 1.0, -1.0 ) ).rgb * 0.125;
      c += texture( map, uv + texel * vec2( -1.0, 1.0 ) ).rgb * 0.125;
      c += texture( map, uv + texel * vec2( 1.0, 1.0 ) ).rgb * 0.125;
      outColor = vec4( c, 1.0 );
    }`,
  );
  private readonly grow = new Pass(
    { map: { value: null }, wide: { value: null }, texel: { value: new Vector2() }, spread: { value: 1 } },
    /* glsl */ `
    uniform sampler2D map;
    uniform sampler2D wide;
    uniform vec2 texel;
    uniform float spread;
    void main() {
      vec3 c = vec3( 0.0 );
      for ( int y = -1; y <= 1; y ++ ) for ( int x = -1; x <= 1; x ++ ) {
        float w = ( x == 0 ? 2.0 : 1.0 ) * ( y == 0 ? 2.0 : 1.0 ) / 16.0;
        c += w * texture( wide, uv + texel * vec2( float( x ), float( y ) ) ).rgb;
      }
      outColor = vec4( texture( map, uv ).rgb + c * spread, 1.0 );
    }`,
  );
  /** Smears the bright sky around the sun away from it; trees and hills cut the light into shafts. */
  private readonly smear = new Pass(
    { map: { value: null }, sun: { value: new Vector2() }, reach: { value: 0.1 }, aspect: { value: 1 }, first: { value: 1 } },
    /* glsl */ `
    uniform sampler2D map;
    uniform vec2 sun;
    uniform float reach;
    uniform float aspect;
    uniform float first;
    void main() {
      vec2 hop = ( sun - uv ) * reach / 8.0;
      float jitter = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
      vec2 p = uv + hop * jitter * first;
      vec3 c = vec3( 0.0 );
      for ( int i = 0; i < 8; i ++ ) {
        vec2 d = ( p - sun ) * vec2( aspect, 1.0 );
        // Only the glow around the sun throws shafts, not every bright surface.
        float near = mix( 1.0, 1.0 / ( 1.0 + 26.0 * dot( d, d ) ), first );
        c += texture( map, p ).rgb * near;
        p += hop;
      }
      outColor = vec4( c / 8.0, 1.0 );
    }`,
  );
  private readonly add = new Pass(
    { frame: { value: null }, glow: { value: null }, shafts: { value: null }, amount: { value: new Vector4() }, sun: { value: new Vector2() }, aspect: { value: 1 } },
    /* glsl */ `
    uniform sampler2D frame;
    uniform sampler2D glow;
    uniform sampler2D shafts;
    uniform vec4 amount;
    uniform vec2 sun;
    uniform float aspect;
    float ring( vec2 centre, float r, float soft ) {
      float d = length( ( uv - centre ) * vec2( aspect, 1.0 ) );
      return smoothstep( r + soft, r, d ) * ( 0.35 + 0.65 * smoothstep( r * 0.55, r, d ) );
    }
    void main() {
      vec3 c = texture( glow, uv ).rgb * amount.x;
      if ( amount.y > 0.0 ) {
        // Shafts die out with distance, like real ones in thin haze.
        vec2 d = ( uv - sun ) * vec2( aspect, 1.0 );
        c += texture( shafts, uv ).rgb * vec3( 1.0, 0.74, 0.46 ) * amount.y / ( 1.0 + 5.0 * dot( d, d ) );
        if ( amount.z > 0.0 ) {
          // How much of the sun shows, read from the blurred frame: the flare dies behind a tree.
          float seen = amount.z * smoothstep( 0.05, 0.6, texture( glow, sun ).g );
          vec2 axis = vec2( 0.5 ) - sun;
          c += seen * vec3( 0.075, 0.032, 0.014 ) * ring( sun + axis * 0.55, 0.030, 0.006 );
          c += seen * vec3( 0.018, 0.034, 0.028 ) * ring( sun + axis * 1.30, 0.052, 0.012 );
          c += seen * vec3( 0.040, 0.016, 0.036 ) * ring( sun + axis * 1.72, 0.020, 0.004 );
        }
      }
      // Half a step of noise hides the banding of 8-bit skies.
      float n = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
      vec2 v = uv - 0.5;
      vec3 scene = texture( frame, uv ).rgb;
      // Screen the glow over the frame and hold the corners back a little.
      outColor = vec4( ( scene + sqrt( c ) * ( 1.0 - scene ) ) * ( 1.0 - amount.w * dot( v, v ) ) + ( n - 0.5 ) / 255.0, 1.0 );
    }`,
  );

  constructor(private readonly renderer: WebGLRenderer) {
    // Counters add up over all passes of a frame, so the debug hook sees the real totals.
    renderer.info.autoReset = false;
    // The shaders are small, but the first glow should not cost a frame in a race.
    const t = new WebGLRenderTarget(1, 1);
    for (const p of [this.bright, this.shrink, this.grow, this.smear, this.add]) p.render(renderer, t);
    renderer.setRenderTarget(null);
    t.dispose();
    const size = renderer.getDrawingBufferSize(new Vector2());
    this.setSize(size.x, size.y, 1);
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    const w = Math.floor(width * pixelRatio), h = Math.floor(height * pixelRatio);
    if (w === this.size.x && h === this.size.y) return;
    this.release();
    this.size.set(w, h);
    this.frame = screenTarget(w, h, 4);
    const target = (k: number): WebGLRenderTarget =>
      new WebGLRenderTarget(Math.max(2, Math.round(w / k)), Math.max(2, Math.round(h / k)), { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
    for (let i = 0; i < LEVELS; i++) this.down.push(target(4 << i));
    for (let i = 0; i < LEVELS - 1; i++) this.up.push(target(4 << i));
    this.shafts = [target(8), target(8)];
  }

  prepare(scene: Scene, camera: Camera): void {
    warm(this.renderer, this.frame, scene, camera);
  }

  render(scene: Scene, camera: Camera): void {
    const { renderer, down, up, bright, shrink, grow, smear, add } = this;
    renderer.info.reset();
    renderer.toneMappingExposure = (scene.userData.exposure as number | undefined) ?? 1;
    const { sunDir, glare, bloom } = scene.userData.air as Air;
    breathe(scene.userData.air as Air);
    before(scene, camera, this.size.x, this.size.y);
    renderer.setRenderTarget(this.frame);
    renderer.render(scene, camera);

    // Where the sun is on the screen, and how much its shafts should show.
    const facing = camera.getWorldDirection(this.sun).dot(sunDir);
    this.sun.copy(sunDir).multiplyScalar(1000).add(camera.position).project(camera);
    const sx = this.sun.x * 0.5 + 0.5, sy = this.sun.y * 0.5 + 0.5;
    const outside = Math.max(0, Math.abs(this.sun.x) - 1, Math.abs(this.sun.y) - 1);
    const shaftAmount = facing > 0.1 ? glare * Math.max(0, 1 - outside / 0.55) : 0;
    const flare = facing > 0.1 ? glare * Math.max(0, 1 - Math.max(Math.abs(this.sun.x), Math.abs(this.sun.y)) ** 4) : 0;
    const aspect = this.size.x / this.size.y;

    const auto = renderer.autoClear;
    renderer.autoClear = false;
    bright.uniforms.map.value = this.frame.texture;
    (bright.uniforms.texel.value as Vector2).set(1 / this.size.x, 1 / this.size.y);
    bright.render(renderer, down[0]);
    const texel = (p: Pass, t: Texture): void => {
      const { width, height } = t.image as { width: number; height: number };
      (p.uniforms.texel.value as Vector2).set(1 / width, 1 / height);
    };
    for (let i = 1; i < LEVELS; i++) {
      shrink.uniforms.map.value = down[i - 1].texture;
      texel(shrink, down[i - 1].texture);
      shrink.render(renderer, down[i]);
    }
    let wide = down[LEVELS - 1].texture;
    for (let i = LEVELS - 2; i >= 0; i--) {
      grow.uniforms.map.value = down[i].texture;
      grow.uniforms.wide.value = wide;
      // Wide levels carry the soft halo around the sun.
      grow.uniforms.spread.value = 0.9;
      texel(grow, wide);
      grow.render(renderer, up[i]);
      wide = up[i].texture;
    }
    if (shaftAmount > 0) {
      const u = smear.uniforms;
      (u.sun.value as Vector2).set(sx, sy);
      u.aspect.value = aspect;
      u.map.value = down[1].texture;
      u.reach.value = 0.16;
      u.first.value = 1;
      smear.render(renderer, this.shafts[0]);
      u.map.value = this.shafts[0].texture;
      u.reach.value = 0.85;
      u.first.value = 0;
      smear.render(renderer, this.shafts[1]);
    }
    add.uniforms.frame.value = this.frame.texture;
    add.uniforms.glow.value = wide;
    add.uniforms.shafts.value = this.shafts[1].texture;
    (add.uniforms.amount.value as Vector4).set(bloom, shaftAmount * 1.25, flare, 0.34);
    (add.uniforms.sun.value as Vector2).set(sx, sy);
    add.uniforms.aspect.value = aspect;
    add.render(renderer, null);
    renderer.autoClear = auto;
  }

  private release(): void {
    this.frame.dispose();
    for (const t of [...this.down, ...this.up, ...this.shafts]) t.dispose();
    this.down = [];
    this.up = [];
    this.shafts = [];
  }

  dispose(): void {
    this.release();
    this.size.set(0, 0);
    for (const p of [this.bright, this.shrink, this.grow, this.smear, this.add]) p.dispose();
  }
}

import { Color, DirectionalLight, HemisphereLight, Matrix4, type Object3D, type Texture } from 'three';

/**
 * The lights of a world as dust and stones need them: what a white sheet would throw back, linear, and the shadow map
 * of the sun. Asking the lights themselves keeps the dust right on any track.
 */
export class Daylight {
  readonly uniforms = {
    uSun: { value: new Color(1.6, 0.66, 0.2) },
    uSky: { value: new Color(0.27, 0.28, 0.42) },
    uGround: { value: new Color(0.16, 0.08, 0.05) },
    uShadow: { value: null as Texture | null },
    uShadowAt: { value: new Matrix4() },
  };
  private sun: DirectionalLight | null = null;

  constructor(world: Object3D) {
    const { uSun, uSky, uGround } = this.uniforms;
    world.traverse((o) => {
      if (o instanceof DirectionalLight) this.sun ??= o;
      else if (o instanceof HemisphereLight) {
        uSky.value.copy(o.color).multiplyScalar(o.intensity / Math.PI);
        uGround.value.copy(o.groundColor).multiplyScalar(o.intensity / Math.PI);
      }
    });
    if (this.sun) uSun.value.copy(this.sun.color).multiplyScalar(this.sun.intensity / Math.PI);
  }

  /** The shadow map of this frame: it is drawn before anything that asks here. */
  follow(): void {
    const shadow = this.sun?.shadow;
    if (!shadow?.map) return;
    this.uniforms.uShadow.value = shadow.map.depthTexture;
    this.uniforms.uShadowAt.value.copy(shadow.matrix);
  }
}

/** GLSL: 1 where the sun reaches a point, 0 in the shade. Beyond the reach of the shadow map everything is lit. */
export const SUNLIT = /* glsl */ `
  uniform highp sampler2DShadow uShadow;
  uniform mat4 uShadowAt;
  float sunlit( vec3 p ) {
    vec3 c = ( uShadowAt * vec4( p, 1.0 ) ).xyz;
    vec3 off = abs( c - 0.5 );
    if ( max( off.x, max( off.y, off.z ) ) > 0.49 ) return 1.0;
    return textureLod( uShadow, vec3( c.xy, c.z - 0.0012 ), 0.0 );
  }`;

/** GLSL: from light to the picture, for colours worked out per corner instead of per pixel. */
export const TO_SCREEN = /* glsl */ `
  #include <tonemapping_pars_fragment>
  #include <colorspace_pars_fragment>
  uniform float fogDensity;
  vec3 toScreen( vec3 c, vec3 ray ) {
    float far_ = length( ray ), s = max( dot( ray / max( far_, 1e-3 ), uAir[2] ), 0.0 );
    c = mix( c, mix( uAir[0], uAir[1], 0.10 + 0.90 * s * s * s ), 1.0 - exp( - fogDensity * far_ ) );
    return sRGBTransferOETF( vec4( filmGrade( ACESFilmicToneMapping( c ) ), 1.0 ) ).rgb;
  }`;

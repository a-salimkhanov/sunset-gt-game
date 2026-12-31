import { CustomBlending, DstColorFactor, ShaderMaterial, SrcColorFactor } from 'three';

/** Pieces of rut at once and the length of one, m: the last 600 m behind each of six cars. */
export const RUTS = { pieces: 6000, step: 1.2 };

/**
 * Wheel ruts in gravel, for `Skids`. They have no colour of their own: twice the product with what is there darkens the
 * swept bottom and lifts the pale edges, so a rut fits any road, in the sun and in the shade.
 */
export const rutMaterial = (): ShaderMaterial =>
  new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: DstColorFactor,
    blendDst: SrcColorFactor,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
    vertexShader: /* glsl */ `
      attribute vec2 tone;
      varying vec3 vRut;
      varying vec2 vGround;
      void main() {
        vec4 eye = viewMatrix * vec4( position, 1.0 );
        // Left and right corner by turns.
        vRut = vec3( float( gl_VertexID & 1 ) * 2.0 - 1.0, tone.x, 1.0 - smoothstep( 60.0, 230.0, length( eye.xyz ) ) );
        vGround = position.xz;
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vRut;
      varying vec2 vGround;
      float grain( vec2 p ) {
        vec2 i = floor( p ), f = fract( p );
        vec4 h = fract( sin( vec4( dot( i, vec2( 12.99, 78.23 ) ), dot( i + vec2( 1.0, 0.0 ), vec2( 12.99, 78.23 ) ), dot( i + vec2( 0.0, 1.0 ), vec2( 12.99, 78.23 ) ), dot( i + 1.0, vec2( 12.99, 78.23 ) ) ) ) * 43758.5 );
        f *= f * ( 3.0 - 2.0 * f );
        return mix( mix( h.x, h.y, f.x ), mix( h.z, h.w, f.x ), f.y );
      }
      void main() {
        float a = abs( vRut.x ), deep = vRut.y, n = grain( vGround * 17.0 );
        // Swept clean in the middle, stones heaped along the edges.
        float bottom = ( 1.0 - smoothstep( 0.42, 0.72, a + ( n - 0.5 ) * 0.34 ) );
        float edge = smoothstep( 0.5, 0.74, a + ( n - 0.5 ) * 0.3 ) * ( 1.0 - smoothstep( 0.8, 1.0, a ) );
        float shade = - bottom * ( 0.10 + 0.17 * deep ) * ( 0.75 + 0.5 * n ) + edge * ( 0.05 + 0.22 * deep ) * ( 0.4 + 1.2 * n );
        gl_FragColor = vec4( vec3( 0.5 ) + 0.5 * shade * vRut.z * min( 1.0, deep * 2.4 ) * vec3( 0.94, 1.0, 1.08 ), 1.0 );
      }`,
  });

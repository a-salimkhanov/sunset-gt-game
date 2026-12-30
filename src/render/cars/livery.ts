import { Color, Vector3, type WebGLProgramParametersWithUniforms } from 'three';

/**
 * Racing colours over the paint: two slanted bands behind the doors that run on over the roof, the same
 * two down the bonnet, and a number on each door. A livery belongs to a colour nobody sells, so a save
 * keeps it as the hex string it keeps for every car.
 */
export const LIVERIES: Readonly<Record<string, { band: string; line: string }>> = {
  '#e9edf2': { band: '#16398c', line: '#f0641a' },
};

/** Colours of the bands; `uLivery.x` is 1 on a car that has them. */
export interface LiveryUniforms {
  uLivery: { value: Vector3 };
  uBand: { value: Color };
  uLine: { value: Color };
}

export function dress(u: LiveryUniforms, paint: string): void {
  const l = LIVERIES[paint.toLowerCase()];
  u.uLivery.value.set(l ? 1 : 0, 0, 0);
  if (!l) return;
  u.uBand.value.set(l.band);
  u.uLine.value.set(l.line);
}

export const liveryUniforms = (paint: string): LiveryUniforms => {
  const u = { uLivery: { value: new Vector3() }, uBand: { value: new Color() }, uLine: { value: new Color() } };
  dress(u, paint);
  return u;
};

const VERTEX_HEAD = /* glsl */ `
varying vec3 vPlace;
varying vec2 vPanel;`;

/* On paint only: which way the panel faces, sideways and up. */
const VERTEX = /* glsl */ `
	vPlace = position;
	vPanel = int( kind + 0.5 ) == 1 ? normal.xy : vec2( 0.0 );`;

const FRAGMENT_HEAD = /* glsl */ `
uniform vec3 uLivery;
uniform vec3 uBand;
uniform vec3 uLine;
varying vec3 vPlace;
varying vec2 vPanel;

/* 1 between a and b, with an edge one pixel wide. */
float strip( const in float x, const in float a, const in float b ) {
	float e = fwidth( x ) + 1e-4;
	return smoothstep( a - e, a + e, x ) * smoothstep( b + e, b - e, x );
}`;

const FRAGMENT = /* glsl */ `
	if ( uLivery.x > 0.5 ) {
		float slant = vPlace.z - 0.75 * vPlace.y, side = step( 0.45, abs( vPanel.x ) ), deck = step( 0.45, vPanel.y ) * step( 0.55, vPlace.z );
		float body = max( side, step( 0.45, vPanel.y ) * ( 1.0 - deck ) );
		float band = max( body * strip( slant, -1.75, -1.3 ), deck * strip( vPlace.x, 0.08, 0.4 ) );
		float line = max( body * strip( slant, -1.22, -1.08 ), deck * strip( vPlace.x, -0.06, 0.03 ) );
		diffuseColor.rgb = mix( mix( diffuseColor.rgb, uBand, band ), uLine, line );
		/* The number of the atlas, upright on both doors. */
		vec2 door = vec2( ( vPlace.z + 0.02 ) * - sign( vPanel.x ), 0.56 - vPlace.y ) / 0.4;
		float disc = side * smoothstep( 0.49, 0.47, length( door ) );
		vec3 number = texture2D( map, vec2( 0.5625, 0.375 ) + door * vec2( 0.119, 0.238 ) ).rgb;
		diffuseColor.rgb = mix( diffuseColor.rgb, number, disc );
	}`;

/** Adds the livery to the finished shader of a car, under whatever else lies on its paint. */
export function paintLivery(shader: WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>${VERTEX_HEAD}`).replace('#include <begin_vertex>', `#include <begin_vertex>${VERTEX}`);
  shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>${FRAGMENT_HEAD}`).replace('#include <color_fragment>', `#include <color_fragment>${FRAGMENT}`);
}

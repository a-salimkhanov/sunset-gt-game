import { Color, Mesh, ShaderMaterial, type Object3D, type PerspectiveCamera } from 'three';
import { S, type CarState } from '../core/carstate';
import { smoothstep } from '../core/math';
import { CarView } from '../render/cars';
import { Kind } from '../render/cars/parts';
import type { CarSpec } from '../sim/spec';

/** Draw order, after everything else that can be seen through: smoke in front of a ghost may not cut holes into it. */
const VEIL = 30, SKIN = 31;

/**
 * The look of a ghost: clear where you look straight at it, pale and bright along its edges. That reads the same against a
 * sunset, a dark street and fog, and the road shows through. It brings its own light and is not toned with the picture.
 */
const VERTEX = /* glsl */ `
  attribute vec4 color;
  attribute float kind;
  uniform vec3 uPaint;
  uniform float uBrake;
  varying vec3 vNormal_;
  varying vec3 vEye;
  varying vec3 vTone;
  varying float vLamp;
  varying float vUp;
  #include <common>
  void main() {
    #include <beginnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    #include <project_vertex>
    vNormal_ = transformedNormal;
    vEye = - mvPosition.xyz;
    vUp = ( modelMatrix * vec4( objectNormal, 0.0 ) ).y;
    int circuit = int( kind + 0.5 );
    vTone = circuit == ${Kind.Paint} ? uPaint : sqrt( color.rgb );
    vLamp = circuit == ${Kind.Tail} ? 0.55 + 0.45 * uBrake : 0.0;
  }`;

const FRAGMENT = /* glsl */ `
  uniform float uFade;
  varying vec3 vNormal_;
  varying vec3 vEye;
  varying vec3 vTone;
  varying float vLamp;
  varying float vUp;
  void main() {
    float facing = abs( dot( normalize( vNormal_ ), normalize( vEye ) ) );
    float edge = pow( 1.0 - facing, 2.2 );
    vec3 tone = mix( vec3( 0.74, 0.88, 1.0 ), vTone, 0.38 * ( 1.0 - edge ) ) * ( 0.8 + 0.2 * vUp );
    // Far ahead it is small and hides nothing, but it has to be found between the lights of a wet street.
    float cover = mix( 0.32 + 0.56 * edge, 0.82, 0.75 * smoothstep( 9.0, 45.0, length( vEye ) ) );
    tone = mix( tone, vec3( 1.0, 0.16, 0.10 ), vLamp );
    cover = max( cover, 0.9 * vLamp );
    gl_FragColor = vec4( tone, cover * uFade );
  }`;

/** One program for both passes, so the depth of the second is exactly that of the first. */
const ghostly = (uniforms: ShaderMaterial['uniforms'], veil: boolean): ShaderMaterial =>
  new ShaderMaterial({ name: 'ghost', uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, colorWrite: !veil, depthWrite: veil });

/** Something with the shader of a ghost that nobody sees. In the scene at the start it has the shader built with the others, and no ghost has to wait for it. */
export function seed(): Object3D {
  const mesh = new Mesh(undefined, ghostly({ uPaint: { value: new Color() }, uBrake: { value: 0 }, uFade: { value: 0 } }, false));
  mesh.visible = false;
  return mesh;
}

/** A car that is not there: no shadow of the sun, no light on the road, nothing behind it is hidden. */
export class GhostView extends CarView {
  private readonly uniforms = { uPaint: { value: new Color() }, uBrake: { value: 0 }, uFade: { value: 1 } };
  /** The nearest surface of the body goes into the depth first. Without that the far side and the seats would shine through the door. */
  private readonly veil = ghostly(this.uniforms, true);
  private readonly skin = ghostly(this.uniforms, false);

  constructor(spec: CarSpec, source: Object3D, paint: string) {
    super(spec, source, null, paint);
    this.glow.mesh.removeFromParent();
    // Every mesh is another order to the graphics card: nobody looks for the brakes of a ghost.
    for (const hub of this.hubs) for (const o of [...hub.children]) if (!this.wheels.includes(o as Mesh)) hub.remove(o);
    const veil = new Mesh(this.body.geometry, this.veil);
    veil.renderOrder = VEIL;
    this.body.add(veil);
    for (const mesh of [this.body, this.panes, ...this.wheels]) {
      mesh.material = this.skin;
      mesh.castShadow = mesh.receiveShadow = false;
      mesh.renderOrder = SKIN;
    }
    this.setPaint(paint);
    this.root.visible = false;
  }

  override setPaint(color: string): void {
    // As it stands in the file: the shader works with the colours of the screen.
    const hex = parseInt(color.slice(1), 16);
    this.uniforms.uPaint.value.setRGB((hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255, 'srgb-linear');
  }

  override apply(state: CarState): void {
    super.apply(state);
    this.uniforms.uBrake.value = state[S.brake];
  }

  /** `strength` 0..1, less when it stands in the way: in the car of the player, or around the camera. */
  show(strength: number, me: CarState, mine: CarSpec, camera: PerspectiveCamera): void {
    const { position: at, quaternion: q } = this.root, { body } = this.spec;
    const fx = 2 * (q.x * q.z + q.w * q.y), fz = 1 - 2 * (q.x * q.x + q.y * q.y), l = Math.hypot(fx, fz) || 1;
    const along = (x: number, z: number): number => Math.abs((x - at.x) * fx + (z - at.z) * fz) / l;
    const across = (x: number, z: number): number => Math.abs((x - at.x) * fz - (z - at.z) * fx) / l;
    const c = camera.position;
    const out = (v: number): number => Math.max(0, v);
    const lens = Math.hypot(out(along(c.x, c.z) - body.length / 2), out(across(c.x, c.z) - body.width / 2), out(c.y - at.y - body.height / 2));
    const x = me[S.x], z = me[S.z];
    const apart = Math.max(along(x, z) - (body.length + mine.body.length) / 2, across(x, z) - (body.width + mine.body.width) / 2);
    const fade = strength * smoothstep(0.5, 4, lens) * (0.3 + 0.7 * smoothstep(-0.8, 0.4, apart));
    this.uniforms.uFade.value = fade;
    this.contact.mesh.material.opacity *= 0.5 * fade;
    this.root.visible = fade > 0.02;
  }

  override dispose(): void {
    super.dispose();
    this.veil.dispose();
    this.skin.dispose();
  }
}

import type { Camera, Scene, WebGLRenderer, WebGLRenderTarget } from 'three';

/**
 * Builds the shaders of the whole scene for one target. The driver finishes a program only when it is
 * first asked about it, so every program is asked here and not in the frame that needs it.
 */
export function warm(renderer: WebGLRenderer, target: WebGLRenderTarget, scene: Scene, camera: Camera): void {
  renderer.setRenderTarget(target);
  renderer.compile(scene, camera);
  renderer.setRenderTarget(null);
  for (const p of renderer.info.programs ?? []) p.getUniforms();
}

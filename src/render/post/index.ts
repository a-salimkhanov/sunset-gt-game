import type { Camera, Scene, WebGLRenderer } from 'three';
import { GlowPipeline } from './glow';
import { RetroPipeline } from './retro';

/**
 * Last stage of a frame. The app renders only through this interface, so a
 * low-resolution dithered "1999" look, bloom or a photo mode can replace the
 * direct path without touching the scene or the game.
 *
 * A pipeline sets the exposure from `scene.userData.exposure` (1 when missing) and the haze, the colour
 * grade and the direction of the sun from `scene.userData.air`, which every scene must have.
 */
export interface PostPipeline {
  readonly name: string;
  setSize(width: number, height: number, pixelRatio: number): void;
  /** Builds the shaders of everything in the scene, hidden things included, before they are needed. */
  prepare(scene: Scene, camera: Camera): void;
  render(scene: Scene, camera: Camera): void;
  dispose(): void;
}

/** Looks the player can cycle through with the `look` action. */
export const LOOKS = ['modern', '1999'] as const;
export type Look = (typeof LOOKS)[number];

export function createPost(renderer: WebGLRenderer, look: Look): PostPipeline {
  switch (look) {
    case 'modern':
      return new GlowPipeline(renderer);
    case '1999':
      return new RetroPipeline(renderer);
  }
}

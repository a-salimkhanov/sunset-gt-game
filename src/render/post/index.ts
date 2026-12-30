import type { Camera, Scene, WebGLRenderer } from 'three';

/**
 * Last stage of a frame. The app renders only through this interface, so a
 * low-resolution dithered "1999" look, bloom or a photo mode can replace the
 * direct path without touching the scene or the game.
 */
export interface PostPipeline {
  readonly name: string;
  setSize(width: number, height: number, pixelRatio: number): void;
  render(scene: Scene, camera: Camera): void;
  dispose(): void;
}

/** Straight to the canvas with its built-in MSAA. The cheapest path on an integrated GPU. */
export class DirectPipeline implements PostPipeline {
  readonly name = 'direct';
  constructor(private readonly renderer: WebGLRenderer) {}
  setSize(): void {}
  render(scene: Scene, camera: Camera): void {
    this.renderer.setRenderTarget(null);
    this.renderer.render(scene, camera);
  }
  dispose(): void {}
}

/** Looks the player can cycle through with the `look` action. Add '1999' here and in createPost. */
export const LOOKS = ['modern'] as const;
export type Look = (typeof LOOKS)[number];

export function createPost(renderer: WebGLRenderer, look: Look): PostPipeline {
  switch (look) {
    case 'modern':
      return new DirectPipeline(renderer);
  }
}

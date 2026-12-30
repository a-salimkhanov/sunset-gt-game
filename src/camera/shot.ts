import type { PerspectiveCamera } from 'three';
import type { View } from './rig';

/**
 * Lets a replay take the camera away from the driver. CameraRig asks here first, so the world,
 * shadows, effects and sound all see the camera that is really used for the frame.
 */
export const shot: {
  take: ((camera: PerspectiveCamera, dt: number) => void) | null;
  /** The driver's view a replay asks for, whatever the player had chosen. */
  view: View | null;
  /** The next frame does not continue the last one: the camera must not glide there. */
  cut: boolean;
} = { take: null, view: null, cut: false };

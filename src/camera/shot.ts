import type { PerspectiveCamera } from 'three';

/**
 * Lets a replay take the camera away from the driver. CameraRig asks here first, so the world,
 * shadows, effects and sound all see the camera that is really used for the frame.
 */
export const shot: { take: ((camera: PerspectiveCamera, dt: number) => void) | null } = { take: null };

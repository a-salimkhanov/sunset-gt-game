/** `auto` draws fewer pixels when the frame rate suffers, the other two never change. */
export const SHARPNESS = ['auto', 'full', 'light'] as const;
export type Sharpness = (typeof SHARPNESS)[number];

/** Share of the full resolution per side. On the laptop this is made for, 0.8 takes a third off the GPU time; less MSAA takes nothing. */
const LIGHT = 0.8;
/** Frames per verdict, about two seconds. */
const WINDOW = 120;
/** Slower than this, s, and the screen misses its beat: 60 Hz with a frame lost here and there. */
const SLOW = 1 / 52;

/**
 * Picks the resolution. It judges by the average of whole windows, so a hitch while something
 * loads changes nothing. When fewer pixels do not make the game faster, the processor is the
 * bottleneck and the full picture comes back for good.
 */
export class Quality {
  scale = 1;
  private sum = 0;
  private count = 0;
  private slow = 0;
  /** Average frame before the picture got smaller, until the first verdict after it. */
  private before = 0;
  private hopeless = false;

  constructor(private mode: Sharpness = 'auto') {
    this.set(mode);
  }

  set(mode: Sharpness): void {
    this.mode = mode;
    this.scale = mode === 'light' ? LIGHT : 1;
    this.hopeless = false;
    this.before = 0;
    this.rest();
  }

  /** Forgets the window: after a pause, a loading screen or a hidden tab. */
  rest(): void {
    this.sum = this.count = this.slow = 0;
  }

  /** Counts one frame of a running session. True when `scale` has changed. */
  frame(dt: number): boolean {
    if (this.mode !== 'auto' || this.hopeless) return false;
    // One long frame is an event of its own, not the speed of the picture.
    this.sum += Math.min(dt, 0.05);
    if (++this.count < WINDOW) return false;
    const mean = this.sum / this.count;
    this.sum = this.count = 0;
    if (this.scale < 1) {
      if (!this.before) return false;
      const helped = mean < this.before * 0.93;
      this.before = 0;
      if (helped) return false;
      this.hopeless = true;
      this.scale = 1;
      return true;
    }
    // Two slow windows in a row.
    this.slow = mean > SLOW ? this.slow + 1 : 0;
    if (this.slow < 2) return false;
    this.slow = 0;
    this.before = mean;
    this.scale = LIGHT;
    return true;
  }
}

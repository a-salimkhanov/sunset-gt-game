import { S, W, wheelAt, type CarState } from '../core/carstate';
import { saturate } from '../core/math';
import type { CarSpec } from '../sim/spec';
import { Surface } from '../sim/types';

/**
 * What a gravel road does to a camera that rides with a car: a fine tremble that grows with the
 * speed and with a slide, never slow enough to make anyone sick, and a nod when the car lands.
 * Only for cars with the gravel kit, so on asphalt tracks the camera is what it always was.
 */
export class Rough {
  /** Metres up and to the side, and a tilt in radians. */
  y = 0;
  x = 0;
  roll = 0;
  /** 0 on the ground .. 1 after a moment in the air. */
  air = 0;
  private loose = 0;
  private way = 0;
  private aloft = 0;
  private sink = 0;
  private dip = 0;
  private dipSpeed = 0;

  cut(): void {
    this.x = this.y = this.roll = this.air = this.loose = this.aloft = this.sink = this.dip = this.dipSpeed = 0;
  }

  update(state: CarState, { kit }: CarSpec, dt: number): void {
    if (kit !== 'gravel' || dt <= 0) return;
    let on = 0, slide = 0, down = 0;
    for (let i = 0; i < 4; i++) {
      const s = wheelAt(state, i, W.surface);
      if (s >= 0) down++;
      if (s === Surface.Gravel) {
        on += 0.25;
        slide += wheelAt(state, i, W.slide) * 0.25;
      }
    }
    const v = Math.abs(state[S.speed]);
    this.loose += (on * (saturate(v / 32) * 0.75 + 0.45 * slide * saturate(v / 12)) - this.loose) * (1 - Math.exp(-dt / 0.12));
    // Stones pass faster than a screen can show; more than 11 Hz would only flicker.
    this.way += Math.min(68, v * 2.6 + 8 * slide) * dt;
    const { way, loose } = this;
    this.y = 0.0075 * loose * (Math.sin(way) + 0.6 * Math.sin(way * 0.73 + 1.3) + 0.4 * Math.sin(way * 0.41 + 4));
    this.x = 0.005 * loose * (Math.sin(way * 0.87 + 2) + 0.5 * Math.sin(way * 0.53));
    this.roll = 0.0011 * loose * (Math.sin(way * 0.67 + 0.7) + 0.5 * Math.sin(way * 0.93 + 3));

    // A landing throws the head down; a spring brings it back in half a second.
    if (!down) {
      this.aloft += dt;
      this.sink = Math.max(0, -state[S.vy]);
    } else {
      if (this.aloft > 0.14) this.dipSpeed -= Math.min(3.6, 0.6 + this.sink * 0.62);
      this.aloft = 0;
    }
    this.air += ((down ? 0 : 1) - this.air) * (1 - Math.exp(-dt / (down ? 0.07 : 0.1)));
    for (let left = Math.min(dt, 0.1); left > 1e-6; left -= 1 / 240) {
      const h = Math.min(left, 1 / 240);
      this.dipSpeed += (-120 * this.dip - 13 * this.dipSpeed) * h;
      this.dip += this.dipSpeed * h;
    }
    this.y += this.dip;
  }
}

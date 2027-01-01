/** A phone or a tablet: what points first is a finger. Not "nothing hovers": some phones say a mouse does. */
export const TOUCH = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

export type SteerBy = 'finger' | 'tilt';
/** The first is what a new player gets. */
export const STEER_BY: readonly SteerBy[] = ['tilt', 'finger'];
export type Pedal = 'gas' | 'brake';

/** The finger at this share of the screen's width from where it came down is full lock. */
const LOCK = 0.16;
/** Nothing happens this near to where the finger came down, as a share of the way to the full. */
const REST = 0.08;
/** The phone turned this far is full lock, rad. Nobody holds it quite level: this little counts as straight. */
const TILT_LOCK = 0.52, TILT_REST = 0.035;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
/** 0 inside the dead zone, 1 at the full, straight in between. */
const past = (v: number, rest: number): number => Math.sign(v) * clamp((Math.abs(v) - rest) / (1 - rest), 0, 1);

/** How far to the side the finger is from where it came down, in px, on a screen this wide: steer, + left. */
export const fingerSteer = (dx: number, width: number): number => -past(dx / (width * LOCK), REST) || 0;

/**
 * How far the phone is turned like a steering wheel, rad, + to the left; null while it lies flat and has no up.
 * `beta` and `gamma` are the angles of a `deviceorientation` event, `angle` is `screen.orientation.angle`, all in degrees.
 */
export function wheelAngle(beta: number, gamma: number, angle: number): number | null {
  const b = (beta * Math.PI) / 180, g = (gamma * Math.PI) / 180, a = (angle * Math.PI) / 180;
  // Where the sky is, seen from the device: x to its right edge, y to its top.
  const x = -Math.cos(b) * Math.sin(g), y = Math.sin(b);
  // The same on the picture, which the browser has turned by `angle`.
  const right = x * Math.cos(a) - y * Math.sin(a), up = x * Math.sin(a) + y * Math.cos(a);
  return Math.hypot(right, up) < 0.3 ? null : Math.atan2(right, up);
}

export const tiltSteer = (wheel: number): number => past(wheel / TILT_LOCK, TILT_REST / TILT_LOCK);

interface Ask {
  requestPermission?: () => Promise<string>;
}

/**
 * The phone as a steering wheel: it is turned like one, or, with `by` set to finger, one finger anywhere on the
 * road steers by going sideways. Gas and brake are the two pedals drawn on the screen (`pedal`).
 */
export class TouchWheel {
  steer = 0;
  gas = 0;
  brake = 0;
  /** Set once a finger or a turn of the phone has driven: from then on the screen has the wheel. */
  used = false;
  by: SteerBy = STEER_BY[0];
  /** False while menus are open: the finger belongs to them. */
  live = false;
  private finger: number | null = null;
  private x0 = 0;
  private wheel: number | null = null;
  private listening = false;
  /** The phone has the sense for it. It may still lie flat on a table, where no wheel can be read. */
  felt = false;

  constructor(private readonly target: Window, road: HTMLElement) {
    road.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' || this.finger !== null || !this.live) return;
      this.finger = e.pointerId;
      this.x0 = e.clientX;
      this.used = true;
      this.move(e);
    });
    target.addEventListener('pointermove', (e) => e.pointerId === this.finger && this.move(e));
    const lift = (e: PointerEvent): void => {
      if (e.pointerId === this.finger) this.release();
    };
    target.addEventListener('pointerup', lift);
    target.addEventListener('pointercancel', lift);
    target.addEventListener('blur', () => this.drop());
  }

  private move(e: PointerEvent): void {
    // A phone that does not tell how it is held leaves the wheel to the finger.
    if (!this.tilting) this.steer = fingerSteer(e.clientX - this.x0, this.target.innerWidth);
  }

  /** A pedal on the screen goes down or comes up. */
  pedal(which: Pedal, down: boolean): void {
    if (down && !this.live) return;
    this[which] = down ? 1 : 0;
    if (down) this.used = true;
  }

  /** The finger leaves the wheel. */
  release(): void {
    this.finger = null;
    if (!this.tilting) this.steer = 0;
  }

  /** Nobody touches anything any more: a menu has opened, or the page has lost the screen. */
  drop(): void {
    this.release();
    this.gas = this.brake = 0;
  }

  /** True while the phone reports how it is held. */
  get tilting(): boolean {
    return this.by === 'tilt' && this.wheel !== null;
  }

  /**
   * Starts to listen to the phone's turns. An iPhone asks its owner first, and only when a finger has just
   * touched the screen. False if he said no or the phone cannot tell: it lies flat, or has no such sense.
   */
  async listen(): Promise<boolean> {
    const event = (globalThis as { DeviceOrientationEvent?: Ask }).DeviceOrientationEvent;
    if (!event) return false;
    if (event.requestPermission && (await event.requestPermission().catch(() => 'denied')) !== 'granted') return false;
    if (!this.listening) this.hear();
    // A laptop with a touch screen knows the event and never sends one.
    for (let i = 0; i < 10 && this.wheel === null; i++) await new Promise((done) => setTimeout(done, 100));
    return this.wheel !== null;
  }

  private hear(): void {
    this.listening = true;
    this.target.addEventListener('deviceorientation', (e) => {
      const { beta, gamma } = e as DeviceOrientationEvent;
      this.felt ||= beta !== null && gamma !== null;
      this.wheel = beta === null || gamma === null ? null : wheelAngle(beta, gamma, this.target.screen?.orientation?.angle ?? 0);
      if (this.by !== 'tilt') return;
      if (this.wheel !== null) this.steer = tiltSteer(this.wheel);
      // It has just been laid flat: the wheel goes straight, unless a finger holds it.
      else if (this.finger === null) this.steer = 0;
      if (this.live && this.steer !== 0) this.used = true;
    });
  }
}

import { clamp } from '../core/math';
import { T, onLanguage } from '../i18n';
import { hints } from '../input/hints';
import './replay.css';

const node = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const n = document.createElement(tag);
  n.className = cls;
  n.append(...children);
  return n;
};

const clock = (t: number): string => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const put = (n: Node, text: string): void => {
  if (n.textContent !== text) n.textContent = text;
};

/** Seconds without input after which the controls leave the picture alone. */
const IDLE = 3.2;

export interface OverlayState {
  time: number;
  duration: number;
  car: string;
  mode: string;
  /** Pause or slow motion, else empty. */
  note: string;
}

/** Name of the car, timeline and keys. Fades out while nobody touches anything. */
export class Overlay {
  private readonly car = node('b', '');
  private readonly mode = node('span', '');
  private readonly note = node('strong', 'note');
  private readonly now = node('span', 'now');
  private readonly total = node('span', '');
  private readonly bar = node('div', 'bar', node('i', 'fill'));
  private readonly title = node('em', '');
  private readonly keys = node('div', 'keys');
  private readonly root = node('div', 'replay');
  private idle = 0;
  private dragging = false;
  readonly wake = (): void => {
    this.idle = 0;
  };

  /** The rest is written in every frame. */
  private readonly relabel = (): void => {
    const { title, timeline } = T.replay;
    put(this.title, title);
    this.keys.replaceChildren(...hints.replay().map(([key, what]) => node('span', '', node('kbd', '', key), what)));
    this.bar.setAttribute('aria-label', timeline);
  };
  private readonly deaf = onLanguage(this.relabel);

  constructor(marks: readonly number[], duration: number, seek: (time: number) => void) {
    this.relabel();
    this.root.append(node('header', '', this.title, this.car, this.mode), this.note, node('footer', '', this.now, this.bar, this.total, this.keys));
    put(this.total, clock(duration));
    for (const m of marks) {
      const tick = node('u', '');
      tick.style.left = `${(m / duration) * 100}%`;
      this.bar.append(tick);
    }
    this.bar.setAttribute('role', 'slider');
    const at = (e: PointerEvent): void => {
      const { left, width } = this.bar.getBoundingClientRect();
      seek(clamp((e.clientX - left) / width, 0, 1) * duration);
      this.wake();
    };
    this.bar.addEventListener('pointerdown', (e) => {
      this.dragging = true;
      this.bar.setPointerCapture(e.pointerId);
      at(e);
    });
    this.bar.addEventListener('pointermove', (e) => this.dragging && at(e));
    this.bar.addEventListener('lostpointercapture', () => (this.dragging = false));
    window.addEventListener('pointermove', this.wake);
    window.addEventListener('keydown', this.wake);
    document.body.classList.add('replaying');
    document.body.append(this.root);
  }

  update(s: OverlayState, dt: number): void {
    this.idle += dt;
    this.root.classList.toggle('quiet', this.idle > IDLE && !this.dragging);
    this.root.style.setProperty('--at', (s.time / s.duration).toFixed(4));
    put(this.now, clock(s.time));
    put(this.car, s.car);
    put(this.mode, s.mode);
    put(this.note, s.note);
  }

  dispose(): void {
    this.deaf();
    window.removeEventListener('pointermove', this.wake);
    window.removeEventListener('keydown', this.wake);
    document.body.classList.remove('replaying');
    this.root.remove();
  }
}

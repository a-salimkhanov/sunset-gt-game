import type { Action } from '../input/devices';

export interface Item {
  /** Unique on its screen: the cursor finds its way back to it after a redraw. */
  key: string;
  pick?: () => void;
  /** The cursor arrived, by key, pad or mouse. */
  focus?: () => void;
  /**
   * The mouse has to click it: the first click brings the cursor, the next one picks. For lists whose choice
   * changes the page, or the way to a button would drag the choice across every row in between.
   */
  calm?: boolean;
  /** Left and right belong to the item instead of moving the cursor. */
  slide?: (dir: 1 | -1) => void;
}

const items = new WeakMap<Element, Item>();

/** Makes a node a stop for the cursor. */
export function item<E extends HTMLElement>(node: E, it: Item): E {
  node.dataset.k = it.key;
  items.set(node, it);
  return node;
}

/**
 * One cursor for keyboard, gamepad and mouse. It works on whatever is on the screen: a
 * direction goes to the nearest item that way, so screens never describe their order.
 */
export class Nav {
  root: HTMLElement | null = null;
  current: HTMLElement | null = null;

  constructor(host: HTMLElement) {
    const over = (e: Event): HTMLElement | null => {
      const node = (e.target as Element | null)?.closest<HTMLElement>('[data-k]') ?? null;
      return node && this.root?.contains(node) ? node : null;
    };
    // `pointermove`, not `pointerenter`: a redraw under a resting mouse must not steal the cursor.
    host.addEventListener('pointermove', (e) => {
      const node = over(e);
      if (node && node !== this.current && !items.get(node)?.calm && (e.movementX || e.movementY)) this.to(node);
    });
    const click = (node: HTMLElement): void => {
      const it = items.get(node);
      const first = node !== this.current;
      this.to(node);
      if (!(first && it?.calm)) it?.pick?.();
    };
    host.addEventListener('click', (e) => {
      const node = over(e);
      if (node) click(node);
    });
    // A screen that redraws itself between press and release takes the pressed node away, and the browser
    // reports no click at all. The item is still there under the same key.
    let pressed: HTMLElement | null = null;
    host.addEventListener('pointerdown', (e) => (pressed = over(e)));
    host.addEventListener('pointerup', (e) => {
      const node = over(e), was = pressed;
      pressed = null;
      if (node && was && !was.isConnected && was.dataset.k === node.dataset.k && e.button === 0) click(node);
    });
  }

  private all(): HTMLElement[] {
    return this.root ? [...this.root.querySelectorAll<HTMLElement>('[data-k]')].filter((n) => n.offsetParent !== null) : [];
  }

  find(key: string | null | undefined): HTMLElement | null {
    return key ? (this.all().find((n) => n.dataset.k === key) ?? null) : null;
  }

  /** Points the cursor at a (re)drawn screen: the wanted key, then the old one, then the first item. */
  attach(root: HTMLElement | null, key?: string | null, quiet = false): void {
    this.root = root;
    const node = this.find(key) ?? this.all()[0] ?? null;
    this.current = null;
    if (node) this.to(node, quiet);
  }

  to(node: HTMLElement, quiet = false): void {
    if (node === this.current) return;
    this.current?.classList.remove('cur');
    this.current = node;
    node.classList.add('cur');
    node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (!quiet) items.get(node)?.focus?.();
  }

  /** Returns true when the action was for the cursor. */
  handle(a: Action): boolean {
    if (a === 'confirm') {
      if (this.current) items.get(this.current)?.pick?.();
      return true;
    }
    if (a !== 'left' && a !== 'right' && a !== 'up' && a !== 'down') return false;
    if (!this.current?.isConnected) {
      this.attach(this.root);
      return true;
    }
    const slide = items.get(this.current)?.slide;
    if (slide && (a === 'left' || a === 'right')) {
      slide(a === 'left' ? -1 : 1);
      return true;
    }
    const next = this.nearest(a);
    // A list whose choice changes the page is entered at its choice, or a way back to it would choose something else.
    const chosen = next && items.get(next)?.calm && !items.get(this.current)?.calm ? next.parentElement?.querySelector<HTMLElement>(':scope > .on[data-k]') : null;
    if (next) this.to(chosen ?? next);
    return true;
  }

  private nearest(a: 'left' | 'right' | 'up' | 'down'): HTMLElement | null {
    const from = this.current!.getBoundingClientRect();
    const sideways = a === 'left' || a === 'right';
    const sign = a === 'right' || a === 'down' ? 1 : -1;
    let best: HTMLElement | null = null, score = Infinity;
    for (const n of this.all()) {
      if (n === this.current) continue;
      const r = n.getBoundingClientRect();
      // Distance between the facing edges, and how far the two boxes miss each other sideways.
      const [near, far] = sideways ? [from.left, from.right] : [from.top, from.bottom];
      const [lo, hi] = sideways ? [r.left, r.right] : [r.top, r.bottom];
      const ahead = sign > 0 ? lo - far : near - hi;
      if (ahead < -Math.min(from.height, r.height) * 0.3) continue;
      const [a0, a1, b0, b1] = sideways ? [from.top, from.bottom, r.top, r.bottom] : [from.left, from.right, r.left, r.right];
      const miss = Math.max(0, b0 - a1, a0 - b1);
      // Down from the last row of a page must not end in the list beside it and change the page.
      if (!sideways && miss > 0 && items.get(n)?.calm && !items.get(this.current!)?.calm) continue;
      const centre = Math.abs((a0 + a1) / 2 - (b0 + b1) / 2);
      const s = Math.max(0, ahead) + miss * 2.5 + centre * 0.12;
      if (s < score) [best, score] = [n, s];
    }
    return best;
  }
}

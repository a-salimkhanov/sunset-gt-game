/** Size of one layer of the city's textures, px. */
export const N = 512;

export const FONT = '"Sofia Sans Extra Condensed Variable", "Arial Narrow", sans-serif';

export interface Brush {
  /** Colour, and the light that comes out of it as white on black. */
  c: CanvasRenderingContext2D;
  e: CanvasRenderingContext2D;
  rng: () => number;
  /** A patch that shines. */
  lit(x: number, y: number, w: number, h: number, colour: string, strength?: number): void;
  pick<T>(a: readonly T[]): T;
}

export type Painter = (b: Brush) => void;

export const fill = (c: CanvasRenderingContext2D, colour: string, x = 0, y = 0, w = N, h = N): void => {
  c.fillStyle = colour;
  c.fillRect(x, y, w, h);
};

/** Dirt and grain, so that flat walls are not flat. */
export const grain = ({ c, rng }: Brush, n: number, size: number, dark: string, pale: string): void => {
  for (let i = 0; i < n; i++) fill(c, rng() < 0.5 ? dark : pale, rng() * N, rng() * N, size * (0.5 + rng()), size * (0.5 + rng()));
};

/** Glass tubes: a wide soft glow, the coloured tube and a hot middle. */
export function tube({ c, e }: Brush, colour: string, draw: (c: CanvasRenderingContext2D, width: number) => void, width: number): void {
  for (const [w, a, hot] of [[4.6, 0.10, false], [2.8, 0.2, false], [1, 1, false], [0.34, 0.6, true]] as const) {
    for (const ctx of [c, e]) {
      ctx.save();
      ctx.globalAlpha = a;
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.strokeStyle = ctx === e ? '#fff' : hot ? '#ffe9dc' : colour;
      draw(ctx, width * w);
      ctx.restore();
    }
  }
}

/** Neon lettering. `spread`: the width the letters should fill, if they are few. */
export const word = (b: Brush, text: string, x: number, y: number, size: number, room: number, colour: string, italic = false, spread = 0): void => {
  for (const ctx of [b.c, b.e]) {
    ctx.font = `${italic ? 'italic ' : ''}800 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.letterSpacing = '0px';
    if (spread > 0) ctx.letterSpacing = `${Math.min(size * 0.45, Math.max(0, (spread - ctx.measureText(text).width) / text.length)).toFixed(1)}px`;
  }
  // Solid letters first: far away the outline alone would be too thin to read.
  b.c.globalAlpha = 0.8;
  b.c.fillStyle = colour;
  b.c.fillText(text, x, y, room);
  b.c.globalAlpha = 1;
  b.e.fillStyle = 'rgba(255,255,255,0.62)';
  b.e.fillText(text, x, y, room);
  tube(b, colour, (ctx, w) => {
    ctx.lineWidth = w;
    ctx.strokeText(text, x, y, room);
  }, size * 0.035);
  b.c.letterSpacing = b.e.letterSpacing = '0px';
};

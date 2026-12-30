import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three';
import { makeRng } from '../../../core/math';

/**
 * Everything the city is made of, painted in code: one texture array, so a whole district is one
 * draw call. Colour in RGB; alpha is not opacity but how much of the colour is light of its own.
 */
export enum Skin {
  /** White, for things that take their colour from the corners. */
  Plain,
  Office,
  Flats,
  Hotel,
  Old,
  Tower,
  /** Shop fronts, four rows. */
  Shops,
  /** Sides of containers, two by four. */
  Boxes,
  Paving,
  Steel,
  /** Skyline: windows too far away to be more than dots. */
  Far,
  /** Neon signs in eight rows, in eight columns, posters two by four. These keep their full detail in the "1999" look. */
  SignsWide,
  SignsTall,
  Posters,
  Titles,
}
const LAYERS = 15;
const N = 512;
export const FIRST_LETTERED = Skin.SignsWide;

/** How many metres one repeat of a skin covers: width and height. */
export const SPAN: Record<Skin.Office | Skin.Flats | Skin.Hotel | Skin.Old | Skin.Tower | Skin.Paving | Skin.Steel | Skin.Far, readonly [number, number]> = {
  [Skin.Office]: [27, 28],
  [Skin.Flats]: [29, 25.6],
  [Skin.Hotel]: [27, 27.2],
  [Skin.Old]: [15, 13],
  [Skin.Tower]: [34, 52],
  [Skin.Paving]: [6, 6],
  [Skin.Steel]: [8, 8],
  [Skin.Far]: [92, 104],
};

const FONT = '"Sofia Sans Extra Condensed Variable", "Arial Narrow", sans-serif';

interface Brush {
  /** Colour, and the light that comes out of it as white on black. */
  c: CanvasRenderingContext2D;
  e: CanvasRenderingContext2D;
  rng: () => number;
  /** A patch that shines. */
  lit(x: number, y: number, w: number, h: number, colour: string, strength?: number): void;
  pick<T>(a: readonly T[]): T;
}

type Painter = (b: Brush) => void;

const fill = (c: CanvasRenderingContext2D, colour: string, x = 0, y = 0, w = N, h = N): void => {
  c.fillStyle = colour;
  c.fillRect(x, y, w, h);
};

/** Dirt and grain, so that flat walls are not flat. */
const grain = ({ c, rng }: Brush, n: number, size: number, dark: string, pale: string): void => {
  for (let i = 0; i < n; i++) fill(c, rng() < 0.5 ? dark : pale, rng() * N, rng() * N, size * (0.5 + rng()), size * (0.5 + rng()));
};

const WARM = ['#ffc36b', '#ffb04e', '#ffd595', '#ff9d45', '#ffe0b0'];
const COOL = ['#d5e6ff', '#bcd8ff', '#e8f0ff', '#a9e3ea'];

const office: Painter = (b) => {
  const { c, rng, lit, pick } = b;
  fill(c, 'rgb(92,98,116)');
  grain(b, 500, 6, 'rgba(60,64,80,0.25)', 'rgba(130,136,150,0.18)');
  for (let floor = 0; floor < 8; floor++) {
    // Offices light up floor by floor.
    const busy = rng() < 0.45 ? 0.85 : 0.16, tone = pick([COOL, COOL, WARM]);
    fill(c, 'rgb(58,62,78)', 0, floor * 64 + 52, N, 12);
    fill(c, 'rgba(150,156,172,0.5)', 0, floor * 64 + 52, N, 2);
    for (let i = 0; i < 8; i++) {
      const x = i * 64 + 4, y = floor * 64 + 6;
      const g = c.createLinearGradient(0, y, 0, y + 46);
      g.addColorStop(0, 'rgb(34,42,68)');
      g.addColorStop(1, 'rgb(14,17,30)');
      c.fillStyle = g;
      c.fillRect(x, y, 56, 46);
      if (rng() < busy) {
        lit(x, y, 56, 46, pick(tone), 0.5 + 0.4 * rng());
        // Ceiling lamps, desks and somebody who works late.
        lit(x + 6, y + 3, 44, 3, '#ffffff', 1);
        for (let k = 0; k < 3; k++) lit(x + 4 + rng() * 40, y + 30 + rng() * 6, 8 + rng() * 10, 14, 'rgb(70,64,66)', 0.35);
        if (rng() < 0.3) lit(x + 10 + rng() * 34, y + 18, 7, 28, 'rgb(30,26,34)', 0.2);
      }
      fill(c, 'rgb(74,80,98)', x + 27, y, 2, 46);
    }
  }
};

const flats: Painter = (b) => {
  const { c, rng, lit, pick } = b;
  fill(c, 'rgb(176,166,160)');
  grain(b, 900, 9, 'rgba(120,112,110,0.16)', 'rgba(210,202,196,0.14)');
  for (let floor = 0; floor < 8; floor++) {
    fill(c, 'rgba(90,82,84,0.55)', 0, floor * 64 + 61, N, 3);
    for (let i = 0; i < 8; i++) {
      const x = i * 64, y = floor * 64, balcony = i % 4 === 1 || i % 4 === 2;
      const w = balcony ? 40 : 26, wx = x + 32 - w / 2, wh = balcony ? 44 : 32, wy = y + (balcony ? 14 : 14);
      fill(c, 'rgb(214,206,198)', wx - 3, wy - 3, w + 6, wh + 6);
      fill(c, 'rgb(20,22,36)', wx, wy, w, wh);
      const r = rng();
      if (r < 0.42) {
        const tone = r < 0.05 ? '#8fb4ff' : r < 0.09 ? '#ff7f6a' : pick(WARM);
        lit(wx, wy, w, wh, tone, 0.55 + 0.45 * rng());
        // Curtains and pot plants.
        if (rng() < 0.6) {
          lit(wx, wy, 6, wh, 'rgb(150,92,60)', 0.5);
          lit(wx + w - 6, wy, 6, wh, 'rgb(150,92,60)', 0.5);
        }
        if (rng() < 0.25) lit(wx + 8 + rng() * (w - 18), wy + 10, 7, wh - 10, 'rgb(48,30,30)', 0.25);
      }
      fill(c, 'rgb(200,192,186)', wx + w / 2 - 1, wy, 2, wh);
      if (balcony) {
        fill(c, 'rgba(60,54,62,0.9)', x + 2, y + 42, 60, 2);
        for (let k = 0; k < 15; k++) fill(c, 'rgba(60,54,62,0.8)', x + 3 + k * 4, y + 42, 1.4, 18);
        fill(c, 'rgb(150,142,138)', x, y + 59, 64, 4);
      } else if (rng() < 0.4) fill(c, 'rgb(196,196,200)', x + 40, y + 48, 14, 10);
    }
  }
};

const hotel: Painter = (b) => {
  const { c, rng, lit, pick } = b;
  fill(c, 'rgb(206,194,182)');
  grain(b, 500, 8, 'rgba(150,138,130,0.14)', 'rgba(235,226,214,0.14)');
  for (let floor = 0; floor < 8; floor++) {
    fill(c, 'rgb(232,222,208)', 0, floor * 64 + 58, N, 6);
    fill(c, 'rgba(90,76,76,0.6)', 0, floor * 64 + 63, N, 1.5);
    for (let i = 0; i < 8; i++) {
      const x = i * 64 + 17, y = floor * 64 + 10;
      fill(c, 'rgb(238,230,216)', x - 4, y - 4, 38, 50);
      fill(c, 'rgb(22,20,34)', x, y, 30, 44);
      if (rng() < 0.55) {
        lit(x, y, 30, 44, pick(WARM), 0.6 + 0.4 * rng());
        lit(x, y, 7, 44, 'rgb(176,104,70)', 0.6);
        lit(x + 23, y, 7, 44, 'rgb(176,104,70)', 0.6);
        lit(x + 12, y + 6, 6, 5, '#fff4d8', 1);
      }
      fill(c, 'rgb(220,210,196)', x + 14, y, 2, 44);
      if (floor % 2) fill(c, 'rgba(50,40,48,0.85)', x - 6, y + 34, 42, 2);
    }
  }
};

const old: Painter = (b) => {
  const { c, rng, lit, pick } = b;
  fill(c, 'rgb(214,196,172)');
  grain(b, 700, 20, 'rgba(170,146,122,0.12)', 'rgba(236,222,200,0.12)');
  // Plaster came off here and there.
  for (let i = 0; i < 9; i++) {
    c.fillStyle = 'rgba(150,104,80,0.5)';
    c.beginPath();
    c.ellipse(rng() * N, rng() * N, 8 + rng() * 26, 5 + rng() * 14, rng() * 3, 0, 7);
    c.fill();
  }
  for (let floor = 0; floor < 4; floor++) {
    fill(c, 'rgba(120,96,82,0.45)', 0, floor * 128 + 124, N, 4);
    for (let i = 0; i < 4; i++) {
      const x = i * 128 + 44, y = floor * 128 + 26, w = 40, h = 70;
      fill(c, 'rgb(236,224,204)', x - 6, y - 8, w + 12, h + 14);
      fill(c, 'rgb(24,20,30)', x, y, w, h);
      const on = rng() < 0.42, shutter = pick(['rgb(64,92,82)', 'rgb(74,96,118)', 'rgb(110,66,48)', 'rgb(84,104,72)']);
      if (on) {
        lit(x, y, w, h, pick(WARM), 0.65 + 0.35 * rng());
        lit(x, y, w, 12, 'rgb(190,120,74)', 0.6);
        if (rng() < 0.35) lit(x + 8 + rng() * 14, y + 28, 11, 42, 'rgb(46,28,28)', 0.2);
      }
      fill(c, 'rgb(226,214,194)', x + w / 2 - 2, y, 4, h);
      fill(c, 'rgb(226,214,194)', x, y + 26, w, 3);
      if (!on && rng() < 0.4) fill(c, shutter, x, y, w, h);
      else {
        fill(c, shutter, x - 26, y - 2, 22, h + 4);
        fill(c, shutter, x + w + 4, y - 2, 22, h + 4);
      }
      c.fillStyle = 'rgba(0,0,0,0.22)';
      for (let k = 0; k < 12; k++) for (const sx of [x - 26, x + w + 4]) c.fillRect(sx + 2, y + 3 + k * 6, 18, 1.6);
      if (rng() < 0.5) {
        fill(c, 'rgb(96,58,42)', x - 4, y + h + 4, w + 8, 7);
        for (let k = 0; k < 9; k++) fill(c, pick(['rgb(190,60,70)', 'rgb(210,120,60)', 'rgb(70,110,60)']), x - 4 + k * 5.4, y + h - 1 + rng() * 3, 5, 5);
      }
    }
  }
};

const tower: Painter = (b) => {
  const { c, rng, lit, pick } = b;
  const g = c.createLinearGradient(0, 0, N, 0);
  g.addColorStop(0, 'rgb(30,38,64)');
  g.addColorStop(0.5, 'rgb(22,28,48)');
  g.addColorStop(1, 'rgb(30,38,64)');
  c.fillStyle = g;
  c.fillRect(0, 0, N, N);
  for (let y = 0; y < 16; y++) {
    const row = rng() < 0.22 ? 0.8 : 0.17, tone = pick([COOL, COOL, WARM]);
    for (let x = 0; x < 16; x++) if (rng() < row) lit(x * 32 + 3, y * 32 + 5, 26, 21, pick(tone), 0.35 + 0.6 * rng());
    fill(c, 'rgb(44,52,78)', 0, y * 32 + 28, N, 4);
  }
  for (let x = 0; x < 16; x++) fill(c, 'rgb(62,70,98)', x * 32, 0, 3, N);
};

const far: Painter = (b) => {
  const { c, rng, lit, pick } = b;
  fill(c, 'rgb(26,28,46)');
  for (let y = 0; y < 32; y++) {
    const row = rng() < 0.2 ? 0.75 : 0.3;
    for (let x = 0; x < 32; x++) if (rng() < row) lit(x * 16 + 3, y * 16 + 4, 10, 8, pick(rng() < 0.62 ? WARM : COOL), 0.5 + 0.5 * rng());
  }
};

/** Four rows of 4.4 m: boutiques, bars, small shops after closing time, hotel lobbies. */
const shops: Painter = (b) => {
  const { c, e, rng, lit, pick } = b;
  fill(c, 'rgb(40,36,44)');
  for (let row = 0; row < 4; row++)
    for (let i = 0; i < 4; i++) {
      const x = i * 128, y = row * 128;
      const front = [['#ffd9ea', '#fff0dc', '#d9ecff', '#ffe2c0'], ['#ffb45a', '#ff8f4a', '#ff6f8f', '#ffca78'], ['#ffe6b8', '#cfe6ff', '#ffd28a', '#e2ffd8'], ['#ffd493', '#ffdca8', '#ffcf86', '#ffe0b4']][row][i];
      const closed = row === 2 && i % 2 === 0;
      // Fascia board above, plinth below.
      fill(c, pick(['rgb(70,30,48)', 'rgb(26,44,66)', 'rgb(58,48,34)', 'rgb(34,30,44)', 'rgb(24,56,52)']), x, y, 128, 24);
      fill(c, 'rgb(60,54,58)', x, y + 116, 128, 12);
      if (closed) {
        for (let k = 0; k < 16; k++) fill(c, k % 2 ? 'rgb(112,112,120)' : 'rgb(84,84,92)', x + 6, y + 26 + k * 5.6, 116, 5.6);
        lit(x + 52, y + 27, 24, 5, '#ffe9c0', 1);
        continue;
      }
      const wx = x + 5, wy = y + 28, ww = 118, wh = 88;
      lit(wx, wy, ww, wh, front, 0.85);
      // Light falls from the ceiling, the floor is darker.
      const g = e.createLinearGradient(0, wy, 0, wy + wh);
      g.addColorStop(0, 'rgba(255,255,255,0.35)');
      g.addColorStop(1, 'rgba(0,0,0,0.55)');
      e.fillStyle = g;
      e.fillRect(wx, wy, ww, wh);
      for (let k = 0; k < 5; k++) lit(wx + 8 + k * 23, wy + 3, 10, 4, '#ffffff', 1);
      if (row === 0) for (let k = 0; k < 4; k++) {
        // Dummies in the window.
        const mx = wx + 12 + k * 26 + rng() * 6, col = pick(['rgb(170,40,64)', 'rgb(40,60,120)', 'rgb(30,28,36)', 'rgb(200,150,60)', 'rgb(230,224,214)']);
        lit(mx + 3, wy + 28, 7, 8, 'rgb(210,170,146)', 0.6);
        lit(mx, wy + 37, 13, 24, col, 0.6);
        lit(mx + 2, wy + 61, 9, 24, 'rgb(40,34,40)', 0.5);
      }
      if (row === 1) for (let k = 0; k < 6; k++) {
        // Guests at the bar and bottles behind them.
        const mx = wx + 6 + k * 18 + rng() * 6;
        lit(mx, wy + 40 + rng() * 8, 12, 48, 'rgb(38,22,34)', 0.35);
        lit(mx + 2, wy + 31 + rng() * 6, 8, 9, 'rgb(80,46,42)', 0.35);
        lit(wx + 8 + k * 18, wy + 14, 3, 11, pick(['#7ff0c0', '#ff9a5a', '#fff2c0', '#ff6ab0']), 1);
      }
      if (row === 2) for (let k = 0; k < 5; k++) for (let r = 0; r < 3; r++) for (let n = 0; n < 4; n++) lit(wx + 5 + k * 23 + n * 5, wy + 18 + r * 22, 4, 12, pick(['rgb(200,70,50)', 'rgb(70,110,180)', 'rgb(230,180,70)', 'rgb(80,150,90)', 'rgb(230,220,210)']), 0.7);
      if (row === 3) {
        lit(wx + 20, wy + 16, 78, 5, '#fff6df', 1);
        for (const k of [10, 40, 74, 104]) lit(wx + k, wy, 5, wh, 'rgb(120,80,52)', 0.5);
        lit(wx + 50, wy + 46, 22, 42, 'rgb(96,58,42)', 0.4);
      }
      // Frames, and the door.
      fill(c, 'rgb(30,26,34)', wx + 38, wy, 3, wh);
      fill(c, 'rgb(30,26,34)', wx + 78, wy, 3, wh);
      e.fillStyle = '#000';
      for (const k of [38, 78]) e.fillRect(wx + k, wy, 3, wh);
      if (rng() < 0.5) {
        const a = pick(['rgb(196,52,60)', 'rgb(40,96,130)', 'rgb(200,140,40)', 'rgb(90,50,120)']);
        for (let k = 0; k < 8; k++) fill(c, k % 2 ? a : 'rgb(232,222,206)', x + k * 16, y + 24, 16, 13);
        e.fillStyle = 'rgb(60,60,60)';
        e.fillRect(x, y + 24, 128, 13);
      }
    }
};

const boxes: Painter = ({ c, rng }) => {
  const list: [string, string, string][] = [
    ['#a8352c', '#f6e6d4', 'NORDLUME'], ['#24568c', '#e8f0f6', 'HALDEN'], ['#d8862a', '#2a1c18', 'VIRREL'], ['#3b6f58', '#efe6c8', 'KORDA LINE'],
    ['#8d9298', '#22262e', 'ZUNDAR'], ['#7a3a5e', '#ffd9c0', 'MARELLE'], ['#d9cfba', '#8c2c24', 'BRINKA'], ['#2f7f8c', '#f2f2e6', 'OKTAVIN'],
  ];
  list.forEach(([back, ink, name], i) => {
    const x = (i % 2) * 256, y = Math.floor(i / 2) * 128;
    fill(c, back, x, y, 256, 128);
    for (let k = 0; k < 32; k++) {
      fill(c, 'rgba(0,0,0,0.20)', x + k * 8, y, 3, 128);
      fill(c, 'rgba(255,255,255,0.10)', x + k * 8 + 3, y, 2, 128);
    }
    c.fillStyle = ink;
    c.font = `italic 800 58px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(name, x + 128, y + 62, 220);
    for (const [a, w] of [[0, 256], [122, 256]] as const) fill(c, 'rgba(20,16,20,0.45)', x, y + a, w, 6);
    fill(c, 'rgba(20,16,20,0.45)', x, y, 5, 128);
    fill(c, 'rgba(20,16,20,0.45)', x + 251, y, 5, 128);
    for (let k = 0; k < 26; k++) fill(c, 'rgba(120,66,40,0.35)', x + rng() * 250, y + rng() * 122, 3 + rng() * 10, 2 + rng() * 6);
  });
};

const paving: Painter = (b) => {
  const { c, rng } = b;
  fill(c, 'rgb(112,108,114)');
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const v = 100 + rng() * 34;
      fill(c, `rgb(${v},${v - 3},${v + 3})`, x * 64 + 2 + (y % 2) * 32, y * 64 + 2, 60, 60);
      if (x === 7) fill(c, `rgb(${v},${v - 3},${v + 3})`, (y % 2) * 32 - 62, y * 64 + 2, 60, 60);
    }
  grain(b, 2600, 3, 'rgba(70,66,74,0.3)', 'rgba(170,166,172,0.2)');
};

const steel: Painter = (b) => {
  const { c } = b;
  fill(c, 'rgb(168,166,172)');
  grain(b, 1400, 7, 'rgba(120,116,124,0.2)', 'rgba(206,204,210,0.18)');
  for (const k of [0, 256]) {
    fill(c, 'rgba(60,58,68,0.6)', k, 0, 3, N);
    fill(c, 'rgba(60,58,68,0.6)', 0, k, N, 3);
    fill(c, 'rgba(230,230,236,0.35)', k + 3, 0, 2, N);
  }
  for (let y = 0; y < 8; y++) for (const x of [10, 246, 266, 502]) fill(c, 'rgba(50,48,58,0.7)', x, y * 64 + 20, 4, 4);
};

/** Glass tubes: a wide soft glow, the coloured tube and a hot middle. */
function tube({ c, e }: Brush, colour: string, draw: (c: CanvasRenderingContext2D, width: number) => void, width: number): void {
  for (const [w, a, hot] of [[4.6, 0.10, false], [2.8, 0.2, false], [1, 1, false], [0.4, 1, true]] as const) {
    for (const ctx of [c, e]) {
      ctx.save();
      ctx.globalAlpha = a;
      ctx.lineJoin = ctx.lineCap = 'round';
      ctx.strokeStyle = ctx === e ? '#fff' : hot ? '#fff6ee' : colour;
      draw(ctx, width * w);
      ctx.restore();
    }
  }
}

const word = (b: Brush, text: string, x: number, y: number, size: number, room: number, colour: string, italic = false): void => {
  for (const ctx of [b.c, b.e]) {
    ctx.font = `${italic ? 'italic ' : ''}800 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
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
};

const PINK = '#ff2f8e', CYAN = '#22e6ff', AMBER = '#ffa12e', LIME = '#7dff4a', RED = '#ff3b30', VIOLET = '#a35bff', WHITE = '#fff0d8', BLUE = '#3f7bff';

/** Signs over shops: text and colour. Rows of the skin from the top. */
export const WIDE: readonly [string, string, string][] = [
  ['BAR SIRENA', PINK, CYAN], ['КИНО ОРБИТА', CYAN, PINK], ['MARELLE', WHITE, AMBER], ['РАДИО КОРДА', VIOLET, CYAN],
  ['NOMI MOTOR', AMBER, RED], ['КАФЕ ЛУНА', LIME, AMBER], ['DISCO VOLTARA', PINK, BLUE], ['OKTAVIN 98', RED, WHITE],
];
/** Signs that hang from a wall and are read from top to bottom. */
export const TALL: readonly [string, string][] = [['ОТЕЛЬ', PINK], ['BRINKA', RED], ['ТЕАТР', AMBER], ['PELLARO', CYAN], ['РЫНОК', RED], ['TESSARO', LIME], ['АПТЕКА', '#38ff8e'], ['VIRREL', VIOLET]];
/** Long names on landmarks, 512 by 64 each. */
export const TITLES: readonly [string, string][] = [
  ['НЕОНОВАЯ БУХТА', PINK], ['ГРАНД ОТЕЛЬ', AMBER], ['ПРИЧАЛ 4', WHITE], ['НОЧНОЙ РЫНОК', RED], ['SUNSET GT', AMBER], ['КОЛЕСО 60', CYAN], ['HALDEN TOWER', BLUE], ['MIRELLA', WHITE],
];

const signsWide: Painter = (b) => {
  const { c } = b;
  WIDE.forEach(([text, ink, frame], i) => {
    const y = i * 64;
    fill(c, i % 2 ? 'rgb(16,12,24)' : 'rgb(24,14,22)', 0, y, N, 64);
    tube(b, frame, (ctx, w) => {
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.roundRect(9, y + 8, N - 18, 48, 12);
      ctx.stroke();
    }, 2.6);
    word(b, text, N / 2, y + 33, 48, 440, ink, i % 3 === 0);
  });
};

const signsTall: Painter = (b) => {
  const { c } = b;
  TALL.forEach(([text, ink], i) => {
    const x = i * 64;
    fill(c, 'rgb(18,13,26)', x, 0, 64, N);
    tube(b, i % 2 ? WHITE : CYAN, (ctx, w) => {
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.roundRect(x + 6, 6, 52, N - 12, 10);
      ctx.stroke();
    }, 2.2);
    const step = (N - 44) / text.length;
    [...text].forEach((ch, k) => word(b, ch, x + 32, 24 + step * (k + 0.5), Math.min(64, step * 0.98), 44, ink));
  });
};

const titles: Painter = (b) => {
  TITLES.forEach(([text, ink], i) => {
    fill(b.c, 'rgb(14,11,20)', 0, i * 64, N, 64);
    word(b, text, N / 2, i * 64 + 34, 58, 490, ink, i === 4);
  });
};

/** Posters of firms that do not exist, lit from inside. */
const posters: Painter = (b) => {
  const { c, e, rng } = b;
  const list: [string, string, string, string, string][] = [
    ['BRINKA', 'COLA', '#d92332', '#fff2dc', '#ff9a3c'], ['PELLARO', 'TYRES', '#f0b428', '#17141c', '#fff0c0'],
    ['NOMI', 'MOTOR', '#f1e9da', '#e2501c', '#2a5fa8'], ['OKTAVIN', '98', '#1c3fa8', '#fff4d8', '#38d8ff'],
    ['MARELLE', 'WATCHES', '#12151d', '#f0dcae', '#8c6a3c'], ['ZUNDAR', 'PLUGS', '#0f8f86', '#fff6d0', '#063c44'],
    ['KORDA', '99.9 FM', '#7a2bb0', '#ffe0f4', '#ff4aa0'], ['TESSARO', 'MOTORI', '#b01524', '#fdf0da', '#4a0812'],
  ];
  list.forEach(([name, line, back, ink, third], i) => {
    const x = (i % 2) * 256, y = Math.floor(i / 2) * 128;
    c.save();
    c.beginPath();
    c.rect(x, y, 256, 128);
    c.clip();
    fill(c, back, x, y, 256, 128);
    c.fillStyle = third;
    c.beginPath();
    if (i % 3 === 0) c.arc(x + 214, y + 34, 46, 0, 7);
    else if (i % 3 === 1) for (const [px, py] of [[150, 0], [206, 0], [150, 128], [94, 128]] as const) c.lineTo(x + px, y + py);
    else c.rect(x, y + 86, 256, 18);
    c.fill();
    c.fillStyle = ink;
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.font = `italic 800 74px ${FONT}`;
    c.fillText(name, x + 14, y + 50, 226);
    c.font = `700 32px ${FONT}`;
    c.fillText(line, x + 18, y + 100, 200);
    c.restore();
    e.fillStyle = `rgb(${200 + rng() * 40},0,0)`;
    e.fillStyle = '#e4e4e4';
    e.fillRect(x + 3, y + 3, 250, 122);
    c.strokeStyle = 'rgb(20,18,24)';
    c.lineWidth = 6;
    c.strokeRect(x, y, 256, 128);
  });
};

const plain: Painter = (b) => {
  fill(b.c, 'rgb(244,244,244)');
  grain(b, 900, 10, 'rgba(214,214,214,0.35)', 'rgba(255,255,255,0.5)');
};

const PAINTERS: Record<Skin, Painter> = {
  [Skin.Plain]: plain, [Skin.Office]: office, [Skin.Flats]: flats, [Skin.Hotel]: hotel, [Skin.Old]: old, [Skin.Tower]: tower, [Skin.Shops]: shops, [Skin.Boxes]: boxes,
  [Skin.Paving]: paving, [Skin.Steel]: steel, [Skin.Far]: far, [Skin.SignsWide]: signsWide, [Skin.SignsTall]: signsTall, [Skin.Posters]: posters, [Skin.Titles]: titles,
};

export function cityAtlas(): DataArrayTexture {
  const data = new Uint8Array(N * N * 4 * LAYERS);
  const canvas = (): CanvasRenderingContext2D => {
    const el = document.createElement('canvas');
    el.width = el.height = N;
    return el.getContext('2d', { willReadFrequently: true })!;
  };
  const c = canvas(), e = canvas();
  const paint = (layer: Skin): void => {
    const rng = makeRng(700 + layer);
    fill(e, '#000');
    const lit: Brush['lit'] = (x, y, w, h, colour, strength = 1) => {
      fill(c, colour, x, y, w, h);
      const v = Math.round(255 * strength);
      fill(e, `rgb(${v},${v},${v})`, x, y, w, h);
    };
    PAINTERS[layer]({ c, e, rng, lit, pick: (a) => a[Math.floor(rng() * a.length)] });
    const colour = c.getImageData(0, 0, N, N).data, light = e.getImageData(0, 0, N, N).data;
    // Rows go bottom up, as v does.
    for (let y = 0; y < N; y++) {
      const from = (N - 1 - y) * N * 4, to = (layer * N + y) * N * 4;
      data.set(colour.subarray(from, from + N * 4), to);
      for (let x = 0; x < N * 4; x += 4) data[to + x + 3] = light[from + x];
    }
  };
  for (let l = 0; l < LAYERS; l++) paint(l);
  const t = new DataArrayTexture(data, N, N, LAYERS);
  t.format = RGBAFormat;
  t.type = UnsignedByteType;
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  const font = `800 40px ${FONT}`;
  if (!document.fonts.check(font, 'Sю'))
    void Promise.all([document.fonts.load(font, 'Sю'), document.fonts.load(`italic ${font}`, 'Sю')]).then(() => {
      for (let l = FIRST_LETTERED; l < LAYERS; l++) paint(l);
      paint(Skin.Boxes);
      t.needsUpdate = true;
    });
  return t;
}

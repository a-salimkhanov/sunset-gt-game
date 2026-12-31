import { FONT, fill, word, type Brush } from './brush';

/**
 * Shop fronts seen from a car, four of a kind, two by two. One is painted in a field of 350 by
 * 256 units, which is 6 m of pavement and 4.4 m of height, and on four sheets that lie one behind
 * the other: the shader looks through the first one into a room.
 */
const W = 350, H = 256;
/** The shop window: between the board with the name and the plinth. */
const TOP = 62, FLOOR = 238;
/** Above this line the facade shines by itself, below it the light byte says where there is no glass. */
const SILL = 58;
/** Width of the wall on both sides of the window. */
const EDGE = 14;
/** The same in parts of one field, v up: where the glass starts and ends, and the line under the sign. */
export const WINDOW = { left: EDGE / W, right: 1 - EDGE / W, low: 1 - FLOOR / H, high: 1 - TOP / H, sill: 1 - SILL / H };

/** Facade; goods right behind the glass; people and tables; the far wall, which goes on round the corners of the room. */
export enum Sheet { Front, Near, Far, Wall }
export const SHEETS = 4;

export interface Canvas2 {
  c: CanvasRenderingContext2D;
  e: CanvasRenderingContext2D;
}

/** A brush that can step back from the glass into the room. */
class Booth implements Brush {
  c: CanvasRenderingContext2D;
  e: CanvasRenderingContext2D;
  constructor(private readonly sheets: readonly Canvas2[], readonly rng: () => number) {
    ({ c: this.c, e: this.e } = sheets[0]);
  }
  on(sheet: Sheet): this {
    ({ c: this.c, e: this.e } = this.sheets[sheet]);
    return this;
  }
  lit(x: number, y: number, w: number, h: number, colour: string, strength = 1): void {
    fill(this.c, colour, x, y, w, h);
    const v = Math.round(255 * strength);
    fill(this.e, `rgb(${v},${v},${v})`, x, y, w, h);
  }
  pick<T>(a: readonly T[]): T {
    return a[Math.floor(this.rng() * a.length)];
  }
}

type Front = (b: Booth) => void;

/** Facade, window and the far wall behind the glass: light falls from the ceiling and gets weaker below. */
function room(b: Booth, wall: string, high: string, low: string, top = 0.95, bottom = 0.3): void {
  const { c, e } = b.on(Sheet.Front), x = EDGE, w = W - 2 * x;
  fill(c, wall, 0, 0, W, H);
  fill(e, '#000', 0, 0, W, SILL);
  fill(e, '#fff', 0, SILL, W, H - SILL);
  fill(e, '#000', x, TOP, w, FLOOR - TOP);
  b.on(Sheet.Wall);
  const paint = (ctx: CanvasRenderingContext2D, a: string, z: string): void => {
    const g = ctx.createLinearGradient(0, TOP, 0, FLOOR);
    g.addColorStop(0, a);
    g.addColorStop(1, z);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  };
  const grey = (v: number): string => `rgb(${Math.round(v * 255)},0,0)`;
  paint(b.c, high, low);
  paint(b.e, grey(top), grey(bottom));
}

/** Shape painted in colour and in light. */
function shape({ c, e }: Brush, colour: string, strength: number, draw: (ctx: CanvasRenderingContext2D) => void): void {
  const v = Math.round(strength * 255);
  c.fillStyle = colour;
  e.fillStyle = `rgb(${v},${v},${v})`;
  for (const ctx of [c, e]) {
    ctx.beginPath();
    draw(ctx);
    ctx.fill();
  }
}
const oval = (b: Brush, x: number, y: number, rx: number, ry: number, colour: string, strength: number): void => shape(b, colour, strength, (ctx) => ctx.ellipse(x, y, rx, ry, 0, 0, 7));

const SKIN = ['#e8b894', '#c98d66', '#8d5b3f', '#f0c7a3', '#6a4230'], HAIR = ['#2a1c18', '#17131a', '#8a5a30', '#d0a860', '#9a3a22', '#b8b4b0'];

/**
 * Somebody who stands inside, from the floor up. No two are alike: hair, build, what they wear
 * and what they do with their arms differ. `strength`: how much of the light of the room reaches them.
 */
function guest(b: Brush, x: number, tall: number, coat: string, strength = 0.34, feet = FLOOR): void {
  const { rng } = b, y = feet - tall, k = tall / 100, way = rng() < 0.5 ? 1 : -1, wide = 0.86 + rng() * 0.3;
  const skirt = rng() < 0.35, legs = b.pick(['#1c2030', '#2c2622', '#38425c', '#15131a', '#6a5a48']), skin = b.pick(SKIN), hair = b.pick(HAIR), pose = Math.floor(rng() * 4);
  const limb = (colour: string, w: number, light: number, pts: readonly (readonly [number, number])[]): void => {
    const v = Math.round(light * 255);
    for (const ctx of [b.c, b.e]) {
      ctx.strokeStyle = ctx === b.c ? colour : `rgb(${v},${v},${v})`;
      ctx.lineWidth = w * k;
      ctx.lineCap = ctx.lineJoin = 'round';
      ctx.beginPath();
      for (const [px, py] of pts) ctx.lineTo(x + px * k * way, y + py * k);
      ctx.stroke();
    }
  };
  // Legs, one of them bent a little.
  limb(skirt ? skin : legs, skirt ? 4.5 : 7, strength * 0.8, [[-4.5, 58], [-5.5, 97]]);
  limb(skirt ? skin : legs, skirt ? 4.5 : 7, strength * 0.7, [[4.5, 58], [7, 78], [5, 97]]);
  const long = skirt ? 72 : rng() < 0.3 ? 76 : 57;
  shape(b, coat, strength, (ctx) => {
    ctx.moveTo(x - 5 * k, y + 18 * k);
    ctx.quadraticCurveTo(x - 14 * k * wide, y + 20 * k, x - 12 * k * wide, y + 36 * k);
    ctx.lineTo(x - (long > 60 ? 13 : 9.5) * k * wide, y + long * k);
    ctx.lineTo(x + (long > 60 ? 13 : 9.5) * k * wide, y + long * k);
    ctx.lineTo(x + 12 * k * wide, y + 36 * k);
    ctx.quadraticCurveTo(x + 14 * k * wide, y + 20 * k, x + 5 * k, y + 18 * k);
  });
  // The side away from the lamps, then the arms.
  shape(b, 'rgba(0,0,0,0.3)', strength * 0.6, (ctx) => ctx.rect(x + (way > 0 ? 3 : -11) * k, y + 22 * k, 8 * k, 34 * k));
  const arm = (side: number, to: readonly (readonly [number, number])[]): void => {
    limb(coat, 5.5, strength * 1.05, [[side * 11 * wide, 24], ...to]);
    const [hx, hy] = to[to.length - 1];
    oval(b, x + hx * k * way, y + hy * k, 2.6 * k, 2.8 * k, skin, strength * 1.2);
  };
  arm(-1, [[-14, 40], [-12, 55]]);
  if (pose === 0) arm(1, [[15, 38], [13, 54]]);
  else if (pose === 1) arm(1, [[17, 36], [10, 26]]);
  else if (pose === 2) arm(1, [[18, 34], [24, 24]]);
  else {
    arm(1, [[14, 40], [15, 53]]);
    // A bag.
    b.lit(x + (way > 0 ? 9 : -19) * k, y + 56 * k, 11 * k, 13 * k, b.pick(['#c03a2a', '#e8d8b0', '#2a5a4a', '#d8902a']), strength * 1.2);
  }
  oval(b, x, y + 9 * k, 6 * k, 8 * k, skin, strength * 1.3);
  shape(b, hair, strength, (ctx) => ctx.ellipse(x - 1.2 * k * way, y + 6 * k, 7 * k, 6.4 * k, 0, Math.PI * 0.95, Math.PI * 2.05));
  if (skirt) shape(b, hair, strength, (ctx) => ctx.ellipse(x - 5 * k * way, y + 13 * k, 3.4 * k, 9 * k, 0, 0, 7));
}

/** Dummy in a dress or a suit. */
function dummy(b: Brush, x: number, dress: string, skirt: boolean): void {
  oval(b, x, 116, 5.5, 8, '#e9d9cc', 0.7);
  shape(b, dress, 0.75, (ctx) => {
    ctx.moveTo(x - 13, 130);
    ctx.lineTo(x + 13, 130);
    ctx.lineTo(x + 7, 160);
    ctx.lineTo(x + (skirt ? 21 : 10), 206);
    ctx.lineTo(x - (skirt ? 21 : 10), 206);
    ctx.lineTo(x - 7, 160);
  });
  b.lit(x - 5, 206, 3, 24, '#cbb8aa', 0.45);
  b.lit(x + 3, 206, 3, 24, '#cbb8aa', 0.45);
}

/** Lamps under the ceiling, each with a soft cone below it. */
function spots(b: Brush, xs: readonly number[], colour: string): void {
  for (const x of xs) {
    b.c.globalAlpha = b.e.globalAlpha = 0.18;
    shape(b, colour, 1, (ctx) => {
      ctx.moveTo(x - 5, TOP + 6);
      ctx.lineTo(x + 5, TOP + 6);
      ctx.lineTo(x + 30, FLOOR);
      ctx.lineTo(x - 30, FLOOR);
    });
    b.c.globalAlpha = b.e.globalAlpha = 1;
    oval(b, x, TOP + 6, 7, 4, '#fffaf0', 1);
  }
}
/** Lamp on a cord. */
function pendant(b: Brush, x: number, y: number, r: number, colour: string): void {
  b.lit(x - 0.8, TOP, 1.6, y - TOP, '#221a1c', 0.1);
  oval(b, x, y, r, r * 0.8, colour, 1);
}

/** Glass is held by dark frames; a door in one of the fields. */
function frames(b: Booth, xs: readonly number[], colour = 'rgb(28,24,32)', door?: readonly [number, number]): void {
  const { c, e } = b.on(Sheet.Front);
  const bar = (x: number, y: number, w: number, h: number): void => {
    fill(c, colour, x, y, w, h);
    fill(e, '#fff', x, y, w, h);
  };
  for (const x of [10, ...xs, W - 14]) bar(x, TOP - 4, 4.5, FLOOR - TOP + 4);
  bar(10, TOP - 4, W - 20, 5);
  if (door) {
    bar(door[0], TOP + 34, door[1], 4);
    bar(door[0] + door[1] - 14, 158, 3, 26);
  }
  // Plinth, and a wet shine on the pavement in front of it.
  bar(0, FLOOR, W, H - FLOOR);
}

/** Board with the name: neon on a dark board, or a box lit from inside. */
function board(b: Booth, text: string, colour: string, back: string, kind: 'neon' | 'box' = 'neon'): void {
  const { c, e } = b.on(Sheet.Front);
  fill(c, back, 0, 0, W, 52);
  fill(c, 'rgba(0,0,0,0.45)', 0, 50, W, 5);
  if (kind === 'neon') {
    word(b, text, W / 2, 28, 42, 300, colour, false, 210);
    return;
  }
  b.lit(34, 6, W - 68, 38, colour, 0.62);
  c.fillStyle = back;
  e.fillStyle = '#0c0c0c';
  for (const ctx of [c, e]) {
    ctx.font = `800 36px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.letterSpacing = '5px';
    ctx.fillText(text, W / 2, 27, 260);
    ctx.letterSpacing = '0px';
  }
}

/** Striped awning over the window. */
function awning(b: Booth, a: string, z = 'rgb(232,222,206)'): void {
  const { c, e } = b.on(Sheet.Front);
  for (let k = 0; k < 14; k++) {
    fill(c, k % 2 ? a : z, k * 25, 52, 25, 20);
    c.fillStyle = k % 2 ? a : z;
    c.beginPath();
    c.ellipse(k * 25 + 12.5, 72, 12.5, 7, 0, 0, Math.PI);
    c.fill();
    fill(e, '#1c1c1c', k * 25, 52, 25, SILL - 52);
    fill(e, '#fff', k * 25, SILL, 25, 72 - SILL);
    e.fillStyle = '#fff';
    e.beginPath();
    e.ellipse(k * 25 + 12.5, 72, 12.5, 7, 0, 0, Math.PI);
    e.fill();
  }
}

const boutiques: readonly Front[] = [
  (b) => {
    room(b, 'rgb(62,26,44)', '#ffb0cc', '#a04070', 0.8, 0.4);
    // Dresses on a rail along the wall, a mirror.
    b.lit(24, 108, 190, 3, '#fff0f4', 0.8);
    for (let k = 0; k < 19; k++) b.lit(28 + k * 9.6, 111, 8, 46 + (k % 3) * 9, b.pick(['#c81848', '#f2e6da', '#26223a', '#d49a2c', '#3a7a8a', '#e87aa0', '#5a2a5a']), 0.6);
    b.lit(246, 84, 62, 140, '#8a5a34', 0.5);
    b.lit(251, 89, 52, 130, '#e8d0e0', 0.8);
    b.on(Sheet.Far);
    guest(b, 196, 104, '#3c1c2e');
    guest(b, 128, 100, '#e8dcc8');
    pendant(b, 90, 84, 9, '#fff0f4');
    pendant(b, 250, 84, 9, '#fff0f4');
    b.on(Sheet.Near);
    spots(b, [58, 130, 220, 292], '#ffe6ee');
    dummy(b, 58, '#c81848', true);
    dummy(b, 112, '#f2e6da', true);
    dummy(b, 262, '#26223a', false);
    dummy(b, 304, '#d49a2c', true);
    frames(b, [84, 156, 226], undefined, [160, 66]);
    board(b, 'LUCINDA', '#ff5aa0', 'rgb(26,12,22)');
  },
  (b) => {
    // Watches and rings: dark velvet, small islands of light.
    room(b, 'rgb(24,26,40)', '#3a4270', '#1a1c30', 0.6, 0.3);
    for (let k = 0; k < 5; k++) {
      b.lit(24 + k * 64, 88, 46, 74, '#7a5a30', 0.5);
      b.lit(27 + k * 64, 91, 40, 68, '#ffe2a8', 0.85);
      for (let r = 0; r < 3; r++) b.lit(27 + k * 64, 110 + r * 18, 40, 2, '#6a4a28', 0.5);
      for (let r = 0; r < 9; r++) oval(b, 34 + k * 64 + (r % 3) * 12, 104 + Math.floor(r / 3) * 18, 3, 4, r % 2 ? '#8a6420' : '#5a6a80', 0.7);
    }
    b.on(Sheet.Far);
    guest(b, 176, 106, '#16141f', 0.3);
    guest(b, 250, 101, '#5a2430', 0.34);
    b.lit(60, 186, 130, 5, '#ffe9b8', 1);
    b.lit(60, 191, 130, 47, '#3a2c22', 0.4);
    b.on(Sheet.Near);
    for (const x of [62, 122, 234, 292]) {
      b.lit(x - 24, 176, 48, 4, '#ffe9b8', 1);
      b.lit(x - 24, 180, 48, 58, '#4a2030', 0.5);
      for (let k = 0; k < 4; k++) oval(b, x - 16 + k * 11, 171, 3, 5, k % 2 ? '#ffd46a' : '#e8f4ff', 1);
      pendant(b, x, 100, 9, '#ffe2a0');
    }
    frames(b, [92, 148, 204, 264], 'rgb(120,92,46)', [150, 52]);
    board(b, 'FELDORA', '#ffd79a', 'rgb(16,16,26)');
  },
  (b) => {
    // Trainers on glass shelves and a wall that is one big screen.
    room(b, 'rgb(36,60,76)', '#d9f2ff', '#6a9fc0', 0.85, 0.45);
    b.lit(26, 82, 126, 104, '#1a5cff', 0.9);
    shape(b, '#ff4a2a', 1, (ctx) => {
      for (const [x, y] of [[44, 168], [98, 96], [138, 96], [92, 168]] as const) ctx.lineTo(x, y);
    });
    for (let r = 0; r < 5; r++) {
      b.lit(176, 104 + r * 27, 156, 3, '#ffffff', 0.9);
      for (let k = 0; k < 6; k++) b.lit(180 + k * 26, 94 + r * 27, 17, 9, b.pick(['#e8362a', '#f5f5f0', '#20242e', '#ffb020', '#1fa0c8']), 0.75);
    }
    b.on(Sheet.Far);
    guest(b, 160, 102, '#e8502a', 0.45);
    guest(b, 86, 96, '#22303c', 0.4);
    b.lit(214, 208, 90, 30, '#e8eef2', 0.6);
    for (let k = 0; k < 3; k++) b.lit(222 + k * 28, 199, 18, 9, b.pick(['#e8362a', '#20242e', '#ffb020']), 0.7);
    b.on(Sheet.Near);
    for (const x of [44, 108, 236, 300]) {
      b.lit(x - 15, 196, 30, 42, '#f4f8fa', 0.75);
      b.lit(x - 11, 186, 22, 10, b.pick(['#ff4a2a', '#1a5cff', '#ffc020', '#20242e']), 0.9);
    }
    frames(b, [148, 190], undefined, [150, 42]);
    board(b, 'SPORTS SHOP', '#eaf8ff', 'rgb(18,52,120)', 'box');
  },
  (b) => {
    // Records and posters under violet light.
    room(b, 'rgb(44,26,66)', '#a56aff', '#4a2486', 0.75, 0.4);
    for (let r = 0; r < 3; r++) for (let k = 0; k < 9; k++) b.lit(24 + k * 34, 78 + r * 33, 27, 27, b.pick(['#ffcf3a', '#ff4a7a', '#2ad8ff', '#f4ead8', '#ff7a2a', '#1a1426']), 0.7);
    b.on(Sheet.Far);
    guest(b, 96, 108, '#d8c02a', 0.4);
    guest(b, 206, 100, '#2a1a3a', 0.4);
    guest(b, 286, 104, '#b8342a', 0.36);
    b.on(Sheet.Near);
    for (let k = 0; k < 6; k++) b.lit(20 + k * 53, 198, 47, 40, '#5a3420', 0.4);
    for (let k = 0; k < 40; k++) b.lit(22 + k * 7.8, 187 + (k % 3), 5.4, 13, b.pick(['#f4ead8', '#ff6a5a', '#7ad0ff', '#ffd25a']), 0.65);
    frames(b, [116, 226], undefined, [230, 104]);
    board(b, 'VINYL 33', '#c58aff', 'rgb(20,10,34)');
  },
];

const bars: readonly Front[] = [
  (b) => {
    room(b, 'rgb(50,28,20)', '#ffb050', '#7a3014', 0.8, 0.3);
    // Bottles on shelves lit from behind.
    for (let r = 0; r < 3; r++) {
      b.lit(18, 78 + r * 31, 314, 27, '#ffcf7a', 0.95);
      for (let k = 0; k < 31; k++) b.lit(21 + k * 10, 84 + r * 31 + b.rng() * 6, 5, 21, b.pick(['#7a3a10', '#2a6a3a', '#e8a030', '#8a1a20', '#c8e0d0']), 0.45);
    }
    b.on(Sheet.Far);
    guest(b, 176, 104, '#f0ece4', 0.5, 226);
    b.lit(14, 184, 322, 54, '#4a2212', 0.3);
    b.lit(14, 181, 322, 4, '#ffb868', 0.9);
    for (const x of [96, 176, 256]) pendant(b, x, 92, 9, '#fff0c8');
    b.on(Sheet.Near);
    // They sit with their backs to the street.
    for (const x of [60, 108, 214, 262, 304]) guest(b, x, 84 + b.rng() * 10, b.pick(['#5a2028', '#2a3a5a', '#3a4a34', '#8a6a3a', '#26202a']), 0.2, 234);
    frames(b, [128, 196], 'rgb(34,20,16)', [130, 68]);
    board(b, 'BAR 99', '#ff8a2e', 'rgb(24,12,12)');
  },
  (b) => {
    // Noodles: red lanterns, a short curtain, steam.
    room(b, 'rgb(74,18,16)', '#ffd9a0', '#b05a24', 0.9, 0.45);
    for (let k = 0; k < 6; k++) {
      b.lit(24 + k * 52, 96, 42, 58, k % 2 ? '#8a1c14' : '#f4e2c0', 0.7);
      for (let r = 0; r < 4; r++) b.lit(30 + k * 52, 104 + r * 12, 12 + b.rng() * 18, 4, k % 2 ? '#ffd27a' : '#5a1a14', 0.6);
    }
    b.on(Sheet.Far);
    guest(b, 220, 112, '#f4ece0', 0.6, 214);
    guest(b, 120, 110, '#f4ece0', 0.6, 214);
    b.lit(14, 180, 322, 58, '#6a2c16', 0.35);
    b.lit(14, 176, 322, 6, '#ffc880', 0.9);
    b.c.globalAlpha = b.e.globalAlpha = 0.25;
    for (const x of [160, 176, 270]) oval(b, x, 150, 16, 26, '#fff4e4', 1);
    b.c.globalAlpha = b.e.globalAlpha = 1;
    b.on(Sheet.Near);
    for (const x of [58, 150, 196, 290]) guest(b, x, 88, b.pick(['#24303e', '#5a5a34', '#7a2a3a', '#d0c8b8']), 0.24);
    for (let k = 0; k < 8; k++) b.lit(16 + k * 40, 62, 37, 30, k % 2 ? '#d8241c' : '#b81a18', 0.6);
    for (const x of [36, 116, 234, 314]) {
      oval(b, x, 116, 15, 18, '#ff3a1c', 1);
      b.lit(x - 8, 97, 16, 3, '#1a0c0c', 0);
      b.lit(x - 8, 133, 16, 3, '#1a0c0c', 0);
    }
    frames(b, [106, 244], 'rgb(46,14,12)');
    board(b, 'NOODLES', '#ffe2b0', 'rgb(150,24,18)', 'box');
  },
  (b) => {
    // Jazz: blue dark, one warm light on the stage.
    room(b, 'rgb(20,20,44)', '#3a50d8', '#241858', 0.6, 0.3);
    for (let k = 0; k < 16; k++) b.lit(20 + k * 20, 66, 9, 150, k % 2 ? '#2a1470' : '#4a28a8', 0.4);
    b.c.globalAlpha = b.e.globalAlpha = 0.6;
    shape(b, '#ff7ac0', 1, (ctx) => {
      for (const [x, y] of [[168, TOP], [182, TOP], [240, 220], [112, 220]] as const) ctx.lineTo(x, y);
    });
    b.c.globalAlpha = b.e.globalAlpha = 1;
    b.on(Sheet.Far);
    b.lit(96, 212, 158, 26, '#4a2058', 0.35);
    guest(b, 172, 96, '#c8243a', 0.5, 214);
    guest(b, 226, 92, '#1c1c30', 0.3, 214);
    shape(b, '#ffc24a', 0.9, (ctx) => ctx.ellipse(188, 168, 5, 17, -0.5, 0, 7));
    b.lit(108, 176, 34, 38, '#14101e', 0.3);
    b.lit(108, 186, 30, 4, '#fff6e8', 0.8);
    b.on(Sheet.Near);
    for (const x of [44, 78, 282, 316]) {
      guest(b, x, 80, b.pick(['#2a2450', '#4a1a3a', '#1a3050', '#50304a']), 0.2);
      oval(b, x + 15, 200, 4, 4, '#ffb45a', 1);
    }
    frames(b, [94, 254], 'rgb(16,14,30)');
    board(b, 'JAZZ', '#46c8ff', 'rgb(10,10,26)');
  },
  (b) => {
    room(b, 'rgb(58,42,32)', '#ffdca4', '#b87a40', 0.85, 0.45);
    b.lit(26, 84, 108, 62, '#241c18', 0.12);
    for (let k = 0; k < 5; k++) b.lit(34, 92 + k * 11, 40 + b.rng() * 46, 3, '#f0e8d8', 0.6);
    for (let r = 0; r < 3; r++) {
      b.lit(168, 100 + r * 24, 156, 3, '#6a4426', 0.6);
      for (let k = 0; k < 12; k++) b.lit(172 + k * 12.6, 88 + r * 24, 8, 12, b.pick(['#fff6ea', '#3a6a5a', '#b84a2a', '#e8c070']), 0.7);
    }
    b.on(Sheet.Far);
    guest(b, 92, 104, '#3a5a48', 0.5, 226);
    b.lit(30, 178, 124, 60, '#5a3a24', 0.45);
    b.lit(30, 175, 124, 4, '#ffe2b0', 0.9);
    b.lit(58, 158, 32, 18, '#c8ccd0', 0.7);
    for (const x of [176, 236, 296]) pendant(b, x, 100, 12, '#fff2cc');
    b.on(Sheet.Near);
    // Two of them at a table by the window.
    guest(b, 204, 82, '#7a2a22', 0.42);
    guest(b, 270, 84, '#2a4a78', 0.42);
    b.lit(220, 192, 36, 3, '#f0d8b0', 0.8);
    b.lit(236, 195, 4, 43, '#4a3020', 0.3);
    b.lit(226, 185, 6, 7, '#ffffff', 0.8);
    b.lit(244, 185, 6, 7, '#ffffff', 0.8);
    frames(b, [144, 160], undefined);
    awning(b, 'rgb(40,92,72)');
    board(b, 'COFFEE', '#ffe0a8', 'rgb(24,34,30)');
  },
];

const corners: readonly Front[] = [
  (b) => {
    // Flowers, inside and in buckets by the door.
    room(b, 'rgb(34,58,44)', '#f4ffd8', '#6a9a58', 0.85, 0.45);
    const bloom = (n: number, x0: number, x1: number, y0: number, y1: number): void => {
      for (let k = 0; k < n; k++) {
        const x = x0 + b.rng() * (x1 - x0), y = y0 + b.rng() * (y1 - y0);
        oval(b, x, y + 5, 5, 6, b.pick(['#2a6a34', '#3f8a3e', '#1f5030']), 0.45);
        oval(b, x, y, 4.5, 4.5, b.pick(['#ff4a6a', '#ffd23a', '#ff8ac0', '#fff4ea', '#b05aff', '#ff6a2a']), 0.85);
      }
    };
    for (let r = 0; r < 3; r++) {
      bloom(34, 18, 332, 92 + r * 40, 116 + r * 40);
      b.lit(14, 124 + r * 40, 322, 3, '#f0f4e0', 0.7);
    }
    b.on(Sheet.Far);
    guest(b, 176, 100, '#2c5a44', 0.5);
    b.lit(214, 188, 100, 50, '#7a5a3a', 0.45);
    b.on(Sheet.Near);
    for (const x of [28, 62, 96, 226, 262, 298]) {
      b.lit(x, 206, 28, 32, b.pick(['#8a98a4', '#c86a3a', '#e8e0d0']), 0.5);
      bloom(9, x + 2, x + 26, 182, 204);
    }
    frames(b, [140, 208], undefined, [142, 66]);
    awning(b, 'rgb(196,60,96)');
    board(b, 'FLOWERS', '#8dff9a', 'rgb(18,40,30)');
  },
  (b) => {
    // Closed: a shutter with a lamp over it and what somebody sprayed on it.
    const { c, e, rng } = b;
    fill(c, 'rgb(54,46,52)', 0, 0, W, H);
    fill(e, '#000', 0, 0, W, SILL);
    fill(e, '#fff', 0, SILL, W, H - SILL);
    for (let k = 0; k < 22; k++) {
      const v = Math.max(0, 70 - k * 5);
      fill(c, k % 2 ? `rgb(${120 + v},${122 + v * 0.8},${134 + v * 0.3})` : `rgb(${92 + v},${94 + v * 0.8},${106 + v * 0.3})`, 16, 60 + k * 8, W - 32, 8);
    }
    c.lineCap = c.lineJoin = 'round';
    for (const [colour, w, d] of [['rgb(24,20,34)', 17, 0], [b.pick(['rgb(255,90,60)', 'rgb(60,220,200)']), 10, 0], ['rgb(255,240,220)', 2, -2]] as const) {
      c.strokeStyle = colour;
      c.lineWidth = w;
      c.beginPath();
      for (let k = 0; k <= 9; k++) c.lineTo(60 + k * 25, 158 + (k % 2 ? -36 : 26) + Math.sin(k * 2.1) * 12 + d);
      c.stroke();
    }
    for (let k = 0; k < 8; k++) fill(c, 'rgba(40,34,40,0.35)', 20 + rng() * 300, 190 + rng() * 40, 16, 10);
    fill(c, 'rgb(44,40,48)', 0, 0, W, 50);
    b.lit(W / 2 - 34, 50, 68, 7, '#ffe2b0', 1);
    c.fillStyle = 'rgb(180,168,150)';
    c.font = `800 34px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('WATCH REPAIRS', W / 2, 27, 280);
  },
  (b) => {
    // Open all night: white tubes, full shelves, fridges.
    room(b, 'rgb(40,56,60)', '#f2fff4', '#aed4c0', 1, 0.6);
    const shelf = (x: number, y: number, w: number, strength: number): void => {
      b.lit(x, y + 17, w, 3, '#d8e4dc', strength);
      for (let k = 0; k < w / 8.2 - 0.5; k++) b.lit(x + 1 + k * 8.2, y + b.rng() * 4, 6.4, 17, b.pick(['#e8362a', '#f6c02a', '#2a7ad8', '#3aa04a', '#f4f0e6', '#ff7a2a', '#7a3aa0']), strength);
    };
    for (let r = 0; r < 5; r++) shelf(16, 90 + r * 28, 214, 0.65);
    b.lit(236, 84, 98, 154, '#bfeaff', 1);
    for (let r = 0; r < 5; r++) for (let k = 0; k < 11; k++) b.lit(240 + k * 8.4, 92 + r * 29, 5.4, 19, b.pick(['#1a8a4a', '#d82a2a', '#2a5ad8', '#ffb02a']), 0.6);
    b.on(Sheet.Far);
    for (let k = 0; k < 4; k++) b.lit(20 + k * 82, TOP + 4, 62, 5, '#ffffff', 1);
    for (let r = 0; r < 3; r++) shelf(150, 154 + r * 27, 74, 0.7);
    guest(b, 118, 106, '#d8402a', 0.5);
    guest(b, 262, 101, '#2a3a5a', 0.45);
    b.on(Sheet.Near);
    b.lit(22, 196, 70, 42, '#e84a2a', 0.6);
    for (let k = 0; k < 8; k++) b.lit(25 + k * 8.2, 180, 6.4, 16, b.pick(['#f6c02a', '#3aa04a', '#f4f0e6', '#2a7ad8']), 0.8);
    frames(b, [236, 116], 'rgb(210,214,220)', [120, 116]);
    board(b, '24 HOURS', '#5affc0', 'rgb(12,44,40)', 'box');
  },
  (b) => {
    // Amusement arcade: cabinets with their screens.
    room(b, 'rgb(26,18,44)', '#6a34c8', '#2a1454', 0.6, 0.35);
    const cabinet = (x: number, i: number, y = 108): void => {
      b.lit(x, y, 44, 238 - y, i % 2 ? '#2a1c50' : '#5a1868', 0.4);
      b.lit(x + 4, y + 3, 36, 13, b.pick(['#ffd23a', '#ff4a8a', '#3affd8']), 1);
      b.lit(x + 5, y + 22, 34, 34, b.pick(['#2ad8ff', '#4aff6a', '#ff5ac8', '#ffb03a']), 0.9);
      for (let k = 0; k < 7; k++) b.lit(x + 8 + b.rng() * 26, y + 26 + b.rng() * 24, 5, 4, '#10081e', 0.2);
      b.lit(x + 2, y + 64, 40, 6, '#ff5a3a', 0.7);
    };
    for (let k = 0; k < 7; k++) cabinet(18 + k * 46, k, 116);
    b.on(Sheet.Far);
    guest(b, 92, 98, '#3a6a9a', 0.32);
    guest(b, 206, 86, '#c8502a', 0.32);
    guest(b, 300, 100, '#4a3a5a', 0.3);
    b.on(Sheet.Near);
    [30, 96, 262].forEach((x, i) => cabinet(x, i));
    frames(b, [188, 216], 'rgb(18,12,30)');
    board(b, 'ARCADE', '#ff4ad0', 'rgb(16,8,28)');
  },
];

const lobbies: readonly Front[] = [
  (b) => {
    // Entrance: chandelier, desk, columns, a picture on the wall.
    room(b, 'rgb(94,70,52)', '#ffe2a8', '#c08a50', 0.95, 0.5);
    for (const x of [20, 96, 240, 316]) b.lit(x, TOP, 13, FLOOR - TOP, '#d8a868', 0.55);
    b.lit(128, 96, 94, 58, '#8a6030', 0.6);
    b.lit(133, 101, 84, 48, '#2a5a78', 0.7);
    b.lit(133, 128, 84, 21, '#e88a4a', 0.7);
    b.on(Sheet.Far);
    for (const [y, r] of [[86, 34], [97, 24], [107, 12]] as const) for (let k = -r; k <= r; k += 6) oval(b, 175 + k, y, 3, 4, '#fffbe8', 1);
    guest(b, 78, 108, '#7a1c2c', 0.5, 222);
    b.lit(48, 188, 74, 50, '#6a3a1e', 0.45);
    b.lit(48, 185, 74, 4, '#ffd690', 1);
    guest(b, 206, 104, '#e8e0d0', 0.5);
    b.on(Sheet.Near);
    guest(b, 274, 106, '#1c2a4a', 0.34);
    b.lit(286, 216, 24, 22, '#8a4a24', 0.5);
    for (const x of [34, 318]) for (let k = -3; k <= 3; k++) shape(b, k % 2 ? '#2f7a40' : '#1f5a34', 0.45, (ctx) => ctx.ellipse(x + k * 6, 178 + Math.abs(k) * 6, 4, 30, k * 0.24, 0, 7));
    frames(b, [128, 220], 'rgb(120,86,48)');
    board(b, 'SAIL HOTEL', '#ffd08a', 'rgb(58,20,26)');
  },
  (b) => {
    // Dinner by candle light.
    room(b, 'rgb(84,58,50)', '#ffcf8a', '#8a4028', 0.8, 0.38);
    for (const x of [40, 120, 200, 280]) {
      b.lit(x, 92, 40, 50, '#5a3018', 0.5);
      b.lit(x + 4, 96, 32, 42, b.pick(['#c86a3a', '#3a6a7a', '#d8b060', '#7a3a4a']), 0.6);
    }
    b.on(Sheet.Far);
    guest(b, 176, 106, '#f0ece6', 0.5);
    for (const x of [58, 292]) {
      guest(b, x - 24, 78, b.pick(['#4a2a44', '#2c3c60']), 0.34);
      guest(b, x + 24, 80, b.pick(['#7a2c34', '#6a4a2a']), 0.34);
      b.lit(x - 18, 196, 36, 30, '#f0e0d0', 0.5);
    }
    for (const x of [58, 134, 216, 292]) pendant(b, x, 92, 11, '#fff0c4');
    b.on(Sheet.Near);
    for (const x of [118, 236]) {
      guest(b, x - 26, 78, b.pick(['#4a2a44', '#2c3c60', '#7a2c34']), 0.34);
      guest(b, x + 26, 80, b.pick(['#3a4a34', '#1c2438', '#8a6a3a']), 0.34);
      b.lit(x - 20, 196, 40, 4, '#fff6ea', 0.85);
      b.lit(x - 18, 200, 36, 28, '#f0e0d0', 0.5);
      oval(b, x, 189, 2.4, 5, '#ffd25a', 1);
    }
    frames(b, [96, 175, 252], 'rgb(70,44,36)');
    awning(b, 'rgb(128,30,40)', 'rgb(128,30,40)');
    board(b, 'RESTAURANT', '#ffc070', 'rgb(40,18,18)');
  },
  (b) => {
    // Winter garden with armchairs.
    room(b, 'rgb(70,78,70)', '#fff0cc', '#9a9a68', 0.85, 0.45);
    const plant = (x: number, k0 = 1): void => {
      for (let k = -4; k <= 4; k++) shape(b, k % 2 ? '#2f7a40' : '#1f5a34', 0.45, (ctx) => ctx.ellipse(x + k * 7 * k0, 150 + Math.abs(k) * 7, 4, 34, k * 0.22, 0, 7));
      b.lit(x - 11, 200, 22, 38, '#c8b8a0', 0.45);
    };
    for (let k = 0; k < 8; k++) b.lit(20 + k * 42, 74, 30, 110, '#b8d8c8', 0.7);
    for (const x of [60, 180, 290]) plant(x, 0.8);
    b.on(Sheet.Far);
    guest(b, 236, 104, '#4a3a5a', 0.42);
    for (const [x, colour] of [[120, '#b83a4a'], [180, '#b83a4a'], [292, '#2a6a8a']] as const) shape(b, colour, 0.55, (ctx) => ctx.roundRect(x - 18, 184, 36, 50, 9));
    b.on(Sheet.Near);
    spots(b, [96, 196, 262], '#fff0d0');
    plant(44);
    plant(308);
    shape(b, '#2a6a8a', 0.5, (ctx) => ctx.roundRect(200, 186, 38, 50, 9));
    guest(b, 150, 100, '#d8a83a', 0.42);
    frames(b, [118, 184, 280], 'rgb(214,204,188)');
    board(b, 'CORAL HOTEL', '#7af0ff', 'rgb(22,40,48)');
  },
  (b) => {
    // Piano bar in blue and gold.
    room(b, 'rgb(48,44,70)', '#ffc890', '#5a3a6a', 0.8, 0.4);
    for (let k = 0; k < 13; k++) b.lit(18 + k * 26, TOP, 14, 150, k % 2 ? '#3a3a7a' : '#5a50a0', 0.5);
    for (const x of [90, 176, 262]) oval(b, x, 104, 12, 15, '#ffe2a0', 1);
    b.on(Sheet.Far);
    for (let k = 0; k < 11; k++) b.lit(24 + k * 29, TOP + 2, 3, 30 + 18 * Math.sin(k * 1.9), '#ffe6b0', 0.8);
    guest(b, 186, 86, '#e8e4dc', 0.5);
    shape(b, '#1c1828', 0.35, (ctx) => {
      for (const [x, y] of [[196, 176], [300, 168], [314, 196], [300, 208], [196, 208]] as const) ctx.lineTo(x, y);
      ctx.rect(204, 206, 6, 32);
      ctx.rect(292, 206, 6, 32);
    });
    b.lit(196, 188, 40, 4, '#fff8ee', 0.9);
    b.on(Sheet.Near);
    guest(b, 66, 104, '#9a2048', 0.36);
    guest(b, 100, 108, '#20243c', 0.32);
    frames(b, [130, 160], 'rgb(150,116,64)', [132, 30]);
    board(b, 'PIANO', '#ffb45a', 'rgb(18,18,40)');
  },
];

const KINDS = [boutiques, bars, corners, lobbies];

/** Paints the four shops of a kind on their sheets, which are clear before. */
export function paintShops(kind: number, sheets: readonly Canvas2[], rng: () => number): void {
  KINDS[kind].forEach((front, i) => {
    const all = sheets.flatMap(({ c, e }) => [c, e]);
    for (const ctx of all) {
      ctx.save();
      ctx.translate((i % 2) * 256, Math.floor(i / 2) * 256);
      ctx.beginPath();
      ctx.rect(0, 0, 256, 256);
      ctx.clip();
      ctx.scale(256 / W, 1);
    }
    front(new Booth(sheets, rng));
    for (const ctx of all) ctx.restore();
  });
}

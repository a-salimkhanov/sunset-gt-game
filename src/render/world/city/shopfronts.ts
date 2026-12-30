import { FONT, fill, word, type Brush, type Painter } from './brush';

/**
 * Shop fronts seen from a car: every layer holds four of a kind, two by two. One is painted
 * in a field of 350 by 256 units, which is 6 m of pavement and 4.4 m of height.
 */
const W = 350, H = 256;
/** The shop window: between the board with the name and the plinth. */
const TOP = 62, FLOOR = 238;

type Front = (b: Brush) => void;

const four = (fronts: readonly Front[]): Painter => (b) => {
  fronts.forEach((front, i) => {
    for (const ctx of [b.c, b.e]) {
      ctx.save();
      ctx.translate((i % 2) * 256, Math.floor(i / 2) * 256);
      ctx.beginPath();
      ctx.rect(0, 0, 256, 256);
      ctx.clip();
      ctx.scale(256 / W, 1);
    }
    front(b);
    for (const ctx of [b.c, b.e]) ctx.restore();
  });
};

/** Wall, window and what is behind the glass: light falls from the ceiling and gets weaker below. */
function room({ c, e }: Brush, wall: string, high: string, low: string, top = 0.95, bottom = 0.3, x = 14, w = W - 28): void {
  fill(c, wall, 0, 0, W, H);
  fill(e, '#000', 0, 0, W, H);
  const paint = (ctx: CanvasRenderingContext2D, a: string, z: string): void => {
    const g = ctx.createLinearGradient(0, TOP, 0, FLOOR);
    g.addColorStop(0, a);
    g.addColorStop(1, z);
    ctx.fillStyle = g;
    ctx.fillRect(x, TOP, w, FLOOR - TOP);
  };
  const grey = (v: number): string => `rgb(${Math.round(v * 255)},0,0)`;
  paint(c, high, low);
  paint(e, grey(top), grey(bottom));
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

/** Somebody who stands inside, from the floor up: only a few soft shapes, the light is behind them. */
function guest(b: Brush, x: number, tall: number, coat: string, strength = 0.22, feet = FLOOR): void {
  const y = feet - tall, k = tall / 100;
  shape(b, coat, strength, (ctx) => {
    ctx.moveTo(x - 13 * k, feet);
    ctx.lineTo(x - 11 * k, y + 48 * k);
    ctx.quadraticCurveTo(x - 19 * k, y + 22 * k, x - 7 * k, y + 19 * k);
    ctx.lineTo(x + 7 * k, y + 19 * k);
    ctx.quadraticCurveTo(x + 19 * k, y + 22 * k, x + 11 * k, y + 48 * k);
    ctx.lineTo(x + 13 * k, feet);
    ctx.lineTo(x + 2 * k, feet);
    ctx.lineTo(x, y + 62 * k);
    ctx.lineTo(x - 2 * k, feet);
  });
  oval(b, x, y + 9 * k, 7 * k, 9 * k, '#5a3a30', strength);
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
function frames(b: Brush, xs: readonly number[], colour = 'rgb(28,24,32)', door?: readonly [number, number]): void {
  const { c, e } = b;
  const bar = (x: number, y: number, w: number, h: number): void => {
    fill(c, colour, x, y, w, h);
    fill(e, '#000', x, y, w, h);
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
function board(b: Brush, text: string, colour: string, back: string, kind: 'neon' | 'box' = 'neon'): void {
  const { c, e } = b;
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
function awning({ c, e }: Brush, a: string, z = 'rgb(232,222,206)'): void {
  for (let k = 0; k < 14; k++) {
    fill(c, k % 2 ? a : z, k * 25, 52, 25, 20);
    c.fillStyle = k % 2 ? a : z;
    c.beginPath();
    c.ellipse(k * 25 + 12.5, 72, 12.5, 7, 0, 0, Math.PI);
    c.fill();
    fill(e, '#1c1c1c', k * 25, 52, 25, 26);
  }
}

const boutiques: readonly Front[] = [
  (b) => {
    room(b, 'rgb(62,26,44)', '#ff9fc0', '#8a2e5a', 0.8, 0.3);
    spots(b, [58, 130, 220, 292], '#ffe6ee');
    dummy(b, 58, '#c81848', true);
    dummy(b, 112, '#f2e6da', true);
    dummy(b, 262, '#26223a', false);
    dummy(b, 304, '#d49a2c', true);
    guest(b, 190, 104, '#3c1c2e');
    frames(b, [84, 156, 226], undefined, [160, 66]);
    board(b, 'ЛЮСИНДА', '#ff5aa0', 'rgb(26,12,22)');
  },
  (b) => {
    // Watches and rings: dark velvet, small islands of light.
    room(b, 'rgb(24,26,40)', '#2a3050', '#10121e', 0.5, 0.2);
    for (const x of [62, 122, 234, 292]) {
      b.lit(x - 24, 150, 48, 4, '#ffe9b8', 1);
      b.lit(x - 24, 154, 48, 44, '#6a5434', 0.5);
      for (let k = 0; k < 4; k++) oval(b, x - 16 + k * 11, 146, 3, 4, k % 2 ? '#ffd46a' : '#e8f4ff', 1);
      pendant(b, x, 100, 9, '#ffe2a0');
    }
    guest(b, 176, 106, '#16141f', 0.1);
    frames(b, [92, 148, 204, 264], 'rgb(120,92,46)', [150, 52]);
    board(b, 'FELDORA', '#ffd79a', 'rgb(16,16,26)');
  },
  (b) => {
    // Trainers on glass shelves and a wall that is one big screen.
    room(b, 'rgb(36,60,76)', '#d9f2ff', '#5a8fb0', 0.85, 0.35);
    b.lit(26, 82, 116, 96, '#1a5cff', 0.9);
    shape(b, '#ff4a2a', 1, (ctx) => {
      for (const [x, y] of [[40, 160], [92, 96], [128, 96], [84, 160]] as const) ctx.lineTo(x, y);
    });
    for (let r = 0; r < 4; r++) {
      b.lit(196, 104 + r * 30, 132, 3, '#ffffff', 0.9);
      for (let k = 0; k < 5; k++) b.lit(200 + k * 26, 94 + r * 30, 17, 9, b.pick(['#e8362a', '#f5f5f0', '#20242e', '#ffb020', '#1fa0c8']), 0.75);
    }
    guest(b, 160, 102, '#22303c');
    frames(b, [148, 190], undefined, [150, 42]);
    board(b, 'СПОРТТОВАРЫ', '#eaf8ff', 'rgb(18,52,120)', 'box');
  },
  (b) => {
    // Records and posters under violet light.
    room(b, 'rgb(44,26,66)', '#a56aff', '#3a1a6e', 0.75, 0.3);
    for (let r = 0; r < 2; r++) for (let k = 0; k < 9; k++) b.lit(24 + k * 34, 82 + r * 34, 27, 27, b.pick(['#ffcf3a', '#ff4a7a', '#2ad8ff', '#f4ead8', '#ff7a2a', '#1a1426']), 0.7);
    for (let k = 0; k < 6; k++) b.lit(24 + k * 52, 178, 46, 32, '#5a3420', 0.35);
    for (let k = 0; k < 40; k++) b.lit(26 + k * 7.7, 168 + (k % 3), 5, 12, b.pick(['#f4ead8', '#ff6a5a', '#7ad0ff', '#ffd25a']), 0.55);
    guest(b, 96, 108, '#1e1430');
    guest(b, 236, 100, '#2a1a3a');
    frames(b, [116, 226], undefined, [230, 104]);
    board(b, 'VINYL 33', '#c58aff', 'rgb(20,10,34)');
  },
];

const bars: readonly Front[] = [
  (b) => {
    room(b, 'rgb(50,28,20)', '#ffb050', '#6a2410', 0.8, 0.22);
    // Bottles on shelves lit from behind.
    for (let r = 0; r < 2; r++) {
      b.lit(28, 82 + r * 32, 294, 27, '#ffcf7a', 0.95);
      for (let k = 0; k < 30; k++) b.lit(31 + k * 9.7, 88 + r * 32 + b.rng() * 6, 5, 21, b.pick(['#7a3a10', '#2a6a3a', '#e8a030', '#8a1a20', '#c8e0d0']), 0.45);
    }
    b.lit(14, 184, 322, 54, '#3a1a10', 0.2);
    b.lit(14, 182, 322, 4, '#ffb868', 0.8);
    for (const x of [60, 104, 210, 262, 300]) guest(b, x, 84 + b.rng() * 10, b.pick(['#1a1014', '#2a1418', '#141826']), 0.08, 236);
    for (const x of [82, 176, 270]) pendant(b, x, 96, 9, '#fff0c8');
    frames(b, [128, 196], 'rgb(34,20,16)', [130, 68]);
    board(b, 'BAR 99', '#ff8a2e', 'rgb(24,12,12)');
  },
  (b) => {
    // Noodles: red lanterns, a short curtain, steam.
    room(b, 'rgb(74,18,16)', '#ffd9a0', '#a04818', 0.9, 0.35);
    b.lit(14, 176, 322, 62, '#5a2412', 0.25);
    b.lit(14, 172, 322, 6, '#ffc880', 0.8);
    for (const x of [70, 150, 280]) guest(b, x, 92, '#24161a', 0.12);
    guest(b, 220, 112, '#f0e8dc', 0.5, 200);
    for (let k = 0; k < 8; k++) b.lit(16 + k * 40, 62, 37, 34, k % 2 ? '#d8241c' : '#b81a18', 0.6);
    for (const x of [36, 116, 234, 314]) {
      oval(b, x, 116, 15, 18, '#ff3a1c', 1);
      b.lit(x - 8, 97, 16, 3, '#1a0c0c', 0);
      b.lit(x - 8, 133, 16, 3, '#1a0c0c', 0);
    }
    frames(b, [106, 244], 'rgb(46,14,12)');
    board(b, 'ЛАПША', '#ffe2b0', 'rgb(150,24,18)', 'box');
  },
  (b) => {
    // Jazz: blue dark, one warm light on the stage.
    room(b, 'rgb(20,20,44)', '#3a50d8', '#160e3c', 0.6, 0.2);
    b.c.globalAlpha = b.e.globalAlpha = 0.55;
    shape(b, '#ff7ac0', 1, (ctx) => {
      for (const [x, y] of [[168, TOP], [182, TOP], [236, 212], [116, 212]] as const) ctx.lineTo(x, y);
    });
    b.c.globalAlpha = b.e.globalAlpha = 1;
    b.lit(100, 210, 150, 28, '#2a1034', 0.2);
    guest(b, 176, 92, '#12081c', 0.05, 212);
    shape(b, '#ffc24a', 0.9, (ctx) => ctx.ellipse(192, 166, 5, 17, -0.5, 0, 7));
    for (const x of [44, 74, 286, 316]) {
      guest(b, x, 78, '#0c0a18', 0.04);
      oval(b, x + 14, 200, 4, 4, '#ffb45a', 1);
    }
    frames(b, [94, 254], 'rgb(16,14,30)');
    board(b, 'JAZZ', '#46c8ff', 'rgb(10,10,26)');
  },
  (b) => {
    room(b, 'rgb(58,42,32)', '#ffdca4', '#a86a34', 0.85, 0.35);
    b.lit(26, 84, 108, 62, '#241c18', 0.1);
    for (let k = 0; k < 5; k++) b.lit(34, 92 + k * 11, 40 + b.rng() * 46, 3, '#f0e8d8', 0.6);
    for (const x of [176, 236, 296]) pendant(b, x, 104, 12, '#fff2cc');
    // Two of them at a table by the window.
    for (const x of [206, 268]) guest(b, x, 82, b.pick(['#7a2a22', '#243a58', '#3a4a2a']), 0.3);
    b.lit(222, 190, 32, 3, '#e8d0a8', 0.6);
    b.lit(236, 193, 4, 44, '#4a3020', 0.2);
    guest(b, 92, 100, '#4a3426', 0.25);
    frames(b, [144, 160], undefined);
    awning(b, 'rgb(40,92,72)');
    board(b, 'КОФЕ', '#ffe0a8', 'rgb(24,34,30)');
  },
];

const corners: readonly Front[] = [
  (b) => {
    // Flowers, inside and in buckets by the door.
    room(b, 'rgb(34,58,44)', '#f4ffd8', '#5a8a4a', 0.85, 0.35);
    for (let k = 0; k < 150; k++) {
      const x = 22 + b.rng() * 306, y = 104 + b.rng() * 116;
      oval(b, x, y + 5, 5, 6, b.pick(['#2a6a34', '#3f8a3e', '#1f5030']), 0.4);
      oval(b, x, y, 4.5, 4.5, b.pick(['#ff4a6a', '#ffd23a', '#ff8ac0', '#fff4ea', '#b05aff', '#ff6a2a']), 0.8);
    }
    guest(b, 174, 100, '#2c4a38', 0.4);
    frames(b, [140, 208], undefined, [142, 66]);
    awning(b, 'rgb(196,60,96)');
    board(b, 'ЦВЕТЫ', '#8dff9a', 'rgb(18,40,30)');
  },
  ({ c, e, lit, rng, pick }) => {
    // Closed: a shutter with a lamp over it and what somebody sprayed on it.
    fill(c, 'rgb(54,46,52)', 0, 0, W, H);
    fill(e, '#000', 0, 0, W, H);
    for (let k = 0; k < 22; k++) {
      fill(c, k % 2 ? 'rgb(120,122,134)' : 'rgb(92,94,106)', 16, 60 + k * 8, W - 32, 8);
      fill(e, `rgb(${Math.max(8, 70 - k * 4)},0,0)`, 16, 60 + k * 8, W - 32, 8);
    }
    c.lineCap = c.lineJoin = 'round';
    for (const [colour, w, d] of [['rgb(24,20,34)', 17, 0], [pick(['rgb(255,90,60)', 'rgb(60,220,200)']), 10, 0], ['rgb(255,240,220)', 2, -2]] as const) {
      c.strokeStyle = colour;
      c.lineWidth = w;
      c.beginPath();
      for (let k = 0; k <= 9; k++) c.lineTo(60 + k * 25, 158 + (k % 2 ? -36 : 26) + Math.sin(k * 2.1) * 12 + d);
      c.stroke();
    }
    for (let k = 0; k < 8; k++) fill(c, 'rgba(40,34,40,0.35)', 20 + rng() * 300, 190 + rng() * 40, 16, 10);
    fill(c, 'rgb(44,40,48)', 0, 0, W, 50);
    lit(W / 2 - 34, 50, 68, 7, '#ffe2b0', 1);
    c.fillStyle = 'rgb(180,168,150)';
    c.font = `800 34px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('РЕМОНТ ЧАСОВ', W / 2, 27, 280);
  },
  (b) => {
    // Open all night: white tubes, full shelves, fridges.
    room(b, 'rgb(40,56,60)', '#f2fff4', '#9ec8b4', 1, 0.5);
    for (let k = 0; k < 4; k++) b.lit(24 + k * 80, TOP + 6, 62, 5, '#ffffff', 1);
    for (let r = 0; r < 4; r++) {
      b.lit(22, 122 + r * 28, 208, 3, '#d8e4dc', 0.6);
      for (let k = 0; k < 25; k++) b.lit(24 + k * 8.2, 103 + r * 28 + b.rng() * 4, 6.4, 17, b.pick(['#e8362a', '#f6c02a', '#2a7ad8', '#3aa04a', '#f4f0e6', '#ff7a2a', '#7a3aa0']), 0.62);
    }
    b.lit(246, 90, 82, 148, '#bfeaff', 0.95);
    for (let r = 0; r < 5; r++) for (let k = 0; k < 9; k++) b.lit(250 + k * 8.6, 97 + r * 28, 5.4, 19, b.pick(['#1a8a4a', '#d82a2a', '#2a5ad8', '#ffb02a']), 0.55);
    guest(b, 150, 106, '#2a3a5a', 0.3);
    frames(b, [236, 116], 'rgb(210,214,220)', [120, 116]);
    board(b, '24 ЧАСА', '#5affc0', 'rgb(12,44,40)', 'box');
  },
  (b) => {
    // Amusement arcade: cabinets with their screens.
    room(b, 'rgb(26,18,44)', '#5a2ab0', '#1a0c3a', 0.6, 0.25);
    [30, 84, 138, 222, 276].forEach((x, i) => {
      b.lit(x, 108, 44, 128, i % 2 ? '#1a1030' : '#3a1048', 0.25);
      b.lit(x + 4, 111, 36, 13, b.pick(['#ffd23a', '#ff4a8a', '#3affd8']), 1);
      b.lit(x + 5, 130, 34, 34, b.pick(['#2ad8ff', '#4aff6a', '#ff5ac8', '#ffb03a']), 0.9);
      for (let k = 0; k < 7; k++) b.lit(x + 8 + b.rng() * 26, 134 + b.rng() * 24, 5, 4, '#10081e', 0.2);
      b.lit(x + 2, 172, 40, 6, '#ff5a3a', 0.7);
    });
    guest(b, 106, 96, '#0e0a1a', 0.06);
    guest(b, 246, 90, '#0e0a1a', 0.06);
    frames(b, [188, 216], 'rgb(18,12,30)');
    board(b, 'АРКАДА', '#ff4ad0', 'rgb(16,8,28)');
  },
];

const lobbies: readonly Front[] = [
  (b) => {
    // Entrance: chandelier, desk, a door that turns.
    room(b, 'rgb(94,70,52)', '#ffe2a8', '#a8703c', 0.95, 0.4);
    for (const x of [40, 104, 236, 300]) b.lit(x, TOP, 13, FLOOR - TOP, '#c89a60', 0.45);
    for (const [y, r] of [[92, 30], [104, 20], [114, 9]] as const) for (let k = -r; k <= r; k += 6) oval(b, 175 + k, y, 3, 4, '#fffbe8', 1);
    b.lit(56, 188, 44, 50, '#5a3018', 0.3);
    b.lit(56, 186, 44, 3, '#ffd690', 0.9);
    guest(b, 78, 108, '#5a1420', 0.35, 230);
    guest(b, 270, 106, '#1c1c2c', 0.15);
    b.lit(140, 130, 70, 108, '#ffeec4', 0.75);
    for (const x of [138, 173, 208]) b.lit(x, 126, 4, 112, '#8a6434', 0.35);
    frames(b, [128, 220], 'rgb(120,86,48)');
    board(b, 'ОТЕЛЬ ПАРУС', '#ffd08a', 'rgb(58,20,26)');
  },
  (b) => {
    // Dinner by candle light.
    room(b, 'rgb(84,58,50)', '#ffcf8a', '#7a3420', 0.8, 0.28);
    for (const x of [58, 134, 216, 292]) {
      pendant(b, x, 92, 11, '#fff0c4');
      b.lit(x - 20, 196, 40, 4, '#fff6ea', 0.75);
      b.lit(x - 18, 200, 36, 26, '#f0e0d0', 0.35);
      guest(b, x - 25, 76, b.pick(['#2a1a24', '#1c2438', '#5a1c24']), 0.16);
      guest(b, x + 25, 78, b.pick(['#2a1a24', '#1c2438', '#6a4a2a']), 0.16);
      oval(b, x, 190, 2.4, 5, '#ffd25a', 1);
    }
    frames(b, [96, 175, 252], 'rgb(70,44,36)');
    awning(b, 'rgb(128,30,40)', 'rgb(128,30,40)');
    board(b, 'РЕСТОРАН', '#ffc070', 'rgb(40,18,18)');
  },
  (b) => {
    // Winter garden with armchairs.
    room(b, 'rgb(70,78,70)', '#fff0cc', '#8a8a58', 0.85, 0.35);
    for (const x of [44, 150, 306]) {
      for (let k = -4; k <= 4; k++) shape(b, k % 2 ? '#2f7a40' : '#1f5a34', 0.4, (ctx) => ctx.ellipse(x + k * 7, 150 + Math.abs(k) * 7, 4, 34, k * 0.22, 0, 7));
      b.lit(x - 11, 200, 22, 36, '#c8b8a0', 0.4);
    }
    for (const [x, colour] of [[88, '#b83a4a'], [214, '#2a6a8a'], [258, '#2a6a8a']] as const) shape(b, colour, 0.45, (ctx) => ctx.roundRect(x - 18, 184, 36, 48, 9));
    guest(b, 236, 104, '#2a2430', 0.18);
    spots(b, [96, 196, 262], '#fff0d0');
    frames(b, [118, 184, 280], 'rgb(214,204,188)');
    board(b, 'КОРАЛЛ', '#7af0ff', 'rgb(22,40,48)');
  },
  (b) => {
    // Piano bar in blue and gold.
    room(b, 'rgb(48,44,70)', '#ffc890', '#4a2a5a', 0.8, 0.3);
    for (let k = 0; k < 11; k++) b.lit(24 + k * 29, TOP + 2, 3, 40 + 22 * Math.sin(k * 1.9), '#ffe6b0', 0.8);
    shape(b, '#0c0a12', 0.05, (ctx) => {
      for (const [x, y] of [[196, 176], [300, 172], [312, 196], [300, 208], [196, 208]] as const) ctx.lineTo(x, y);
      ctx.rect(204, 206, 6, 32);
      ctx.rect(292, 206, 6, 32);
    });
    b.lit(196, 188, 40, 4, '#fff8ee', 0.8);
    guest(b, 182, 84, '#101020', 0.06);
    guest(b, 70, 104, '#7a1a3a', 0.25);
    guest(b, 100, 108, '#14141e', 0.1);
    frames(b, [130, 160], 'rgb(150,116,64)', [132, 30]);
    board(b, 'PIANO', '#ffb45a', 'rgb(18,18,40)');
  },
];

/** Painters of the four layers. */
export const SHOP_KINDS: readonly Painter[] = [four(boutiques), four(bars), four(corners), four(lobbies)];

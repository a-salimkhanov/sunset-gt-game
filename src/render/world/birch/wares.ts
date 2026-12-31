import type { Texture } from 'three';
import { makeRng } from '../../../core/math';
import { lettered, type Paint } from '../textures';

const FONT = '"Sofia Sans Extra Condensed Variable", "Arial Narrow", sans-serif';
const SIZE_W = 2048, SIZE_H = 1024;

/** Cells of the one picture for everything people have built here: x, y, width, height in pixels. */
const CELLS = {
  logs: [0, 0, 256, 256], planks: [256, 0, 256, 256], boards: [512, 0, 256, 256], tin: [768, 0, 256, 256],
  picket: [0, 256, 256, 128], shingle: [256, 256, 256, 256], stone: [512, 256, 128, 128], brick: [640, 256, 128, 128],
  windowA: [768, 256, 128, 160], windowB: [896, 256, 128, 160], bale: [0, 384, 192, 96], baleEnd: [192, 384, 64, 96],
  plain: [512, 384, 64, 64], bark: [576, 384, 64, 256], cut: [640, 384, 64, 64], door: [704, 384, 64, 128], tape: [0, 480, 256, 16], stripes: [704, 512, 64, 128],
  rick: [0, 512, 256, 256], stack: [256, 512, 256, 128], cloth: [512, 640, 128, 128], truck: [640, 640, 384, 192], flag: [512, 448, 64, 64],
  hollow: [1024, 0, 1024, 128], start: [1024, 128, 384, 128], finish: [1408, 128, 384, 128], service: [1024, 256, 640, 96], sawmill: [1664, 256, 384, 96], bakery: [1664, 352, 384, 96],
  hamlet: [1024, 352, 384, 96], arrowL: [1408, 352, 128, 96], arrowR: [1536, 352, 128, 96],
  adA: [1024, 448, 512, 128], adB: [1536, 448, 512, 128], adC: [1024, 576, 512, 128], adD: [1536, 576, 512, 128], adE: [1024, 704, 512, 128], adF: [1536, 704, 512, 128],
} as const;
export type Ware = keyof typeof CELLS;

/** Texture rectangle of a cell: u0, v0, u1, v1 with v up. */
export const wareUv = (w: Ware): [number, number, number, number] => {
  const [x, y, cw, ch] = CELLS[w], e = 1.5;
  return [(x + e) / SIZE_W, 1 - (y + ch - e) / SIZE_H, (x + cw - e) / SIZE_W, 1 - (y + e) / SIZE_H];
};

const g = (v: number, r = 1, b = 1): string => `rgb(${Math.min(255, v * r) | 0},${v | 0},${Math.min(255, v * b) | 0})`;

const grain = (c: CanvasRenderingContext2D, w: number, h: number, rng: () => number, n: number, along: 'x' | 'y', dark = 0.18): void => {
  for (let i = 0; i < n; i++) {
    c.fillStyle = rng() < 0.6 ? `rgba(40,28,20,${dark * rng()})` : `rgba(255,240,215,${dark * 0.8 * rng()})`;
    const l = 14 + rng() * 70, t = 1 + rng() * 1.6;
    if (along === 'x') c.fillRect(rng() * w - 20, rng() * h, l, t);
    else c.fillRect(rng() * w, rng() * h - 20, t, l);
  }
};

const sign = (back: string, ink: string, text: string, size: number, o: { slant?: boolean; space?: number; edge?: string } = {}): Paint => (c, w, h) => {
  c.fillStyle = back;
  c.fillRect(0, 0, w, h);
  if (o.edge) {
    c.strokeStyle = o.edge;
    c.lineWidth = 7;
    c.strokeRect(7, 7, w - 14, h - 14);
  }
  c.fillStyle = ink;
  c.font = `${o.slant ? 'italic ' : ''}800 ${size}px ${FONT}`;
  c.letterSpacing = `${o.space ?? 4}px`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, w / 2, h / 2 + size * 0.03, w - 34);
};

/** Firms that do not exist. */
const advert = (back: string, ink: string, second: string, name: string, line: string): Paint => (c, w, h) => {
  c.fillStyle = back;
  c.fillRect(0, 0, w, h);
  c.fillStyle = second;
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(70, 0);
  c.lineTo(30, h);
  c.lineTo(0, h);
  c.fill();
  c.fillStyle = ink;
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  c.font = `italic 800 92px ${FONT}`;
  c.fillText(name, 92, h * 0.5, w - (line ? 250 : 120));
  c.textAlign = 'right';
  c.font = `700 44px ${FONT}`;
  if (line) c.fillText(line, w - 20, h * 0.55, 140);
};

const windowOf = (frame: string, trim: string, warm: boolean): Paint => (c, w, h) => {
  c.fillStyle = frame;
  c.fillRect(0, 0, w, h);
  c.fillStyle = trim;
  // Carved head and shutters.
  c.beginPath();
  c.moveTo(4, 26);
  c.quadraticCurveTo(w / 2, -16, w - 4, 26);
  c.fill();
  for (const x of [6, w - 30]) c.fillRect(x, 32, 24, h - 44);
  c.fillStyle = frame;
  for (const x of [11, w - 25]) for (const y of [38, 38 + (h - 56) / 2]) c.fillRect(x, y, 14, (h - 70) / 2);
  const glass = c.createLinearGradient(0, 30, 0, h);
  glass.addColorStop(0, warm ? '#ffce7a' : '#8fa6c4');
  glass.addColorStop(1, warm ? '#c98436' : '#2b3442');
  c.fillStyle = glass;
  c.fillRect(38, 34, w - 76, h - 50);
  c.fillStyle = '#f2ece0';
  c.fillRect(w / 2 - 3, 34, 6, h - 50);
  c.fillRect(38, 34 + (h - 50) * 0.36, w - 76, 5);
  c.strokeStyle = '#f2ece0';
  c.lineWidth = 5;
  c.strokeRect(36, 32, w - 72, h - 46);
};

const PAINT: Record<Ware, Paint> = {
  logs: (c, w, h, rng) => {
    const n = 9;
    for (let i = 0; i < n; i++) {
      const y = (i * h) / n, l = h / n, k = 150 + rng() * 34, s = c.createLinearGradient(0, y, 0, y + l);
      s.addColorStop(0, g(k * 0.62, 1.16, 0.74));
      s.addColorStop(0.3, g(k * 1.08, 1.14, 0.76));
      s.addColorStop(0.75, g(k * 0.8, 1.16, 0.74));
      s.addColorStop(1, '#2b2018');
      c.fillStyle = s;
      c.fillRect(0, y, w, l);
    }
    grain(c, w, h, rng, 420, 'x', 0.3);
  },
  planks: (c, w, h, rng) => {
    for (let i = 0; i < 8; i++) {
      c.fillStyle = g(128 + rng() * 44, 1.08, 0.86);
      c.fillRect(0, (i * h) / 8, w, h / 8);
      c.fillStyle = 'rgba(26,20,18,0.85)';
      c.fillRect(0, (i * h) / 8, w, 2.5);
      for (const x of [10, w - 12]) c.fillRect(x, (i * h) / 8 + 14, 3, 3);
    }
    grain(c, w, h, rng, 700, 'x', 0.34);
  },
  boards: (c, w, h, rng) => {
    for (let i = 0; i < 12; i++) {
      c.fillStyle = g(196 + rng() * 34, 1.02, 0.95);
      c.fillRect((i * w) / 12, 0, w / 12, h);
      c.fillStyle = 'rgba(40,32,30,0.7)';
      c.fillRect((i * w) / 12, 0, 2.2, h);
    }
    grain(c, w, h, rng, 420, 'y', 0.2);
  },
  tin: (c, w, h, rng) => {
    c.fillStyle = '#c9c6c2';
    c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) {
      c.fillStyle = 'rgba(255,255,255,0.5)';
      c.fillRect(x, 0, 3, h);
      c.fillStyle = 'rgba(30,28,32,0.5)';
      c.fillRect(x + 3, 0, 3, h);
    }
    for (let i = 0; i < 260; i++) {
      c.fillStyle = `rgba(120,64,34,${0.22 * rng()})`;
      c.fillRect(rng() * w, rng() * h, 3 + rng() * 12, 10 + rng() * 50);
    }
  },
  picket: (c, w, h, rng) => {
    const n = 16, s = w / n;
    c.fillStyle = '#a89c8c';
    c.fillRect(0, h * 0.3, w, 9);
    c.fillRect(0, h * 0.74, w, 9);
    for (let i = 0; i < n; i++) {
      const x = i * s + 1.5, t = 4 + rng() * 5, k = 206 + rng() * 40;
      c.fillStyle = g(k, 1, 0.95);
      c.beginPath();
      c.moveTo(x, h);
      c.lineTo(x, t + 9);
      c.lineTo(x + (s - 4) / 2, t);
      c.lineTo(x + s - 4, t + 9);
      c.lineTo(x + s - 4, h);
      c.fill();
      c.fillStyle = 'rgba(50,40,36,0.35)';
      c.fillRect(x + s - 6, t + 9, 2, h);
    }
  },
  shingle: (c, w, h, rng) => {
    for (let r = 0; r < 12; r++)
      for (let i = -1; i < 14; i++) {
        const x = (i + (r % 2) * 0.5) * (w / 13), y = (r * h) / 12;
        c.fillStyle = g(108 + rng() * 54, 1.05, 0.9);
        c.fillRect(x, y, w / 13 - 1.5, h / 12 - 2);
        c.fillStyle = 'rgba(16,14,16,0.55)';
        c.fillRect(x, y + h / 12 - 5, w / 13, 5);
      }
    // Moss.
    for (let i = 0; i < 60; i++) {
      c.fillStyle = `rgba(84,104,44,${0.4 * rng()})`;
      c.fillRect(rng() * w, rng() * h, 6 + rng() * 26, 3 + rng() * 8);
    }
  },
  stone: (c, w, h, rng) => {
    c.fillStyle = '#6d675f';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 60; i++) {
      c.fillStyle = g(120 + rng() * 80, 1.02, 0.94);
      c.beginPath();
      c.ellipse(rng() * w, rng() * h, 8 + rng() * 9, 6 + rng() * 5, rng(), 0, 7);
      c.fill();
    }
  },
  brick: (c, w, h, rng) => {
    c.fillStyle = '#b8ab9a';
    c.fillRect(0, 0, w, h);
    for (let r = 0; r < 12; r++)
      for (let i = -1; i < 6; i++) {
        c.fillStyle = g(74 + rng() * 32, 2, 0.8);
        c.fillRect((i + (r % 2) * 0.5) * 22 + 1, (r * h) / 12 + 1, 20, h / 12 - 2);
      }
  },
  windowA: windowOf('#e9eef2', '#4f86b8', false),
  windowB: windowOf('#f4eee0', '#4d8a62', true),
  bale: (c, w, h, rng) => {
    c.fillStyle = '#c9a354';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const k = 0.62 + 0.5 * rng();
      c.strokeStyle = `rgba(${246 * k},${206 * k},${120 * k},0.85)`;
      const x = rng() * w, y = rng() * h, a = (rng() - 0.5) * 1.1, l = 5 + rng() * 16;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      c.stroke();
    }
    // Rounded edges in the shade of the next bale.
    for (const [x, y, u, v, k] of [[0, h - 9, w, 9, 0.5], [0, 0, w, 3, 0.35], [0, 0, 6, h, 0.45], [w - 6, 0, 6, h, 0.45]] as const) {
      c.fillStyle = `rgba(64,42,16,${k})`;
      c.fillRect(x, y, u, v);
    }
    // Two strings cut into the straw.
    for (const x of [w * 0.28, w * 0.72]) {
      c.fillStyle = 'rgba(80,54,22,0.5)';
      c.fillRect(x - 2, 0, 6, h);
      c.fillStyle = '#5f6f8c';
      c.fillRect(x, 0, 1.6, h);
    }
  },
  baleEnd: (c, w, h, rng) => {
    c.fillStyle = '#b08a42';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const k = 130 + rng() * 120;
      c.fillStyle = `rgb(${k * 1.08},${k * 0.88},${k * 0.48})`;
      c.fillRect(rng() * w, rng() * h, 2.4, 2.4);
    }
  },
  plain: (c, w, h, rng) => {
    c.fillStyle = '#e8e6e2';
    c.fillRect(0, 0, w, h);
    grain(c, w, h, rng, 40, 'x', 0.08);
  },
  bark: (c, w, h, rng) => {
    c.fillStyle = '#7d6248';
    c.fillRect(0, 0, w, h);
    grain(c, w, h, rng, 500, 'y', 0.6);
  },
  cut: (c, w, h) => {
    c.fillStyle = '#5d452e';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) {
      c.fillStyle = i % 2 ? '#e0b87a' : '#cfa262';
      c.beginPath();
      c.arc(w / 2, h / 2, (w / 2 - 3) * (1 - i / 9), 0, 7);
      c.fill();
    }
  },
  door: (c, w, h, rng) => {
    c.fillStyle = '#7c4a2c';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#efe6d6';
    c.lineWidth = 7;
    c.strokeRect(2, 2, w - 4, h);
    c.fillStyle = 'rgba(30,16,10,0.6)';
    for (let i = 1; i < 5; i++) c.fillRect((i * w) / 5, 6, 2, h);
    grain(c, w, h, rng, 60, 'y');
    c.fillStyle = '#d8c070';
    c.fillRect(w - 16, h * 0.52, 5, 8);
  },
  tape: (c, w, h) => {
    for (let i = 0; i < 16; i++) {
      c.fillStyle = i % 2 ? '#f4efe6' : '#d8291c';
      c.fillRect((i * w) / 16, 0, w / 16, h);
    }
  },
  stripes: (c, w, h) => {
    for (let i = 0; i < 6; i++) {
      c.fillStyle = i % 2 ? '#f2ece0' : '#cfcac0';
      c.fillRect((i * w) / 6, 0, w / 6, h);
    }
  },
  rick: (c, w, h, rng) => {
    c.fillStyle = '#8f7434';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i++) {
      const k = 0.5 + 0.6 * rng(), x = rng() * w, y = rng() * h, l = 10 + rng() * 26;
      c.strokeStyle = `rgba(${230 * k},${184 * k},${96 * k},0.75)`;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + (rng() - 0.5) * 14, y + l);
      c.stroke();
    }
  },
  stack: (c, w, h, rng) => {
    // Ends of sawn boards, laid with air between them.
    c.fillStyle = '#3a2a1c';
    c.fillRect(0, 0, w, h);
    for (let r = 0; r < 9; r++) for (let i = 0; i < 9; i++) {
      c.fillStyle = g(168 + rng() * 60, 1.16, 0.66);
      c.fillRect(i * (w / 9) + 1 + rng() * 2, r * (h / 9) + 1, w / 9 - 3, h / 9 - 4);
    }
  },
  cloth: (c, w, h, rng) => {
    c.fillStyle = '#efece6';
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 9; i++) {
      const x = rng() * w, s = c.createLinearGradient(x - 12, 0, x + 12, 0);
      s.addColorStop(0, 'rgba(90,90,110,0)');
      s.addColorStop(0.5, 'rgba(90,90,110,0.28)');
      s.addColorStop(1, 'rgba(90,90,110,0)');
      c.fillStyle = s;
      c.fillRect(x - 12, 0, 24, h);
    }
  },
  truck: (c, w, h) => {
    c.fillStyle = '#f0ede6';
    c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(60,60,70,0.5)';
    for (let x = 0; x <= w; x += 48) c.fillRect(x, 0, 2, h);
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.moveTo(0, h * 0.86);
    c.lineTo(w, h * 0.5);
    c.lineTo(w, h * 0.7);
    c.lineTo(0, h);
    c.fill();
    c.fillStyle = '#26242c';
    c.font = `italic 800 84px ${FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('RALLY SERVICE', w / 2, h * 0.36, w - 60);
  },
  flag: (c, w, h) => {
    c.fillStyle = '#ffffff';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#d6d2ca';
    c.fillRect(0, h * 0.35, w, h * 0.3);
  },
  hollow: (c, w, h, rng) => {
    c.fillStyle = '#f3ead6';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#c8371e';
    c.fillRect(0, 0, w, 11);
    c.fillRect(0, h - 11, w, 11);
    c.fillStyle = '#23331f';
    c.font = `800 104px ${FONT}`;
    c.letterSpacing = '20px';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('BIRCH HOLLOW', w / 2 + 10, h / 2 + 2, w - 260);
    // A birch leaf on both sides.
    for (const x of [64, w - 64]) {
      c.fillStyle = '#e39a1c';
      c.beginPath();
      c.moveTo(x, 22);
      c.quadraticCurveTo(x + 44, h * 0.55, x, h - 34);
      c.quadraticCurveTo(x - 44, h * 0.55, x, 22);
      c.fill();
      c.fillStyle = '#8a5a12';
      c.fillRect(x - 1.5, 34, 3, h - 58);
    }
    grain(c, w, h, rng, 60, 'x', 0.1);
  },
  start: sign('#2c6b3f', '#fff6e2', 'START', 108, { space: 12 }),
  finish: sign('#c8371e', '#fff6e2', 'FINISH', 108, { space: 12 }),
  service: sign('#1d4f86', '#fff6e2', 'SERVICE PARK', 84, { space: 8, edge: '#fff6e2' }),
  sawmill: sign('#6b4a2a', '#ffe9bd', 'SAWMILL', 84, { space: 8, edge: '#ffe9bd' }),
  bakery: sign('#8e2f2a', '#ffeccb', 'BAKERY', 84, { space: 8, edge: '#ffeccb' }),
  hamlet: sign('#f2efe8', '#1b1a1e', 'ALDER END', 78, { space: 5, edge: '#1b1a1e' }),
  arrowL: sign('#c8371e', '#fff6e2', '«', 120), arrowR: sign('#c8371e', '#fff6e2', '»', 120),
  adA: advert('#f2c230', '#1b1a1e', '#1b1a1e', 'DORVANE', 'TYRES'), adB: advert('#17305e', '#f5d25a', '#e8562a', 'ZUNDAR', 'PLUGS'), adC: advert('#d9dde2', '#1d3a6e', '#c8371e', 'ISVALD', ''),
  adD: advert('#1f5a3c', '#ffe9b0', '#f2c230', 'VIRREL', 'OIL'), adE: advert('#d8342a', '#fff5e2', '#fff5e2', 'BRINKA', 'COLA'), adF: advert('#241a30', '#ffb03a', '#ff7a45', 'NORDLUME', 'LAMPS'),
};

/** Logs, planks, roofs, windows, straw, cloth and lettering in one picture. */
export const waresTexture = (): Texture =>
  lettered(SIZE_W, SIZE_H, 81, (c) => {
    c.clearRect(0, 0, SIZE_W, SIZE_H);
    (Object.keys(CELLS) as Ware[]).forEach((name, i) => {
      const [x, y, w, h] = CELLS[name];
      c.save();
      c.beginPath();
      c.rect(x, y, w, h);
      c.clip();
      c.translate(x, y);
      PAINT[name](c, w, h, makeRng(500 + i));
      c.restore();
    });
  }, 4);

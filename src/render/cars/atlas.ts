import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, type Texture } from 'three';
import { makeRng } from '../../core/math';
import type { Cell } from './parts';

/** Words on the tail and number plates. Invented, like the cars. */
const LABELS: Record<string, [badge: string, plate: string]> = {
  nori: ['Nori 660', 'SG 06 660'],
  piko: ['Piko 16V', 'SG 97 116'],
  tarn: ['Tarn', 'SG 96 135'],
  vela: ['Vela R25', 'SG 99 025'],
  fjell: ['Fjell 28Q', 'SG 98 280'],
  corvo: ['Corvo V6', 'SG 98 606'],
  ostra: ['Ostra V8', 'SG 97 808'],
  rook: ['Rook Corsa', 'SG 99 480'],
};
const ORDER = Object.keys(LABELS);

const W = 1024, H = 512;
type Rect = [x: number, y: number, w: number, h: number];

const FIXED: Record<Exclude<Cell, 'badge' | 'plate'>, Rect> = {
  plain: [0, 0, 128, 128],
  lamp: [128, 0, 256, 128],
  lamp_round: [384, 0, 128, 128],
  lens: [512, 0, 128, 128],
  tail_round: [640, 0, 128, 128],
  grille: [768, 0, 128, 128],
  flap: [896, 0, 128, 128],
  mesh: [0, 128, 256, 128],
  disc: [256, 128, 128, 128],
  blur: [384, 128, 128, 128],
  number: [512, 128, 128, 128],
};

function rectOf(cell: Cell, car: string): Rect {
  if (cell !== 'badge' && cell !== 'plate') return FIXED[cell];
  const i = Math.max(0, ORDER.indexOf(car));
  return [(i % 4) * 256, (cell === 'badge' ? 256 : 384) + (i >> 2) * 64, 256, 64];
}

/** Maps a picture coordinate of a part (0..1, v down) into the atlas. The margin keeps neighbours out of the mipmaps. */
export function toAtlas(cell: Cell, car: string, u: number, v: number, out: [number, number]): void {
  const [x, y, w, h] = rectOf(cell, car);
  const m = 3;
  if (cell === 'plain') u = v = 0.5;
  out[0] = (x + m + Math.min(1, Math.max(0, u)) * (w - 2 * m)) / W;
  out[1] = (y + m + Math.min(1, Math.max(0, v)) * (h - 2 * m)) / H;
}

let atlas: Texture | null = null;

/** All small pictures on the cars, painted once. Greys are multiplied by the colour of the part. */
export function carAtlas(): Texture {
  if (atlas) return atlas;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  const rng = makeRng(77);
  c.fillStyle = '#fff';
  c.fillRect(0, 0, W, H);
  const cell = (name: Cell, car: string, paint: (w: number, h: number) => void): void => {
    const [x, y, w, h] = rectOf(name, car);
    c.save();
    c.beginPath();
    c.rect(x, y, w, h);
    c.clip();
    c.translate(x, y);
    paint(w, h);
    c.restore();
  };
  const bowl = (x: number, y: number, r: number, bulb = true): void => {
    const g = c.createRadialGradient(x, y - r * 0.12, r * 0.08, x, y, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.3, '#d6dade');
    g.addColorStop(0.62, '#8d949c');
    g.addColorStop(0.86, '#e8ebee');
    g.addColorStop(1, '#3a3d42');
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
    if (!bulb) return;
    c.fillStyle = '#5b6068';
    c.beginPath();
    c.arc(x, y, r * 0.2, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffffff';
    c.beginPath();
    c.arc(x, y - r * 0.02, r * 0.12, 0, Math.PI * 2);
    c.fill();
  };
  cell('lamp', '', (w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#565b62');
    g.addColorStop(0.5, '#a5abb2');
    g.addColorStop(1, '#4a4e55');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    // Moulded steps between two reflectors.
    for (let x = 0; x < w; x += 9) {
      c.fillStyle = x % 18 ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.2)';
      c.fillRect(x, 0, 3, h);
    }
    bowl(w * 0.3, h * 0.5, h * 0.44);
    bowl(w * 0.72, h * 0.5, h * 0.4);
  });
  cell('lamp_round', '', (w, h) => {
    c.fillStyle = '#4a4e55';
    c.fillRect(0, 0, w, h);
    bowl(w / 2, h / 2, w * 0.5);
    c.strokeStyle = 'rgba(40,44,50,0.45)';
    c.lineWidth = 2;
    for (let x = w * 0.14; x < w; x += w * 0.09) {
      c.beginPath();
      c.moveTo(x, 0);
      c.lineTo(x, h);
      c.stroke();
    }
  });
  cell('lens', '', (w, h) => {
    const g = c.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w * 0.7);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(1, '#8a8a8a');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < h; y += 16) c.fillRect(0, y, w, 4);
    for (let x = 0; x < w; x += 16) c.fillRect(x, 0, 2, h);
    c.strokeStyle = '#2a2a2a';
    c.lineWidth = 7;
    c.strokeRect(0, 0, w, h);
  });
  cell('tail_round', '', (w, h) => {
    c.fillStyle = '#555';
    c.fillRect(0, 0, w, h);
    for (const [r, tone] of [[0.5, '#3c3c3c'], [0.46, '#ffffff'], [0.3, '#8d8d8d'], [0.26, '#dcdcdc'], [0.1, '#ffffff']] as const) {
      c.fillStyle = tone;
      c.beginPath();
      c.arc(w / 2, h / 2, w * r, 0, Math.PI * 2);
      c.fill();
    }
  });
  cell('grille', '', (w, h) => {
    c.fillStyle = '#050506';
    c.fillRect(0, 0, w, h);
    for (let y = 4; y < h; y += 21) {
      const g = c.createLinearGradient(0, y, 0, y + 12);
      g.addColorStop(0, '#4c4d53');
      g.addColorStop(1, '#141417');
      c.fillStyle = g;
      c.fillRect(0, y, w, 12);
    }
  });
  cell('mesh', '', (w, h) => {
    c.fillStyle = '#040405';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#3d3e44';
    c.lineWidth = 3;
    for (let i = -h; i < w + h; i += 16) {
      c.beginPath();
      c.moveTo(i, 0);
      c.lineTo(i + h, h);
      c.moveTo(i + h, 0);
      c.lineTo(i, h);
      c.stroke();
    }
  });
  cell('flap', '', (w, h) => {
    c.strokeStyle = '#2a2a2c';
    c.lineWidth = 7;
    c.beginPath();
    c.roundRect(8, 8, w - 16, h - 16, 18);
    c.stroke();
  });
  cell('disc', '', (w, h) => {
    c.fillStyle = '#c8c8c8';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#5c5c60';
    c.beginPath();
    c.arc(w / 2, h / 2, w * 0.22, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = 'rgba(60,60,64,0.8)';
    c.lineWidth = 4;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      c.beginPath();
      c.moveTo(w / 2 + Math.cos(a) * w * 0.28, h / 2 + Math.sin(a) * h * 0.28);
      c.lineTo(w / 2 + Math.cos(a + 0.35) * w * 0.47, h / 2 + Math.sin(a + 0.35) * h * 0.47);
      c.stroke();
    }
  });
  cell('blur', '', (w, h) => {
    // Spokes smeared into rings: bright at the rim and the hub, dark where the gaps win.
    for (let r = w * 0.52; r > 0; r -= 1) {
      const t = r / (w * 0.5);
      const v = t > 0.9 ? 200 : t < 0.24 ? 215 : 74 + 34 * Math.cos(t * 9) + (rng() - 0.5) * 26;
      c.fillStyle = `rgb(${v},${v},${v + 3})`;
      c.beginPath();
      c.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      c.fill();
    }
  });
  cell('number', '', (w, h) => {
    c.fillStyle = '#f3f1ea';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = '#17181c';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(w / 2, h / 2, w * 0.43, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = '#17181c';
    c.font = 'italic 900 78px "Arial Narrow", Arial, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('19', w / 2 - 3, h / 2 + 5);
  });
  for (const car of ORDER) {
    const [badge, plate] = LABELS[car];
    cell('badge', car, (w, h) => {
      c.fillStyle = '#26262a';
      c.font = 'italic 700 46px "Arial Narrow", Arial, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(badge, w / 2, h / 2 + 2, w - 16);
    });
    cell('plate', car, (w, h) => {
      c.fillStyle = '#ece8d9';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#c9552b';
      c.fillRect(0, 0, 20, h);
      c.strokeStyle = '#25262b';
      c.lineWidth = 6;
      c.strokeRect(2, 2, w - 4, h - 4);
      c.fillStyle = '#1c1d22';
      c.font = '700 44px "Arial Narrow", Arial, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(plate, w / 2 + 8, h / 2 + 3, w - 44);
    });
  }
  atlas = new CanvasTexture(canvas);
  atlas.flipY = false;
  atlas.colorSpace = SRGBColorSpace;
  atlas.magFilter = LinearFilter;
  atlas.minFilter = LinearMipmapLinearFilter;
  atlas.anisotropy = 4;
  return atlas;
}

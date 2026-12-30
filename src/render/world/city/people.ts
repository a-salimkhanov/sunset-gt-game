import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, type Texture } from 'three';
import { makeRng } from '../../../core/math';

/** Figures side by side: enough that a street full of people has no two alike next to each other. */
export const STROLLERS = 40;

const W = 64, H = 128;
const COATS = ['#a82a26', '#d9a02e', '#2f5688', '#d8cdb8', '#2f6a48', '#c25524', '#54407e', '#23222c', '#8c8a90', '#7d2a44', '#1f7f88', '#30364c', '#d87a98', '#6a4a34', '#e8e4dc', '#4a7ac0'];
const FACES = ['#e5b48f', '#c98d66', '#8d5b3f', '#f0c7a3', '#6a4230'];
const HAIR = ['#33241d', '#1c1718', '#8a5a30', '#c9a35c', '#a8a4a2', '#7a2c1c'];
const TROUSERS = ['#23283c', '#2c2826', '#3a4a6a', '#5a5248', '#1c1c22', '#7a6a54'];
const BRIGHT = ['#d8243a', '#f0c030', '#38b8d8', '#f2efe6', '#e86ab0', '#5ac878'];

enum Kind { Coat, Long, Dress, Suit, Jacket, Hood, Shirt, Child }
const ORDER = [Kind.Coat, Kind.Dress, Kind.Jacket, Kind.Suit, Kind.Hood, Kind.Long, Kind.Shirt, Kind.Child, Kind.Jacket, Kind.Dress];

type Point = readonly [number, number];

/**
 * People of the city out for the evening: coats, dresses, hoods, children with balloons, a few
 * umbrellas that nobody has closed yet. Same layout as `peopleTexture`: standing in the upper
 * row, cheering in the lower one.
 */
export function strollers(): Texture {
  const el = document.createElement('canvas');
  el.width = W * STROLLERS;
  el.height = H * 2;
  const c = el.getContext('2d')!, rng = makeRng(1204), pick = <T>(a: readonly T[]): T => a[Math.floor(rng() * a.length)];
  const limb = (colour: string, w: number, pts: readonly Point[]): void => {
    c.strokeStyle = colour;
    c.lineWidth = w;
    c.lineCap = c.lineJoin = 'round';
    c.beginPath();
    for (const [x, y] of pts) c.lineTo(x, y);
    c.stroke();
  };
  const shape = (colour: string, pts: readonly Point[]): void => {
    c.fillStyle = colour;
    c.beginPath();
    for (const [x, y] of pts) c.lineTo(x, y);
    c.fill();
  };
  const blob = (colour: string, x: number, y: number, rx: number, ry = rx, from = 0, to = 7): void => {
    c.fillStyle = colour;
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0, from, to);
    c.fill();
  };
  for (let i = 0; i < STROLLERS; i++) {
    const kind = ORDER[i % ORDER.length], child = kind === Kind.Child, woman = kind === Kind.Dress || (kind !== Kind.Suit && rng() < 0.45);
    // Colours go round, so that no coat is worn by half the street.
    const coat = kind === Kind.Suit ? pick(['#23242e', '#3a3f52', '#5a5048']) : COATS[(i * 7 + 3) % COATS.length], second = pick(BRIGHT), face = pick(FACES), hair = pick(HAIR), legs = kind === Kind.Suit ? coat : pick(TROUSERS);
    const tall = child ? 68 + rng() * 14 : (woman ? 99 : 106) + rng() * 13, wide = (child ? 0.68 : woman ? 0.84 : 0.98) + rng() * 0.22;
    const brolly = !child && i % 6 === 1 ? pick(BRIGHT) : null, balloon = child && rng() < 0.7, hat = rng() < 0.22 ? pick(COATS) : null, phone = !brolly && !child && i % 7 === 3, pack = kind === Kind.Hood || (kind === Kind.Jacket && rng() < 0.4);
    const pose = Math.floor(rng() * 4), stride = 3 + rng() * 5, lean = (rng() - 0.5) * 5, tail = woman ? Math.floor(rng() * 3) : 3, beard = !woman && !child && rng() < 0.35;
    for (const cheer of [0, 1]) {
      const x = i * W + W / 2, foot = cheer * H + H - 1, y = foot - tall * (brolly || balloon ? 0.92 : 1), body = foot - y;
      const neck = y + (child ? 19 : 21), hip = neck + (body - (neck - y)) * 0.42, w = 11.5 * wide, hx = x + lean * 0.5;
      const bare = kind === Kind.Dress ? face : legs;
      if (pack) {
        c.fillStyle = second;
        c.beginPath();
        c.roundRect(x - w - 5, neck + 4, 13, 26, 4);
        c.fill();
      }
      // Legs, one a little in front of the other.
      limb(bare, kind === Kind.Dress ? 4.5 : 6.6, [[x - 4 * wide, hip], [x - stride, foot - 3]]);
      limb(bare, kind === Kind.Dress ? 4.5 : 6.6, [[x + 4 * wide, hip], [x + stride + lean * 0.4, foot - 3]]);
      limb('#16141a', 4, [[x - stride - 1, foot - 2], [x - stride - 4, foot - 2]]);
      limb('#16141a', 4, [[x + stride + 1, foot - 2], [x + stride + 4, foot - 2]]);
      // Hair that falls behind the shoulders.
      if (tail === 0) blob(hair, hx, y + 15, 8.6, 14);
      else if (tail === 1) limb(hair, 5, [[hx - 6, y + 8], [hx - 10, y + 16], [hx - 9, y + 28]]);
      const sleeve = kind === Kind.Dress && i % 3 ? face : coat, arm = (side: 1 | -1, pts: readonly Point[]): Point => {
        const all: Point[] = [[x + side * (w - 1.5), neck + 6], ...pts.map(([px, py]): Point => [x + side * px, neck + py])], hand = all[all.length - 1];
        limb(sleeve, child ? 4.6 : 5.6, all);
        blob(face, hand[0], hand[1], 3);
        return hand;
      };
      // Down, in the pockets, on the hip or folded; up in the air when the cars come by.
      const L = child ? 0.72 : 1, down: readonly Point[] = [[(w + 2.5), 20 * L], [w + 0.5, 36 * L]];
      const REST: readonly (readonly Point[])[] = [down, [[w + 4, 18 * L], [w - 2, 30 * L]], [[w + 7, 17 * L], [w - 1, 25 * L]], [[w + 2, 17 * L], [-1, 19 * L]]];
      const UP: readonly (readonly Point[])[] = [[[w + 7, -6 * L], [w + 3, -24 * L]], [[w + 8, 4 * L], [w + 9, -14 * L]], [[w + 3, -8 * L], [w - 4, -26 * L]], down];
      const front: (() => void)[] = [];
      for (const side of [-1, 1] as const) {
        const held = side === 1 && (brolly || balloon || phone);
        const way = held ? (phone && !cheer ? [[w + 5, 17], [w - 3, 8]] as const : phone ? [[w + 4, 2], [w - 4, -13]] as const : balloon ? [[w + 5, 8], [w + 5, -5]] as const : [[w + 3, 16], [w - 3, 7]] as const) : (cheer ? UP : REST)[(pose + (side === 1 ? (i >> 1) % 2 : 0)) % 4];
        const draw = (): void => {
          const hand = arm(side, way);
          if (side === 1 && phone) shape('#dff2ff', [[hand[0] - 3.5, hand[1] - 9], [hand[0] + 2, hand[1] - 9], [hand[0] + 2, hand[1]], [hand[0] - 3.5, hand[1]]]);
        };
        // An arm across the chest is in front of the coat, all others behind it.
        if (held || (!cheer && way === REST[3])) front.push(draw);
        else draw();
      }
      // What they wear, with a shade on the side away from the shops.
      const hem = kind === Kind.Long ? hip + (foot - hip) * 0.55 : kind === Kind.Dress ? hip + (foot - hip) * (i % 4 ? 0.36 : 0.62) : kind === Kind.Coat ? hip + (foot - hip) * 0.26 : hip + 4;
      const flare = kind === Kind.Dress ? 7 : kind === Kind.Long ? 3 : 0, waist = woman ? w - 3.5 : w - 1.5;
      const torso = (from: number, to: number): Point[] => {
        const edge: Point[] = [[4.5, neck - 1], [w, neck + 4], [w, neck + 14], [waist, (neck + hip) / 2 + 3], [w - 1, hip], [w - 1 + flare, hem]];
        return [...edge.map(([ex, ey]): Point => [x + ex * to, ey]), ...edge.reverse().map(([ex, ey]): Point => [x + ex * from, ey])];
      };
      shape(coat, torso(-1, 1));
      if (kind === Kind.Suit) {
        shape('#efeae2', [[x - 4, neck], [x + 4, neck], [x, neck + 19]]);
        limb(second, 2.4, [[x, neck + 2], [x, neck + 15]]);
      } else if (kind === Kind.Jacket || kind === Kind.Hood) {
        limb('rgba(0,0,0,0.4)', 1.4, [[x, neck + 2], [x, hem]]);
        if (kind === Kind.Jacket && i % 3 === 0) c.fillStyle = second, c.fillRect(x - w, neck + 15, 2 * w, 6);
      } else if (kind === Kind.Coat || kind === Kind.Long) {
        limb('rgba(0,0,0,0.3)', 1.2, [[x + 1, neck + 3], [x + 1, hem]]);
        c.fillStyle = second;
        c.fillRect(x - 6.5, neck - 3, 13, 5);
        if (i % 2) c.fillRect(x - 5.5, neck, 4.5, 17);
        else limb('rgba(0,0,0,0.45)', 2.4, [[x - waist, (neck + hip) / 2 + 4], [x + waist, (neck + hip) / 2 + 4]]);
      } else if (kind === Kind.Dress) limb('rgba(255,240,220,0.6)', 2, [[x - waist, (neck + hip) / 2 + 3], [x + waist, (neck + hip) / 2 + 3]]);
      shape('rgba(0,0,10,0.26)', torso(0.3, 1));
      if (pack) limb(second, 2.6, [[x - w + 3, neck + 3], [x - w + 5, neck + 20]]);
      if (woman && i % 3 === 0 && !pack) {
        limb('#2a1a16', 1.4, [[x + 4, neck + 2], [x - w - 1, hip - 6]]);
        shape(second, [[x - w - 6, hip - 7], [x - w + 5, hip - 7], [x - w + 6, hip + 4], [x - w - 7, hip + 4]]);
      }
      for (const draw of front) draw();
      // Head.
      const r = child ? 6.4 : 6.2;
      limb(face, 5, [[hx, neck - 5], [x, neck]]);
      blob(face, hx, y + 10, r, 8);
      if (beard) blob(hair, hx, y + 13, r - 0.4, 5.4, 0, Math.PI);
      if (kind === Kind.Hood) {
        c.lineWidth = 4;
        c.strokeStyle = coat;
        c.beginPath();
        c.ellipse(hx, y + 10, 7.4, 9.2, 0, Math.PI * 0.8, Math.PI * 2.2);
        c.stroke();
        blob(coat, hx, y + 5.5, 8, 6, Math.PI, 0);
      } else {
        blob(hat ?? hair, hx, y + 7, 7, 6.8, Math.PI, 0);
        if (hat) c.fillRect(hx - 8.4 + (i % 3), y + 5.6, i % 2 ? 17 : 13, 2.4);
        else if (tail === 2) blob(hair, hx + 1, y + 0.5, 4);
        else if (tail === 0) c.fillRect(hx - 7, y + 6, 2.6, 14), c.fillRect(hx + 4.4, y + 6, 2.6, 14);
      }
      if (brolly) {
        limb('#1a1a20', 1.6, [[x + w - 3, neck + 8], [x + 4, y - 7]]);
        const top = y - 1;
        c.fillStyle = brolly;
        c.beginPath();
        c.ellipse(x + 2, top, 28, 12 + cheer * 1.5, 0, Math.PI, 0);
        for (let k = 0; k < 4; k++) c.quadraticCurveTo(x + 2 + 28 - 7 - k * 14, top - 5, x + 2 + 28 - (k + 1) * 14, top);
        c.fill();
        c.fillStyle = 'rgba(0,0,0,0.18)';
        c.beginPath();
        c.moveTo(x + 4, y - 13);
        c.quadraticCurveTo(x + 26, y - 11, x + 30, top);
        c.quadraticCurveTo(x + 20, y - 5, x + 12, y - 2);
        c.fill();
      }
      if (balloon) {
        limb('rgba(235,235,240,0.9)', 1.3, [[x + w + 5, neck - 5], [x + w + 2, y - 14]]);
        blob(second, x + w + 2, y - 24, 9.5, 11);
        blob('rgba(255,255,255,0.6)', x + w - 1, y - 28, 2.4, 3.4);
      }
    }
  }
  const t = new CanvasTexture(el);
  t.colorSpace = SRGBColorSpace;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 2;
  t.userData.retroTexels = W * STROLLERS / 2;
  return t;
}

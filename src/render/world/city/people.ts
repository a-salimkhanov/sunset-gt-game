import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace, type Texture } from 'three';
import { makeRng } from '../../../core/math';
import { PEOPLE } from '../textures';

const W = 64, H = 128;
const COATS = ['#a82a26', '#d9a02e', '#2f5688', '#d8cdb8', '#2f6a48', '#c25524', '#54407e', '#23222c', '#8c8a90', '#7d2a44', '#1f6f78', '#30364c'];
const FACES = ['#e5b48f', '#c98d66', '#8d5b3f', '#f0c7a3'];
const BROLLIES = ['#d8243a', '#f0c030', '#38b8d8', '#f2efe6'];

/**
 * People of the city out for the evening: coats, scarves, a few umbrellas that nobody has closed
 * yet. Same layout as `peopleTexture`: arms down in the upper row, cheering in the lower one.
 */
export function strollers(): Texture {
  const el = document.createElement('canvas');
  el.width = W * PEOPLE;
  el.height = H * 2;
  const c = el.getContext('2d')!, rng = makeRng(1204), pick = <T>(a: readonly T[]): T => a[Math.floor(rng() * a.length)];
  const limb = (colour: string, w: number, pts: readonly (readonly [number, number])[]): void => {
    c.strokeStyle = colour;
    c.lineWidth = w;
    c.lineCap = c.lineJoin = 'round';
    c.beginPath();
    for (const [x, y] of pts) c.lineTo(x, y);
    c.stroke();
  };
  for (let i = 0; i < PEOPLE; i++) {
    const coat = pick(COATS), face = pick(FACES), legs = pick(['#23283c', '#2c2826', '#3a4258']), hair = pick(['#33241d', '#1c1718', '#8a5a30', '#c9a35c']), scarf = pick(COATS);
    const tall = 104 + rng() * 14, brolly = i % 4 === 1 ? pick(BROLLIES) : null, long = rng() < 0.45, hat = rng() < 0.3 ? pick(COATS) : null, wide = 0.9 + rng() * 0.25;
    for (const cheer of [0, 1]) {
      const x = i * W + W / 2, foot = cheer * H + H - 1, y = foot - tall * (brolly ? 0.9 : 1);
      const hip = y + 58, neck = y + 21;
      limb(legs, 7, [[x - 5, hip], [x - 6, foot - 3]]);
      limb(legs, 7, [[x + 5, hip], [x + 6, foot - 3]]);
      // Arms behind the coat.
      if (cheer && !brolly) {
        limb(coat, 6, [[x - 10 * wide, neck + 7], [x - 18, neck - 6], [x - 15, neck - 22]]);
        limb(coat, 6, [[x + 10 * wide, neck + 7], [x + 18, neck - 5], [x + 17, neck - 21]]);
        for (const [ax, ay] of [[-15, -25], [17, -24]]) {
          c.fillStyle = face;
          c.beginPath();
          c.arc(x + ax, neck + ay, 3.4, 0, 7);
          c.fill();
        }
      } else {
        limb(coat, 6, [[x - 10 * wide, neck + 8], [x - 14, neck + 25], [x - 12, neck + 38]]);
        if (brolly) limb(coat, 6, [[x + 10 * wide, neck + 8], [x + 13, neck + 20], [x + 7, neck + 10]]);
        else limb(coat, 6, [[x + 10 * wide, neck + 8], [x + 14, neck + 25], [x + 12, neck + 38]]);
      }
      c.fillStyle = coat;
      c.beginPath();
      c.moveTo(x - 6, neck);
      c.quadraticCurveTo(x - 14 * wide, neck + 3, x - 12 * wide, neck + 18);
      c.lineTo(x - (long ? 13 : 10.5), hip + (long ? 20 : 4));
      c.lineTo(x + (long ? 13 : 10.5), hip + (long ? 20 : 4));
      c.lineTo(x + 12 * wide, neck + 18);
      c.quadraticCurveTo(x + 14 * wide, neck + 3, x + 6, neck);
      c.fill();
      // Shade on one side, buttons, scarf.
      c.fillStyle = 'rgba(0,0,0,0.24)';
      c.fillRect(x + 3, neck + 4, 9 * wide, 34);
      c.fillStyle = scarf;
      c.fillRect(x - 6.5, neck - 3, 13, 5);
      if (long) c.fillRect(x - 5, neck, 4.5, 17);
      c.fillStyle = face;
      c.beginPath();
      c.ellipse(x, y + 10, 6.4, 8.2, 0, 0, 7);
      c.fill();
      c.fillStyle = hat ?? hair;
      c.beginPath();
      c.ellipse(x, y + 6.5, 7.2, 6.6, 0, Math.PI, 0);
      c.fill();
      if (hat) c.fillRect(x - 8.5, y + 5, 17, 2.6);
      if (brolly) {
        limb('#1a1a20', 1.6, [[x + 7, neck + 10], [x + 4, y - 8]]);
        c.fillStyle = brolly;
        c.beginPath();
        c.ellipse(x + 2, y - 1, 29, 12 + cheer * 1.5, 0, Math.PI, 0);
        for (let k = 0; k < 4; k++) c.quadraticCurveTo(x + 2 + 29 - 7.25 - k * 14.5, y - 6, x + 2 + 29 - (k + 1) * 14.5, y - 1);
        c.fill();
        c.fillStyle = 'rgba(0,0,0,0.18)';
        c.beginPath();
        c.moveTo(x + 4, y - 13);
        c.quadraticCurveTo(x + 28, y - 11, x + 31, y - 1);
        c.quadraticCurveTo(x + 20, y - 5, x + 12, y - 2);
        c.fill();
      }
    }
  }
  const t = new CanvasTexture(el);
  t.colorSpace = SRGBColorSpace;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 2;
  t.userData.retroTexels = 512;
  return t;
}

import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import { makeRng } from '../../core/math';

const FONT = '"Sofia Sans Extra Condensed Variable", "Arial Narrow", sans-serif';

/** Small textures painted in code at start-up. Nothing is loaded from the network. */
export type Paint = (c: CanvasRenderingContext2D, w: number, h: number, rng: () => number) => void;

export function texture(w: number, h: number, seed: number, paint: Paint, anisotropy = 4): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d')!;
  paint(c, w, h, makeRng(seed));
  const t = new CanvasTexture(canvas);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = anisotropy;
  return t;
}

/** Same, for textures with lettering: painted again once the web font has arrived. */
export function lettered(w: number, h: number, seed: number, paint: Paint, anisotropy = 4): Texture {
  const t = texture(w, h, seed, paint, anisotropy);
  // The "1999" look halves most textures again and again; letters have to stay readable.
  t.userData.retroTexels = 512;
  void document.fonts.load(`italic 800 40px ${FONT}`).then(() => {
    const c = (t.image as HTMLCanvasElement).getContext('2d')!;
    c.clearRect(0, 0, w, h);
    paint(c, w, h, makeRng(seed));
    t.needsUpdate = true;
  });
  return t;
}

/** Tileable speckle: `n` dots of `size` px with brightness spread around a base colour. */
export function speckle(c: CanvasRenderingContext2D, w: number, h: number, rng: () => number, n: number, size: number, base: [number, number, number], spread: number): void {
  for (let i = 0; i < n; i++) {
    const k = 1 + (rng() - 0.5) * spread;
    c.fillStyle = `rgb(${base.map((v) => Math.max(0, Math.min(255, v * k))).join(',')})`;
    const x = rng() * w, y = rng() * h, s = size * (0.5 + rng());
    for (const ox of [0, -w]) for (const oy of [0, -h]) c.fillRect(x + ox, y + oy, s, s);
  }
}

/** Full road width across u (edge lines included), 9 m of road along v. */
export const asphaltTexture = (): Texture =>
  texture(512, 512, 1, (c, w, h, rng) => {
    c.fillStyle = 'rgb(104,101,104)';
    c.fillRect(0, 0, w, h);
    speckle(c, w, h, rng, 60, 40, [101, 98, 101], 0.09);
    speckle(c, w, h, rng, 21000, 2, [104, 101, 104], 0.42);
    // Expansion cracks and a patch, so speed reads on the surface.
    c.strokeStyle = 'rgba(52,50,54,0.55)';
    c.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      let x = 40 + rng() * (w - 80), y = rng() * h;
      c.moveTo(x, y);
      for (let k = 0; k < 9; k++) c.lineTo((x += (rng() - 0.5) * 26), (y += 8 + rng() * 14));
      c.stroke();
    }
    c.fillStyle = 'rgba(74,72,76,0.38)';
    c.fillRect(300, 120, 92, 150);
    for (const x of [14, w - 24]) {
      c.fillStyle = 'rgb(222,214,198)';
      c.fillRect(x, 0, 10, h);
      c.fillStyle = 'rgba(110,106,106,0.5)';
      for (let i = 0; i < 260; i++) c.fillRect(x + rng() * 10, rng() * h, 1.8, 1.8);
    }
  }, 8);

export const kerbTexture = (): Texture =>
  texture(32, 64, 2, (c, w, h, rng) => {
    c.fillStyle = 'rgb(188,40,30)';
    c.fillRect(0, 0, w, h / 2);
    c.fillStyle = 'rgb(232,224,208)';
    c.fillRect(0, h / 2, w, h / 2);
    c.fillStyle = 'rgba(40,30,30,0.16)';
    for (let i = 0; i < 130; i++) c.fillRect(rng() * w, rng() * h, 2, 1.5);
  });

export const vergeTexture = (): Texture =>
  texture(128, 128, 3, (c, w, h, rng) => {
    c.fillStyle = 'rgb(112,112,62)';
    c.fillRect(0, 0, w, h);
    speckle(c, w, h, rng, 2600, 3, [116, 112, 60], 0.62);
    speckle(c, w, h, rng, 260, 3, [150, 126, 78], 0.4);
  });

/** Corrugated steel for guardrails, light on top. */
export const railTexture = (): Texture =>
  texture(64, 32, 4, (c, w, h, rng) => {
    const g = c.createLinearGradient(0, 0, 0, h);
    for (const [t, v] of [[0, 205], [0.18, 170], [0.34, 96], [0.5, 178], [0.66, 206], [0.82, 122], [1, 92]] as const) g.addColorStop(t, `rgb(${v},${v},${v + 4})`);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(60,50,45,0.35)';
    c.fillRect(0, 0, 1.5, h);
    for (let i = 0; i < 40; i++) c.fillRect(rng() * w, rng() * h, 1, 1);
  });

export const concreteTexture = (): Texture =>
  texture(128, 128, 5, (c, w, h, rng) => {
    c.fillStyle = 'rgb(168,160,150)';
    c.fillRect(0, 0, w, h);
    speckle(c, w, h, rng, 1800, 3, [166, 158, 148], 0.22);
    c.fillStyle = 'rgba(70,62,58,0.4)';
    c.fillRect(0, 0, 2, h);
    c.fillRect(0, h - 2, w, 2);
  });

/** One corner arrow; mirror u for the other direction. */
export const chevronTexture = (): Texture =>
  texture(64, 64, 6, (c, w, h) => {
    c.fillStyle = 'rgb(236,228,210)';
    c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgb(196,44,30)';
    c.beginPath();
    for (const [x, y] of [[14, 8], [34, 8], [54, 32], [34, 56], [14, 56], [34, 32]] as const) c.lineTo(x, y);
    c.fill();
  });

/** Banner over the start line. */
export const bannerTexture = (text: string): Texture =>
  lettered(1024, 128, 7, (c, w, h) => {
    c.fillStyle = 'rgb(28,20,36)';
    c.fillRect(0, 0, w, h);
    const g = c.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgb(255,90,54)');
    g.addColorStop(1, 'rgb(255,176,58)');
    c.fillStyle = g;
    c.fillRect(0, h - 14, w, 14);
    c.fillStyle = 'rgb(255,243,223)';
    c.font = `italic 800 112px ${FONT}`;
    c.letterSpacing = '22px';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, w / 2 + 11, h / 2 - 2);
  });

export const chequerTexture = (): Texture =>
  texture(64, 16, 8, (c) => {
    for (let x = 0; x < 16; x++)
      for (let y = 0; y < 4; y++) {
        c.fillStyle = (x + y) % 2 ? 'rgb(30,28,30)' : 'rgb(232,226,212)';
        c.fillRect(x * 4, y * 4, 4, 4);
      }
  });

/**
 * Adverts of firms that do not exist, two columns by `AD_ROWS` rows. The three car makers
 * of the game advertise too.
 */
export const AD_ROWS = 6;
export const advertTexture = (): Texture =>
  lettered(1024, 192 * AD_ROWS, 9, (c, _w, _h, rng) => {
    const W = 512, H = 192;
    const ads: [string, string, string, string, 'stripe' | 'disc' | 'plain' | 'slash'][] = [
      ['DORVANE', 'TYRES', '#f2c230', '#1b1a1e', 'slash'],
      ['OKTAVIN 98', '', '#b3201c', '#fff1da', 'disc'],
      ['TESSARO', 'MOTORI', '#f4ead6', '#a11a20', 'stripe'],
      ['BRINKA', 'COLA', '#d8342a', '#fff5e2', 'slash'],
      ['ZUNDAR', 'PLUGS', '#17305e', '#f5d25a', 'stripe'],
      ['ISVALD', '', '#dfe3e8', '#1d3a6e', 'plain'],
      ['NORDLUME', 'LAMPS', '#ffb03a', '#2a1736', 'disc'],
      ['VIRREL', 'OIL', '#1f5a3c', '#ffe9b0', 'slash'],
      ['NOMI', 'MOTOR', '#f4ead6', '#e0521d', 'disc'],
      ['RADIO KORDA', '', '#5a2a78', '#ffd9a0', 'stripe'],
      ['SUNSET GT', '1999', '#241a30', '#ff7a45', 'plain'],
      ['FELDORA', 'WATCHES', '#101418', '#e8d8b0', 'stripe'],
    ];
    ads.forEach(([name, line, back, ink, style], i) => {
      const x = (i % 2) * W, y = Math.floor(i / 2) * H;
      c.save();
      c.beginPath();
      c.rect(x, y, W, H);
      c.clip();
      c.fillStyle = back;
      c.fillRect(x, y, W, H);
      c.fillStyle = ink;
      c.globalAlpha = 0.95;
      if (style === 'stripe') {
        c.fillRect(x, y + H - 34, W, 10);
        c.fillRect(x, y + H - 18, W, 5);
      } else if (style === 'slash') {
        c.beginPath();
        c.moveTo(x + W - 96, y);
        c.lineTo(x + W - 30, y);
        c.lineTo(x + W - 84, y + H);
        c.lineTo(x + W - 150, y + H);
        c.fill();
      } else if (style === 'disc') {
        c.beginPath();
        c.arc(x + 66, y + H / 2, 48, 0, 7);
        c.fill();
        c.fillStyle = back;
        c.beginPath();
        c.arc(x + 66, y + H / 2, 25, 0, 7);
        c.fill();
        c.fillStyle = ink;
      }
      c.globalAlpha = 1;
      const left = x + (style === 'disc' ? 130 : 26), room = W - (style === 'disc' ? 150 : style === 'slash' ? 170 : 50);
      c.textAlign = 'left';
      c.textBaseline = 'middle';
      c.font = `italic 800 ${line ? 104 : 124}px ${FONT}`;
      c.fillText(name, left, y + (line ? 74 : 96), room);
      if (line) {
        c.font = `700 50px ${FONT}`;
        c.fillText(line, left + 6, y + 142, room);
      }
      // A season of weather.
      c.fillStyle = 'rgba(70,56,50,0.10)';
      for (let k = 0; k < 90; k++) c.fillRect(x + rng() * W, y + rng() * H, 2 + rng() * 22, 1.5);
      c.restore();
      c.strokeStyle = 'rgba(30,24,30,0.7)';
      c.lineWidth = 5;
      c.strokeRect(x + 2, y + 2, W - 4, H - 4);
    });
  });

/** Road signs, 4 by 4 cells. */
export const SIGN_CELLS = ['150', '100', '50', 'crest', 'left', 'right', 'hairpin', 'bends', 'tunnel', 'marshal', 'name'] as const;
export const signTexture = (): Texture =>
  lettered(512, 512, 10, (c) => {
    const S = 128;
    const triangle = (x: number, y: number): void => {
      c.lineJoin = 'round';
      c.beginPath();
      c.moveTo(x + 64, y + 14);
      c.lineTo(x + 118, y + 110);
      c.lineTo(x + 10, y + 110);
      c.closePath();
      c.fillStyle = '#fbf3df';
      c.fill();
      c.strokeStyle = '#c9281c';
      c.lineWidth = 15;
      c.stroke();
    };
    const stroke = (x: number, y: number, points: [number, number][], head = true): void => {
      c.strokeStyle = c.fillStyle = '#17131c';
      c.lineWidth = 11;
      c.lineCap = 'butt';
      c.beginPath();
      points.forEach(([px, py], i) => (i ? c.lineTo(x + px, y + py) : c.moveTo(x + px, y + py)));
      c.stroke();
      if (!head) return;
      const [bx, by] = points[points.length - 1], [ax, ay] = points[points.length - 2];
      const a = Math.atan2(by - ay, bx - ax);
      c.beginPath();
      for (const [r, t] of [[17, 0], [15, 2.3], [15, -2.3]] as const) c.lineTo(x + bx + Math.cos(a + t) * r, y + by + Math.sin(a + t) * r);
      c.fill();
    };
    SIGN_CELLS.forEach((name, i) => {
      const x = (i % 4) * S, y = Math.floor(i / 4) * S;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      if (i < 3) {
        c.fillStyle = '#fbf3df';
        c.fillRect(x, y, S, S);
        c.fillStyle = '#17131c';
        c.font = `800 100px ${FONT}`;
        c.fillText(name, x + 64, y + 58, 116);
        // The bars below the number: three, two, one.
        c.fillStyle = '#c9281c';
        for (let k = 0; k < 3 - i; k++) c.fillRect(x + 12 + k * 36, y + 106, 30, 14);
        return;
      }
      if (name === 'marshal') {
        c.fillStyle = '#e8641c';
        c.fillRect(x, y, S, S);
        c.fillStyle = '#fff3df';
        c.fillRect(x, y + 50, S, 28);
        return;
      }
      if (name === 'name') {
        c.fillStyle = '#1c4a86';
        c.fillRect(x, y, S, S);
        c.fillStyle = '#f8f2e2';
        c.font = `800 44px ${FONT}`;
        c.fillText('ТОННЕЛЬ', x + 64, y + 42, 116);
        c.fillText('270 м', x + 64, y + 90, 116);
        return;
      }
      triangle(x, y);
      if (name === 'left') stroke(x, y, [[74, 100], [74, 74], [56, 58]]);
      if (name === 'right') stroke(x, y, [[54, 100], [54, 74], [72, 58]]);
      if (name === 'hairpin') stroke(x, y, [[82, 100], [82, 66], [70, 54], [56, 60], [54, 84]]);
      if (name === 'bends') stroke(x, y, [[74, 102], [56, 88], [74, 74], [60, 58]]);
      if (name === 'crest') {
        c.fillStyle = '#17131c';
        c.beginPath();
        c.moveTo(x + 32, y + 100);
        c.quadraticCurveTo(x + 64, y + 42, x + 96, y + 100);
        c.fill();
      }
      if (name === 'tunnel') {
        c.fillStyle = '#17131c';
        c.beginPath();
        c.arc(x + 64, y + 80, 22, Math.PI, 0);
        c.lineTo(x + 86, y + 100);
        c.lineTo(x + 42, y + 100);
        c.fill();
        c.fillStyle = '#fbf3df';
        c.beginPath();
        c.arc(x + 64, y + 88, 10, Math.PI, 0);
        c.lineTo(x + 74, y + 100);
        c.lineTo(x + 54, y + 100);
        c.fill();
      }
    });
  });

/** People: `PEOPLE` figures side by side, arms down in the upper row, cheering in the lower one. */
export const PEOPLE = 16;
export const peopleTexture = (): Texture => {
  const t = texture(512, 128, 12, (c, w, _h, rng) => {
    const cw = w / PEOPLE;
    const coats = ['#c8352b', '#e9b23a', '#2f5c9c', '#f0e6d2', '#3f7a4c', '#d9622a', '#54407e', '#2a2730', '#c9c2b2', '#8b2f45'];
    const skin = ['#e5b48f', '#c98d66', '#8d5b3f', '#f0c7a3'];
    for (let i = 0; i < PEOPLE; i++) {
      const coat = coats[Math.floor(rng() * coats.length)], face = skin[Math.floor(rng() * skin.length)];
      const legs = rng() < 0.5 ? '#2c3350' : '#3a3430', hair = rng() < 0.3 ? coats[Math.floor(rng() * 3)] : '#33241d';
      const tall = 52 + rng() * 9;
      for (const cheer of [0, 1]) {
        const x = i * cw + cw / 2, base = cheer * 64 + 63, top = base - tall;
        c.fillStyle = legs;
        c.fillRect(x - 6, base - tall * 0.46, 5, tall * 0.46);
        c.fillRect(x + 1, base - tall * 0.46, 5, tall * 0.46);
        c.fillStyle = coat;
        c.fillRect(x - 7.5, top + 12, 15, tall * 0.46);
        if (cheer) {
          c.fillRect(x - 12, top - 1, 4, 17);
          c.fillRect(x + 8, top + 1, 4, 15);
          c.fillStyle = face;
          c.fillRect(x - 12, top - 3, 4, 4);
          c.fillRect(x + 8, top - 2, 4, 4);
        } else {
          c.fillRect(x - 11, top + 13, 4, 19);
          c.fillRect(x + 7, top + 13, 4, 19);
        }
        c.fillStyle = face;
        c.fillRect(x - 4.5, top + 2, 9, 11);
        c.fillStyle = hair;
        c.fillRect(x - 5, top, 10, 4.5);
      }
    }
  }, 2);
  // Below this size faces vanish and only coloured dots remain.
  t.userData.retroTexels = 512;
  return t;
};

/** Stack of tyres around u, height 1.05 m along v; the middle tyre is painted. */
export const tyreTexture = (): Texture =>
  texture(64, 64, 13, (c, w, h) => {
    for (let k = 0; k < 3; k++) {
      const y = (k * h) / 3, th = h / 3;
      const g = c.createLinearGradient(0, y, 0, y + th);
      const [a, b] = k === 1 ? ['#e9dfcc', '#8d8478'] : ['#33303a', '#131218'];
      g.addColorStop(0, b);
      g.addColorStop(0.35, a);
      g.addColorStop(0.65, a);
      g.addColorStop(1, b);
      c.fillStyle = g;
      c.fillRect(0, y, w, th);
      c.fillStyle = 'rgba(10,8,14,0.75)';
      c.fillRect(0, y, w, 1.5);
      c.fillStyle = 'rgba(10,8,14,0.22)';
      for (let x = 0; x < w; x += 8) c.fillRect(x, y + 5, 2, th - 10);
    }
  });

/** Paint and rubber for the road. Left half: skid marks; right half: worn white paint. Alpha is what counts. */
export const decalTexture = (): Texture =>
  texture(128, 256, 14, (c, w, h, rng) => {
    const img = c.createImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const k = (y * w + x) * 4;
        const u = (x % 64) / 63;
        if (x < 64) {
          const edge = Math.min(1, Math.min(u, 1 - u) * 7);
          const tread = 0.72 + 0.28 * Math.cos(u * Math.PI * 8);
          img.data.set([14, 12, 17, 255 * edge * tread * (0.75 + 0.25 * rng())], k);
        } else img.data.set([232, 224, 206, rng() < 0.12 ? 60 : 232], k);
      }
    c.putImageData(img, 0, 0);
  });

/** Tileable cloud noise in the red channel: where the road is polished or holds water. */
export const glossTexture = (): Texture => {
  const N = 256;
  const t = texture(N, N, 15, (c) => {
    const rng = makeRng(15);
    const lattice = Array.from({ length: 64 * 64 }, () => rng());
    const noise = (x: number, y: number, period: number): number => {
      const xi = Math.floor(x), yi = Math.floor(y);
      const at = (a: number, b: number): number => lattice[((b + 640) % period) * 64 + ((a + 640) % period)];
      const u = x - xi, w = y - yi;
      const a = u * u * (3 - 2 * u), b = w * w * (3 - 2 * w);
      return (at(xi, yi) * (1 - a) + at(xi + 1, yi) * a) * (1 - b) + (at(xi, yi + 1) * (1 - a) + at(xi + 1, yi + 1) * a) * b;
    };
    const img = c.createImageData(N, N);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        let n = 0;
        for (const [p, a] of [[5, 0.5], [11, 0.27], [23, 0.15], [47, 0.08]] as const) n += a * noise((x / N) * p, (y / N) * p, p);
        const v = Math.max(0, Math.min(255, 255 * (0.5 + (n - 0.5) * 1.9)));
        img.data.set([v, v, v, 255], (y * N + x) * 4);
      }
    c.putImageData(img, 0, 0);
  });
  t.colorSpace = NoColorSpace;
  return t;
};

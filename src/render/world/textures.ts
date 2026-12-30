import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import { makeRng } from '../../core/math';

/** Small textures painted in code at start-up. Nothing is loaded from the network. */
type Paint = (c: CanvasRenderingContext2D, w: number, h: number, rng: () => number) => void;

function texture(w: number, h: number, seed: number, paint: Paint, anisotropy = 4): Texture {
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

/** Tileable speckle: `n` dots of `size` px with brightness spread around a base colour. */
function speckle(c: CanvasRenderingContext2D, w: number, h: number, rng: () => number, n: number, size: number, base: [number, number, number], spread: number): void {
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
  texture(1024, 128, 7, (c, w, h) => {
    c.fillStyle = 'rgb(28,20,36)';
    c.fillRect(0, 0, w, h);
    const g = c.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgb(255,90,54)');
    g.addColorStop(1, 'rgb(255,176,58)');
    c.fillStyle = g;
    c.fillRect(0, h - 14, w, 14);
    c.fillStyle = 'rgb(255,243,223)';
    c.font = 'italic 800 92px "Sofia Sans Extra Condensed Variable", "Arial Narrow", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, w / 2, h / 2 - 4);
  });

export const chequerTexture = (): Texture =>
  texture(64, 16, 8, (c) => {
    for (let x = 0; x < 16; x++)
      for (let y = 0; y < 4; y++) {
        c.fillStyle = (x + y) % 2 ? 'rgb(30,28,30)' : 'rgb(232,226,212)';
        c.fillRect(x * 4, y * 4, 4, 4);
      }
  });

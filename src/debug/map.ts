import { TRACKS } from '../data/tracks';
import { Track, makeFrame } from '../track/track';

/** Track map and elevation profile as SVG, plus figures for the console. */
export function trackMap(index = 0): { svg: string; info: string } {
  const t = new Track(TRACKS[index]);
  const f = makeFrame();
  const W = 1500, H = 1250;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < t.count; i++) {
    minX = Math.min(minX, t.px[i]);
    maxX = Math.max(maxX, t.px[i]);
    minZ = Math.min(minZ, t.pz[i]);
    maxZ = Math.max(maxZ, t.pz[i]);
    minY = Math.min(minY, t.py[i]);
    maxY = Math.max(maxY, t.py[i]);
  }
  const k = Math.min((W - 100) / (maxX - minX), 850 / (maxZ - minZ));
  const mx = (x: number): number => 50 + (x - minX) * k;
  const mz = (z: number): number => 50 + (z - minZ) * k;
  let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="white"/>`;
  for (let s = 0; s < t.length; s += 6) {
    t.frameAt(s, f);
    const r = Math.abs(1 / (f.curvature || 1e-9));
    const c = f.tunnel || t.tunnelAt(s) > 0 ? '#888' : r < 25 ? '#d00' : r < 60 ? '#f80' : r < 150 ? '#cc0' : '#080';
    out += `<circle cx="${mx(f.x).toFixed(1)}" cy="${mz(f.z).toFixed(1)}" r="5" fill="${c}"/>`;
  }
  for (let s = 0; s < t.length; s += 100) {
    t.frameAt(s, f);
    out += `<text x="${(mx(f.x) + 10).toFixed(1)}" y="${mz(f.z).toFixed(1)}" font-size="16">${s} y${f.y.toFixed(0)}</text>`;
  }
  let path = '';
  for (let s = 0; s < t.length; s += 10) {
    t.frameAt(s, f);
    path += `${path ? 'L' : 'M'}${(50 + (s / t.length) * (W - 100)).toFixed(1)} ${(H - 40 - (f.y - minY) * 3).toFixed(1)}`;
  }
  out += `<path d="${path}" fill="none" stroke="#04a" stroke-width="3"/></svg>`;

  // Closest approach between parts of the lap that are not neighbours.
  let gap = Infinity, gapAt = '';
  for (let i = 0; i < t.count; i += 3)
    for (let j = i + 60; j < t.count - (i < 60 ? 60 - i : 0); j += 3) {
      const d = Math.hypot(t.px[i] - t.px[j], t.pz[i] - t.pz[j]);
      if (d < gap) {
        gap = d;
        gapAt = `s=${(i * t.ds).toFixed(0)}/${(j * t.ds).toFixed(0)}`;
      }
    }
  const corners: string[] = [];
  let start = -1, peak = 0, angle = 0;
  for (let i = 0; i <= t.count; i++) {
    const c = i < t.count ? t.curvature[i] : 0;
    if (Math.abs(c) > 0.004 && (start < 0 || Math.sign(c) === Math.sign(peak))) {
      if (start < 0) {
        start = i;
        peak = 0;
        angle = 0;
      }
      angle += c * t.ds;
      if (Math.abs(c) > Math.abs(peak)) peak = c;
    } else if (start >= 0) {
      corners.push(`  ${(start * t.ds).toFixed(0)}-${(i * t.ds).toFixed(0)} ${peak > 0 ? 'left ' : 'right'} Rmin ${(1 / Math.abs(peak)).toFixed(0)} m, ${((Math.abs(angle) * 180) / Math.PI).toFixed(0)} deg`);
      start = -1;
    }
  }
  const g = [...t.grade];
  return {
    svg: out,
    info: [
      `length ${t.length.toFixed(0)} m, height ${minY.toFixed(1)}..${maxY.toFixed(1)} m, grade ${(Math.min(...g) * 100).toFixed(1)}..${(Math.max(...g) * 100).toFixed(1)} %`,
      `closest approach ${gap.toFixed(0)} m at ${gapAt}`,
      ...corners,
    ].join('\n'),
  };
}

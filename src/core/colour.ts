/** #rrggbb to OKLab, where equal steps look equally different to the eye. */
function lab(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  const [r, g, b] = [v >> 16, (v >> 8) & 255, v & 255].map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * b), m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b), s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
  return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.0259 * l + 0.7828 * m - 0.8087 * s];
}

/** How different two colours look: 0 the same, 1 black and white. Hue counts more than brightness, as it does at dusk. */
export function colourDistance(a: string, b: string): number {
  const [l, m, n] = lab(a), [x, y, z] = lab(b);
  return Math.hypot((l - x) * 0.7, (m - y) * 1.6, (n - z) * 1.6);
}

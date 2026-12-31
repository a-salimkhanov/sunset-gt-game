import { LETTERS } from '../career/licences';
import { T } from '../i18n';
import type { PaintName } from '../render/cars/paints';
import { el, svg } from './dom';
import { item } from './nav';

/** Slanted push button. */
export const button = (key: string, label: string, pick: () => void, cls = ''): HTMLElement =>
  item(el(`button.btn${cls && `.${cls}`}` as 'button', { type: 'button', tabindex: '-1' }, label), { key, pick });

/** Printed sheet with a coloured heading band. */
export const sheet = (cls: string, title: string, ...body: (Node | string)[]): HTMLElement =>
  el(`section.sheet.${cls}` as 'section', {}, ...(title ? [el('h2', {}, title)] : []), ...body);

export const chip = (color: string): HTMLElement => el('i.chip', { style: `--c:${color}` });

/** Name of a paint. A colour that is not in the catalogue has none. */
export const paintName = (name: PaintName | '' = ''): string => (name ? T.paints[name] : '');

/** 0 none, 1 bronze, 2 silver, 3 gold. */
export const medal = (n: number): HTMLElement => el(`i.medal.m${n}` as 'i', { title: T.school.medals[n] });

/** Licence plate with its letter: level 1 is B. */
export const plate = (level: number, have: boolean): HTMLElement => el(`span.plate.${have ? 'have' : 'open'}` as 'span', {}, LETTERS[level - 1]);

/** Colours and marks of the three makers. Drawn here, like everything else in the game. */
export const MAKER_COLOR: Record<string, string> = { Nomi: '#1d7f74', Tessaro: '#a4243b', Isvald: '#2b4a7d' };

export function makerMark(maker: string): SVGElement {
  const box = svg('svg', { viewBox: '0 0 48 48', class: 'mark' });
  if (maker === 'Nomi') {
    // A round headlight with a wink.
    box.append(svg('circle', { cx: 24, cy: 24, r: 17, fill: 'none', 'stroke-width': 7 }), svg('path', { d: 'M13 27Q24 14 35 27', fill: 'none', 'stroke-width': 5 }));
  } else if (maker === 'Tessaro') {
    // Mosaic tiles set as steps.
    for (const [x, y] of [[5, 29], [18, 17], [31, 5], [31, 29]]) box.append(svg('rect', { x, y, width: 11, height: 11, stroke: 'none', fill: 'currentColor' }));
  } else {
    // A ridge and its reflection in the fjord.
    box.append(
      svg('path', { d: 'M4 26L17 7L25 18L31 11L44 26Z', stroke: 'none', fill: 'currentColor' }),
      svg('path', { d: 'M8 32H40M14 38H34M20 44H28', fill: 'none', 'stroke-width': 3 }),
    );
  }
  return box;
}

/** Clock time of a licence test: 1:02.35 or 21.40, with the point of the language. */
export const seconds = (t: number): string => {
  const c = Math.round(t * 100);
  const m = Math.floor(c / 6000);
  const s = T.decimal((c % 6000) / 100, 2);
  return m ? `${m}:${s.padStart(5, '0')}` : s;
};

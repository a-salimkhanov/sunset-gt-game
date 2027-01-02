import { el } from './dom';
import { item } from './nav';

type Change = (dir: number) => void;

/** The value `dir` steps further in a list that has no ends. */
export const turn = <V>(list: readonly V[], now: V, dir: number): V => list[(list.indexOf(now) + dir + list.length) % list.length];

/** A value between two arrows. The row itself goes forward, so only the left one needs a click of its own. */
export function arrows(value: string, change: Change): HTMLElement {
  const less = el('i', {}, '‹');
  less.addEventListener('click', (e) => {
    e.stopPropagation();
    change(-1);
  });
  return el('b', {}, less, value, el('i', {}, '›'));
}

/** One line of a form: left and right change it, null leaves it in the shade. */
export function choice(key: string, label: string, value: string, change: Change | null): HTMLElement {
  const node = el(`button.choice${change ? '' : '.mute'}` as 'button', { type: 'button', tabindex: '-1' }, el('span', {}, label), change ? arrows(value, change) : el('b', {}, value));
  return change ? item(node, { key, pick: () => change(1), slide: change }) : node;
}

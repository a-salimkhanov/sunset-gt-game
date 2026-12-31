import { keys } from '../input/keys';
import type { Mode } from './cameraman';

/** Texts of the replay screen. */
export const R = {
  title: 'Повтор',
  modes: { tv: 'Камеры трассы', board: 'Камера с борта', chase: 'Вид сзади' } satisfies Record<Mode, string>,
  paused: 'Пауза',
  slow: (pace: number): string => `Замедление ×${String(pace).replace('.', ',')}`,
  resume: 'Возвращаемся за руль',
  timeline: 'Время записи',
  /** The player's own keys do here what their place on the wheel suggests. */
  get keys(): [string, string][] {
    return [
      [keys.name('handbrake'), 'пауза'],
      ['← →', 'перемотка'],
      ['↑ ↓', 'скорость'],
      [keys.name('camera'), 'камера'],
      [`${keys.name('shiftDown')} ${keys.name('shiftUp')}`, 'другая машина'],
      [keys.name('replay'), 'выход'],
    ];
  },
};

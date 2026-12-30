import type { Mode } from './cameraman';

/** Texts of the replay screen. */
export const R = {
  title: 'Повтор',
  modes: { tv: 'Камеры трассы', board: 'Камера с борта', chase: 'Вид сзади' } satisfies Record<Mode, string>,
  paused: 'Пауза',
  slow: (pace: number): string => `Замедление ×${String(pace).replace('.', ',')}`,
  resume: 'Возвращаемся за руль',
  timeline: 'Время записи',
  keys: [
    ['Пробел', 'пауза'],
    ['← →', 'перемотка'],
    ['↑ ↓', 'скорость'],
    ['C', 'камера'],
    ['Q E', 'другая машина'],
    ['P', 'выход'],
  ] as const,
};

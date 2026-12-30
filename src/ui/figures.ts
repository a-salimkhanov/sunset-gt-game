import { peaks, roadTest, type Figures } from '../career/measure';
import type { CarSpec } from '../sim/spec';
import { el, svg } from './dom';
import { T, number } from './strings';

type Known = Partial<Figures>;

/** Same physics, same key: colour, name and id do not matter. */
const keyOf = (spec: CarSpec): string => JSON.stringify({ ...spec, id: '', paint: '', year: 0, name: '' });

const done = new Map<string, Known>();
const listeners = new Map<string, Set<() => void>>();
/** Cars waiting for the road test. The newest request goes first: it is the one on the screen. */
let queue: { key: string; spec: CarSpec }[] = [];
let busy: string | null = null;
let worker: Worker | null | undefined;

function tell(key: string): void {
  for (const fn of listeners.get(key) ?? []) fn();
}

function next(): void {
  if (busy !== null) return;
  const job = queue.pop();
  if (!job) return;
  busy = job.key;
  if (worker === undefined) {
    try {
      worker = new Worker(new URL('./measure.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (e: MessageEvent<{ part: Known | null }>) => {
        if (e.data.part) {
          Object.assign(done.get(busy!)!, e.data.part);
          tell(busy!);
        } else {
          listeners.delete(busy!);
          busy = null;
          next();
        }
      };
    } catch {
      worker = null;
    }
  }
  if (worker) worker.postMessage({ id: 0, spec: job.spec });
  else
    // No workers here: measure on this thread, one car per task.
    setTimeout(() => {
      Object.assign(done.get(job.key)!, ...roadTest(job.spec));
      busy = null;
      tell(job.key);
      listeners.delete(job.key);
      next();
    }, 30);
}

/**
 * What the simulation knows about a car so far. Power and mass are there at once, the rest
 * arrives within a second and calls `changed` each time.
 */
export function figures(spec: CarSpec, changed?: () => void): Known {
  const key = keyOf(spec);
  let f = done.get(key);
  if (!f) {
    f = { ...peaks(spec) };
    done.set(key, f);
    queue = queue.filter((q) => q.key !== key).slice(-12);
    queue.push({ key, spec });
    next();
  } else if (f.topKmh === undefined && busy !== key) {
    // Dropped from the queue before its turn, or asked for again: move it to the front.
    queue = queue.filter((q) => q.key !== key);
    queue.push({ key, spec });
    next();
  }
  if (changed && f.topKmh === undefined) {
    const set = listeners.get(key) ?? new Set();
    set.add(changed);
    listeners.set(key, set);
  }
  return f;
}

export type FigureKey = keyof typeof T.figures & keyof Figures;

/** Digits after the point, and whether more is better. */
const FORMAT: Record<FigureKey, [digits: number, up: boolean]> = {
  hp: [0, true], nm: [0, true], mass: [0, false], t100: [1, false], topKmh: [0, true], brake100: [1, false], grip80: [2, true], grip140: [2, true], roll: [1, false],
};

export const show = (key: FigureKey, v: number | undefined): string =>
  v === undefined ? '…' : FORMAT[key][0] ? v.toFixed(FORMAT[key][0]).replace('.', ',') : number(v);

/** A table of figures; with `other` it shows what would change. */
export function figureTable(keys: readonly FigureKey[], now: Known, other: Known | null = null): HTMLElement {
  const table = el('dl.figures');
  for (const key of keys) {
    const [name, unit] = T.figures[key] as readonly [string, string];
    const [digits, up] = FORMAT[key];
    const a = now[key], b = other?.[key];
    const row = el('dd', {}, el('b', {}, show(key, a)));
    if (other && show(key, a) !== show(key, b)) {
      const better = a !== undefined && b !== undefined ? b > a === up : null;
      // A difference in the last digit of a measurement is noise, not a change for the worse.
      const small = a !== undefined && b !== undefined && Math.abs(a - b) <= 1.5 * 10 ** -digits;
      row.append(el('i', {}, '→'), el(`b.${better === null || (!better && small) ? 'same' : better ? 'up' : 'down'}` as 'b', {}, show(key, b)));
    }
    row.append(el('span', {}, unit));
    table.append(el('dt', {}, name), row);
  }
  return table;
}

/** Power and torque over engine speed. The dashed pair is the car as it is, the solid one with the part. */
export function dyno(now: CarSpec, other: CarSpec | null = null): HTMLElement {
  const W = 300, H = 116, L = 4, B = 16;
  const all = other ? [now, other] : [now];
  const maxRpm = Math.max(...all.map((s) => s.engine.limiterRpm));
  const curve = (s: CarSpec): { rpm: number; nm: number; hp: number }[] => {
    const t = s.engine.torque, out = [];
    for (let i = 0, rpm = t[0][0]; rpm <= s.engine.limiterRpm; rpm += 100) {
      while (i < t.length - 2 && rpm > t[i + 1][0]) i++;
      const [r0, n0] = t[i], [r1, n1] = t[i + 1];
      const nm = n0 + ((n1 - n0) * (rpm - r0)) / (r1 - r0);
      out.push({ rpm, nm, hp: (nm * rpm * Math.PI) / 30 / 735.5 });
    }
    return out;
  };
  const curves = all.map(curve);
  const top = Math.max(...curves.flat().map((p) => Math.max(p.hp, p.nm))) * 1.06;
  const x = (rpm: number): number => L + (rpm / maxRpm) * (W - L * 2);
  const y = (v: number): number => H - B - (v / top) * (H - B - 6);
  const line = (c: ReturnType<typeof curve>, key: 'hp' | 'nm', cls: string): SVGElement =>
    svg('path', { class: cls, d: c.map((p, i) => `${i ? 'L' : 'M'}${x(p.rpm).toFixed(1)} ${y(p[key]).toFixed(1)}`).join('') });
  const chart = svg('svg', { viewBox: `0 0 ${W} ${H}` });
  for (let rpm = 1000; rpm < maxRpm; rpm += 1000) {
    chart.append(svg('line', { x1: x(rpm), x2: x(rpm), y1: 4, y2: H - B, class: 'grid' }));
    if (rpm % 2000 === 0) {
      const t = svg('text', { x: x(rpm), y: H - 3 });
      t.textContent = String(rpm / 1000);
      chart.append(t);
    }
  }
  chart.append(svg('line', { x1: L, x2: W - L, y1: H - B, y2: H - B, class: 'axis' }));
  const last = curves[curves.length - 1];
  if (other) chart.append(line(curves[0], 'nm', 'nm old'), line(curves[0], 'hp', 'hp old'));
  chart.append(line(last, 'nm', 'nm'), line(last, 'hp', 'hp'));
  return el('figure.dyno', {}, chart, el('figcaption', {}, el('span.hp', {}, T.figures.dyno[0]), el('span.nm', {}, T.figures.dyno[1]), el('span', {}, `×1000 ${T.figures.dyno[2]}`)));
}

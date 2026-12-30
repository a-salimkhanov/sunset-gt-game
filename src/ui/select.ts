import { accelerate } from '../sim/bench';
import type { CarSpec } from '../sim/spec';
import { formatTime } from '../game/laps';
import { el } from './dom';
import { T } from './strings';

export interface CarFigures {
  hp: number;
  hpRpm: number;
  nm: number;
  nmRpm: number;
  t100: number;
}

const cache = new Map<string, CarFigures>();

/** Figures shown to the player come from the simulation itself, never typed in by hand. */
export function figures(spec: CarSpec): CarFigures {
  let f = cache.get(spec.id);
  if (!f) {
    let hp = 0, hpRpm = 0, nm = 0, nmRpm = 0;
    for (const [rpm, t] of spec.engine.torque) {
      const p = (t * rpm * Math.PI) / 30 / 735.5;
      if (p > hp) [hp, hpRpm] = [p, rpm];
      if (t > nm) [nm, nmRpm] = [t, rpm];
    }
    f = { hp, hpRpm, nm, nmRpm, t100: accelerate(spec).t100 };
    cache.set(spec.id, f);
  }
  return f;
}

/** Car choice over the showroom scene. */
export class SelectScreen {
  readonly root = el('div.select');
  index = 0;

  constructor(
    private readonly cars: readonly CarSpec[],
    private readonly best: (car: CarSpec) => number | null,
    private readonly onChange: (car: CarSpec) => void,
    private readonly onStart: (car: CarSpec) => void,
  ) {}

  get car(): CarSpec {
    return this.cars[this.index];
  }

  move(dir: number): void {
    this.pick((this.index + dir + this.cars.length) % this.cars.length);
  }

  pick(i: number): void {
    this.index = i;
    this.render();
    this.onChange(this.car);
  }

  start(): void {
    this.onStart(this.car);
  }

  render(): void {
    const { car } = this;
    const f = figures(car);
    const fact = (value: string, unit: string, note: string): HTMLElement => el('div.fact', {}, el('b', {}, value), el('span', {}, unit), el('i', {}, note));
    const tabs = el('div.tabs', { role: 'tablist' });
    this.cars.forEach((c, i) => {
      const b = el('button.tab', { role: 'tab', 'aria-selected': String(i === this.index), type: 'button' }, el('i', { style: `background:${c.paint}` }), c.name);
      b.addEventListener('click', () => this.pick(i));
      tabs.append(b);
    });
    const go = el('button.go', { type: 'button' }, T.start);
    go.addEventListener('click', () => this.start());
    const best = this.best(car);
    this.root.replaceChildren(
      el('header', {}, el('strong', {}, T.title), el('span', {}, T.pick)),
      el(
        'section.card', {},
        el('p.maker', {}, `${car.maker}, ${car.year}`),
        el('h1', {}, car.name),
        el('p.layout', {}, T.layout[car.layout]),
        el(
          'div.facts', {},
          fact(f.hp.toFixed(0), T.power, `${f.hpRpm} об/мин`),
          fact(f.nm.toFixed(0), T.torque, `${f.nmRpm} об/мин`),
          fact(String(car.mass), T.mass, `${T.balance} ${Math.round(car.frontWeight * 100)}:${Math.round(100 - car.frontWeight * 100)}`),
          fact(f.t100.toFixed(1), 'с', T.zeroTo100),
        ),
        el('p.record', {}, `${T.best}: ${formatTime(best)}`),
        go,
      ),
      tabs,
      el('dl.help', {}, ...T.help.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)])),
    );
  }
}

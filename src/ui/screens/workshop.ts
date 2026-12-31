import type { Career } from '../../career/career';
import type { OwnedCar } from '../../career/state';
import { gravelKit } from '../../sim/gravel';
import { SLIDERS, SLOTS, horsepower, neutralOf, partPrice, slidersFor, stagesOf, tune, type Fitted, type Slider, type SliderKey, type Slot } from '../../career/tune';
import { carById } from '../../data/cars';
import { T, money, type Texts } from '../../i18n';
import type { Pose } from '../../render/showroom';
import type { CarSpec } from '../../sim/spec';
import { el } from '../dom';
import { dyno, figureTable, figures, type FigureKey } from '../figures';
import { Screen } from '../front';
import { button } from '../kit';
import { item } from '../nav';

/** Where the camera looks while a part group is open. */
const VIEW: Partial<Record<Slot | 'overhaul', Partial<Pose>>> = {
  engine: { angle: 0.35, height: 2.1, aim: 0.7, dist: 8.5 },
  overhaul: { angle: 0.35, height: 2.1, aim: 0.7, dist: 8.5 },
  turbo: { angle: -0.35, height: 1.6, dist: 8.5 },
  exhaust: { angle: 2.75, height: 0.7, aim: 0.55, dist: 8 },
  weight: { angle: 1.0, height: 2.6, dist: 10 },
  gearbox: { angle: 1.57, height: 1.2, dist: 10 },
  suspension: { angle: 1.25, height: 0.5, aim: 0.5, dist: 8 },
  bars: { angle: 0.1, height: 0.5, aim: 0.5, dist: 8 },
  diff: { angle: 3.0, height: 0.6, aim: 0.5, dist: 8 },
  brakes: { angle: 0.9, height: 0.6, aim: 0.5, dist: 7.5 },
  tires: { angle: 0.75, height: 0.45, aim: 0.45, dist: 7.5 },
  aero: { angle: 2.35, height: 1.9, aim: 0.8, dist: 9 },
  gravel: { angle: 0.9, height: 0.6, aim: 0.5, dist: 8.5 },
};

const FIGURES: FigureKey[] = ['hp', 'nm', 'mass', 't100', 'topKmh', 'brake100', 'grip80', 'grip140', 'roll'];

/** Which note goes with a slider. */
const NOTE: Partial<Record<SliderKey, keyof Texts['workshop']['sliderNotes']>> = {
  boost: 'boost', final: 'final', springF: 'spring', springR: 'spring', damping: 'damping', height: 'height', barF: 'bar', barR: 'bar',
  lockPower: 'lockPower', lockCoast: 'lockCoast', centre: 'centre', bias: 'bias', wingF: 'wing', wingR: 'wing',
};

/** What a slider position means on the car, read from the tuned spec. */
function valueText(key: SliderKey, spec: CarSpec, value: number): string {
  const { decimal: n, workshop: { values } } = T;
  const down = (cl: number): string => values.wing(Math.round(-cl * 0.6 * (140 / 3.6) ** 2 / 9.81));
  switch (key) {
    case 'final': return n(spec.gearbox.final, 2);
    case 'springF': return values.spring(n(spec.suspension.front.springRate / 1000, 0));
    case 'springR': return values.spring(n(spec.suspension.rear.springRate / 1000, 0));
    case 'height': return values.height(`${value > 0 ? '+' : ''}${n(value * 1000, 0)}`);
    case 'bias': return `${n(value * 100, 0)}:${n(100 - value * 100, 0)}`;
    case 'centre': return `${n(value * 100, 0)}:${n(100 - value * 100, 0)}`;
    case 'wingF': return down(spec.aero.clAFront);
    case 'wingR': return down(spec.aero.clARear);
    case 'boost': return `${n(horsepower(spec), 0)} ${T.units.power}`;
    default: {
      if (key.startsWith('gear')) return n(spec.gearbox.ratios[Number(key.slice(4)) - 1], 2);
      return values.percent(n(value * 100, 0));
    }
  }
}

/** Parts and settings of the current car, with the figures before and after. */
export class WorkshopScreen extends Screen {
  private tab: 'parts' | 'setup' = 'parts';
  private group: Slot | 'overhaul';
  /** Stage under the cursor, whose effect the figures show. */
  private stage: number | null = null;
  private slider: SliderKey | null = null;

  constructor(front: Screen['front'], group: Slot = 'tires') {
    super(front, 'workshop');
    this.group = group;
    this.cursor = `group ${group}`;
  }

  private get career(): Career {
    return this.front.career!;
  }

  private get car(): OwnedCar {
    return this.career.car!;
  }

  override enter(): void {
    this.present();
  }

  private present(): void {
    const { showroom } = this.front.app;
    showroom.pose({ x: 0.5, y: 0.16, dist: 10, ...(this.tab === 'parts' ? VIEW[this.group] : { angle: 1.1 }) });
    const spec = this.career.spec(this.car);
    // The kit is only ever seen here: on the way to a race it is on already.
    void showroom.show(this.tab === 'parts' && this.group === 'gravel' ? gravelKit(spec) : spec);
  }

  private look(group: Slot | 'overhaul', stage: number | null): void {
    if (group === this.group && stage === this.stage) return;
    const moved = group !== this.group;
    this.group = group;
    this.stage = stage;
    if (moved) this.present();
    this.refresh();
  }

  private open(tab: 'parts' | 'setup'): void {
    if (tab === this.tab) return;
    this.tab = tab;
    this.stage = this.slider = null;
    this.present();
    this.refresh();
  }

  private take(slot: Slot, stage: number): void {
    const { career, car, front } = this;
    // A second press right after buying must not take the part off again: the factory row does that.
    if ((car.fitted[slot] ?? 0) === stage) return;
    if (!career.owns(car, slot, stage)) {
      const lack = partPrice(car.model, slot, stage) - career.state.credits;
      if (lack > 0) return front.say(T.noMoney(lack));
      career.buyPart(car.uid, slot, stage);
    } else career.fit(car.uid, slot, stage);
    this.present();
    this.refresh();
  }

  render(): (Node | string)[] {
    const { car, tab } = this;
    const base = carById(car.model);
    const tabs = el('div.tabs-row', {}, ...(['parts', 'setup'] as const).map((t) =>
      item(el(`button.pagetab${t === tab ? '.on' : ''}` as 'button', { type: 'button', tabindex: '-1' }, T.workshop[t]), { key: `tab ${t}`, calm: true, focus: () => this.open(t) })));
    const now = this.career.spec(car);
    const [body, then] = tab === 'parts' ? this.parts(base) : this.setup(base, now);
    // Parts compare the car with the part under the cursor, settings compare the neutral position with the chosen one.
    const [from, to] = tab === 'parts' ? [now, then] : then ? [then, now] : [now, null];
    return [
      this.bar(T.workshop.title, `${base.maker} ${base.name}, ${car.year}`),
      el('section.sheet.left.wide', {}, tabs, ...body),
      el('aside.data', {}, figureTable(FIGURES, figures(from, this.refresh), to && figures(to, this.refresh)), dyno(from, to), el('small', {}, T.figures.note)),
      this.hints(tab === 'setup'),
    ];
  }

  private parts(base: CarSpec): [Node[], CarSpec | null] {
    const { car, career, group } = this;
    const dots = (slot: Slot): HTMLElement =>
      el('span.dots', {}, ...Array.from({ length: stagesOf(slot) }, (_, i) => el(`i.${(car.fitted[slot] ?? 0) === i + 1 ? 'fit' : car.parts[slot]?.includes(i + 1) ? 'own' : 'none'}` as 'i')));
    const groups = [...(car.wear > 0 ? (['overhaul'] as const) : []), ...SLOTS];
    const list = el('div.groups', {}, ...groups.map((g) =>
      item(el(`button.group${g === group ? '.on' : ''}` as 'button', { type: 'button', tabindex: '-1' }, el('b', {}, g === 'overhaul' ? T.workshop.overhaul : T.workshop.slots[g]), g === 'overhaul' ? '' : dots(g)), {
        key: `group ${g}`,
        calm: true,
        focus: () => this.look(g, null),
        // Enter goes on to the first stage that is not on the car yet.
        pick: () => {
          const next = g === 'overhaul' ? 0 : Math.min((car.fitted[g] ?? 0) + 1, stagesOf(g));
          const node = this.front.nav.find(g === 'overhaul' ? 'overhaul' : `stage ${next}`);
          if (node) this.front.nav.to(node);
        },
      })));

    if (group === 'overhaul') {
      const fresh = tune(base, car.fitted, car.setup, 0);
      if (car.wear <= 0) {
        this.group = 'engine';
        return this.parts(base);
      }
      const price = career.overhaulPrice(car);
      const gain = Math.round(horsepower(fresh)) - Math.round(horsepower(career.spec(car)));
      return [[el('div.columns', {}, list, el('div.stages', {}, el('p', {}, T.workshop.overhaulAbout), el('p.warn', {}, T.workshop.overhaulNow(gain)),
        item(el(`button.stage${price > career.state.credits ? '.dear' : ''}` as 'button', { type: 'button', tabindex: '-1' }, el('b', {}, T.workshop.overhaul), el('strong', {}, money(price))), {
          key: 'overhaul',
          pick: () => {
            const lack = price - career.state.credits;
            if (lack > 0) return this.front.say(T.noMoney(lack));
            career.overhaul(car.uid);
            this.group = 'engine';
            this.cursor = 'group engine';
            this.front.say(T.workshop.overhaulDone);
            this.present();
            this.refresh();
          },
        })))], fresh];
    }

    const fitted = car.fitted[group] ?? 0;
    const unlocks: Partial<Record<string, string>> = T.workshop.opens;
    const opens = (stage: number): string => unlocks[`${group}${stage}`] ?? (stage === 1 || group === 'turbo' ? (unlocks[group] ?? '') : '');
    const stages = el('div.stages', {}, el('p', {}, T.workshop.about[group]));
    if (group === 'brakes' && !car.fitted.tires && car.wear < 0.03) stages.append(el('p.warn', {}, T.workshop.brakesFirst));
    // The gravel kit is not swapped for anything: it goes on and off by itself.
    const kit = group === 'gravel';
    for (let stage = kit ? 1 : 0; stage <= stagesOf(group); stage++) {
      const owned = career.owns(car, group, stage);
      const price = stage ? partPrice(car.model, group, stage) : 0;
      const state = fitted === stage ? (kit ? T.workshop.have : T.workshop.on) : owned ? (stage ? T.workshop.fit : T.workshop.remove) : money(price);
      stages.append(
        item(
          el(`button.stage${fitted === stage ? '.fit' : ''}${!owned && price > career.state.credits ? '.dear' : ''}` as 'button', { type: 'button', tabindex: '-1' },
            el('b', {}, stage ? T.workshop.stages[group][stage - 1] : T.workshop.stock),
            el('span', {}, kit ? (fitted ? T.workshop.kitWaits : T.workshop.kitOpens) : stage ? opens(stage) : T.workshop.stockNote),
            el('strong', {}, state)),
          { key: `stage ${stage}`, focus: () => this.look(group, stage), pick: () => this.take(group, stage) },
        ),
      );
    }
    let then: CarSpec | null = null;
    if (!kit && this.stage !== null && this.stage !== fitted) {
      const trial: Fitted = { ...car.fitted, [group]: this.stage };
      then = tune(base, trial, car.setup, car.wear);
    }
    return [[el('div.columns', {}, list, stages)], then];
  }

  private setup(base: CarSpec, now: CarSpec): [Node[], CarSpec | null] {
    const { car, career } = this;
    const open = slidersFor(base, car.fitted);
    if (!open.length) return [[el('p.empty', {}, T.workshop.noSetup)], null];
    const rows = el('div.sliders', {}, ...open.map((s) => this.sliderRow(s, base, now)));
    const active = this.slider ?? open[0].key;
    const note = T.workshop.sliderNotes[NOTE[active] ?? 'gear'];
    return [
      [rows, el('p.slider-note', {}, note), el('div.row', {}, button('try', T.workshop.try, () => void this.front.practice(now)), button('reset', T.workshop.reset, () => {
        for (const s of SLIDERS) career.adjust(car.uid, s.key, null);
        this.refresh();
      }, 'plain'))],
      Object.keys(car.setup).length ? tune(base, car.fitted, {}, car.wear) : null,
    ];
  }

  private sliderRow(s: Slider, base: CarSpec, now: CarSpec): HTMLElement {
    const { car, career } = this;
    const neutral = neutralOf(s, base);
    const value = car.setup[s.key] ?? neutral;
    const share = (v: number): number => ((v - s.min) / (s.max - s.min)) * 100;
    const put = (v: number): void => {
      const snapped = Math.min(s.max, Math.max(s.min, Math.round((v - s.min) / s.step) * s.step + s.min));
      if (Math.abs(snapped - (this.car.setup[s.key] ?? neutral)) < 1e-9) return;
      career.adjust(car.uid, s.key, Math.abs(snapped - neutral) < s.step / 2 ? null : snapped);
      this.present();
      this.refresh();
    };
    const [name, low, high] = T.workshop.sliders[s.key];
    const track = el('div.track', { style: `--v:${share(value).toFixed(1)}%;--n:${share(neutral).toFixed(1)}%` }, el('i.neutral'), el('i.knob'));
    const row = item(el('div.slider', {}, el('b', {}, name), el('small', {}, low), track, el('small', {}, high), el('strong', {}, valueText(s.key, now, value))), {
      key: `slider ${s.key}`,
      focus: () => {
        this.slider = s.key;
        this.refresh();
      },
      slide: (dir) => put(value + dir * s.step),
    });
    track.addEventListener('pointerdown', (e) => {
      // The row is redrawn while dragging, so follow the pointer on the window.
      const box = track.getBoundingClientRect();
      const follow = (ev: PointerEvent): void => put(s.min + ((ev.clientX - box.left) / box.width) * (s.max - s.min));
      const stop = (): void => {
        window.removeEventListener('pointermove', follow);
        window.removeEventListener('pointerup', stop);
      };
      window.addEventListener('pointermove', follow);
      window.addEventListener('pointerup', stop);
      follow(e);
    });
    return row;
  }
}

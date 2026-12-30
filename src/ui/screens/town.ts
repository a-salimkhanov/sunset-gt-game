import { MAKERS } from '../../career/catalog';
import { saving } from '../../core/storage';
import { carById } from '../../data/cars';
import { HOME_TRACK } from '../../data/tracks';
import { el, svg } from '../dom';
import { Screen } from '../front';
import { MAKER_COLOR } from '../kit';
import { beside, trackShape } from '../map';
import { item } from '../nav';
import { T } from '../strings';
import { DealerScreen } from './dealer';
import { GarageScreen } from './garage';
import { MarketScreen } from './market';
import { RacesScreen } from './races';
import { SchoolScreen } from './school';
import { WorkshopScreen } from './workshop';

/** Places along the pass: distance round the lap, metres to the left of the road, and which way the sign hangs. */
const PLACES: Record<string, { s: number; side: number; hang: 'west' | 'east' }> = {
  races: { s: 250, side: -60, hang: 'west' },
  garage: { s: 3760, side: 70, hang: 'east' },
  workshop: { s: 3180, side: 80, hang: 'east' },
  market: { s: 2760, side: -70, hang: 'east' },
  Halden: { s: 2210, side: 90, hang: 'west' },
  Tessaro: { s: 1560, side: -60, hang: 'west' },
  Nomi: { s: 890, side: 70, hang: 'west' },
  school: { s: 540, side: 90, hang: 'west' },
};

/** Home of the career: a road map of the pass with every place on it. */
export class TownScreen extends Screen {
  private empty = false;

  constructor(front: Screen['front']) {
    super(front, 'town');
    this.cursor = front.career?.car ? 'races' : 'market';
  }

  override enter(): void {
    const { app, career } = this.front;
    app.showroom.setRing();
    app.showroom.pose({ x: -0.62, y: -0.04, dist: 15 });
    const car = career?.car;
    if (car) void app.showroom.show(career.spec(car));
    else app.showroom.clear();
    // The first car is bought: from here the road leads to the races.
    if (car && this.empty) this.cursor = 'races';
    this.empty = !car;
    if (this.front.greeted || career!.state.cars.length || career!.state.stats.spent) return;
    this.front.greeted = true;
    this.front.ask({ title: T.intro.title, text: T.intro.text, yes: T.intro.go, no: T.back, onYes: () => this.visit('market') });
  }

  private visit(place: string): void {
    const { front } = this;
    if ((place === 'races' || place === 'garage' || place === 'workshop') && !front.career?.car) return front.say(T.town.needCar);
    front.go(
      place === 'races' ? new RacesScreen(front)
      : place === 'garage' ? new GarageScreen(front)
      : place === 'workshop' ? new WorkshopScreen(front)
      : place === 'market' ? new MarketScreen(front)
      : place === 'school' ? new SchoolScreen(front)
      : new DealerScreen(front, place),
    );
  }

  render(): (Node | string)[] {
    const { app, career } = this.front;
    // The town lies on the home track, wherever the last drive was.
    const { track } = app.venueOf(HOME_TRACK);
    const shape = trackShape(track, 150);
    const map = svg('svg', { viewBox: `${shape.x} ${shape.z} ${shape.w} ${shape.h}` });
    // Contour lines: the road again and again, wider and lower.
    for (const [i, w] of [420, 330, 250, 180, 120].entries()) map.append(svg('path', { d: shape.d, class: `land l${i}`, 'stroke-width': w }));
    map.append(svg('path', { d: shape.d, class: 'casing' }), svg('path', { d: shape.d, class: 'road' }), svg('path', { d: shape.d, class: 'dash' }));
    const signs = el('div.signs');
    const car = career?.car;
    for (const [key, { s, side, hang }] of Object.entries(PLACES)) {
      const [x, z] = beside(track, s, side), [rx, rz] = beside(track, s, 0);
      map.append(svg('line', { x1: x, y1: z, x2: rx, y2: rz, class: 'lane' }));
      const [name, note] = T.town.places[key];
      const dealer = (MAKERS as readonly string[]).includes(key);
      signs.append(
        item(
          el(`button.sign.${hang}${dealer ? '.dealer' : ''}${key === 'market' && !car ? '.look' : ''}` as 'button', {
            type: 'button', tabindex: '-1',
            style: `left:${(((x - shape.x) / shape.w) * 100).toFixed(2)}%;top:${(((z - shape.z) / shape.h) * 100).toFixed(2)}%;--maker:${MAKER_COLOR[key] ?? 'var(--ink)'}`,
          }, el('b', {}, name), el('span', {}, note)),
          { key, pick: () => this.visit(key) },
        ),
      );
    }
    const base = car && carById(car.model);
    return [
      this.bar(T.town.title, saving ? T.town.save : T.town.noSave),
      el('section.map-sheet', { style: `aspect-ratio:${(shape.w / shape.h).toFixed(3)}` }, map, signs),
      base
        ? el('div.nameplate', {}, el('span', {}, `${base.maker}, ${car.year}`), el('b', {}, base.name), el('span', {}, T.garage.record(car.races, car.wins)))
        : el('div.nameplate.empty', {}, el('b', {}, T.town.noCar), el('span', {}, T.town.noCarNote)),
      this.hints(),
    ];
  }
}

import { CARS, carById } from '../../data/cars';
import { TRACKS } from '../../data/tracks';
import { formatTime } from '../../game/laps';
import { shelf } from '../../ghost';
import { net } from '../../ghost/net';
import { T } from '../../i18n';
import type { Board, TimeRow } from '../../net/types';
import { choice, turn } from '../choice';
import { el } from '../dom';
import { Screen } from '../front';
import { button } from '../kit';
import { item } from '../nav';
import { challenge, chosen, painted } from './quick';

/** A line of the table. Without a server there are only the player's own, and a car may have no time yet. */
interface Line {
  car: string;
  place: number | null;
  ms: number | null;
  row: TimeRow | null;
}

/** A game that was loaded before a new car came out does not know it. */
const known = (row: TimeRow): boolean => CARS.some((c) => c.id === row.car);
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
/** A held arrow runs through the cars; only the one it stops at is worth a question, ms. */
const REST = 200;

/** The best laps on a track, of everybody or of this player, and the way to drive against one of them. */
export class TimesScreen extends Screen {
  /** What the server has said. Null: no answer. */
  private readonly boards = new Map<string, Board | null>();
  /** Asked since the screen was opened. */
  private readonly asked = new Set<string>();
  /** The chosen line. */
  private at = 0;

  /** Opens at the track of the last quick race; `car` null: any. */
  constructor(front: Screen['front'], private track = chosen().track, private car: string | null = null) {
    super(front, 'board');
  }

  override enter(): void {
    const { showroom } = this.front.app;
    showroom.pose({ x: 0.6, y: 0.04, dist: 14 });
    showroom.setRing();
    // Back from a drive: the lap just driven may be on the table. The old one stays in sight until the answer is there.
    this.asked.clear();
    this.present();
  }

  private get key(): string {
    return `${this.track} ${this.car}`;
  }

  /** Every table once. `render` calls it, because the server itself may turn up only while the screen is open. */
  private async ask(): Promise<void> {
    const { key, track, car, boards, asked } = this;
    if (!net.online.accounts || asked.has(key)) return;
    asked.add(key);
    await wait(REST);
    if (key !== this.key) return void asked.delete(key);
    const board = await net.online.board(track, car);
    if (board || !boards.get(key)) boards.set(key, board);
    if (key !== this.key || this.front.top !== this) return;
    this.at = Math.max(0, Math.min(this.at, this.lines.length - 1));
    this.present();
    this.refresh();
  }

  private look(track: string, car: string | null): void {
    Object.assign(this, { track, car, at: 0 });
    this.present();
    this.refresh();
  }

  private get lines(): Line[] {
    if (net.online.accounts) {
      const board = this.boards.get(this.key);
      return board ? [...board.top, ...(board.mine ? [board.mine] : [])].filter(known).map((row) => ({ car: row.car, place: row.place, ms: row.ms, row })) : [];
    }
    const own = CARS.map((c) => ({ car: c.id, lap: this.front.app.bestLap(c, this.track) })).sort((a, b) => (a.lap ?? Infinity) - (b.lap ?? Infinity) || 0);
    return own.map(({ car, lap }, i) => ({ car, place: lap === null ? null : i + 1, ms: lap === null ? null : Math.round(lap * 1000), row: null }));
  }

  /** The car of the chosen lap stands beside the table. */
  private present(): void {
    const { app } = this.front;
    void app.showroom.show(painted(carById(this.lines[this.at]?.car ?? this.car ?? app.settings.car)));
  }

  private choose(i: number): void {
    if (i === this.at) return;
    this.at = i;
    this.present();
    this.refresh();
  }

  private async start({ car, row }: Line): Promise<void> {
    const { track, front } = this;
    // The player's own lap lies here already, unless it was driven on another device.
    const here = !row || (row.mine && ((await shelf.best(track, car))?.ms ?? Infinity) <= row.ms);
    await challenge(front, track, car, here ? null : { ...row, track });
  }

  private line({ car, place, ms, row }: Line, i: number, own: boolean): HTMLElement {
    const { name, maker } = carById(car);
    return item(
      el(`button.line${i === this.at ? '.on' : ''}${row?.mine ? '.mine' : ''}${own ? '.own' : ''}` as 'button', { type: 'button', tabindex: '-1' },
        el('span', {}, place === null ? '' : String(place)), el('b', {}, row ? row.nickname : name), el('span', {}, row ? name : maker), el('strong', {}, formatTime(ms === null ? null : ms / 1000))),
      { key: `line ${i}`, calm: true, focus: () => this.choose(i), pick: () => (this.at === i ? void this.start({ car, place, ms, row }) : this.choose(i)) });
  }

  /** The table, or why there is none. */
  private table(): HTMLElement[] {
    const { lines } = this, { accounts } = net.online, t = T.times, board = accounts ? this.boards.get(this.key) : null;
    if (board === undefined) return [el('p', {}, t.wait)];
    if (accounts && !board) {
      const again = (): void => {
        this.boards.delete(this.key);
        this.asked.delete(this.key);
        this.refresh();
      };
      return [el('p', {}, t.lost), el('div.row', {}, button('again', T.test.again, again))];
    }
    const now = lines[this.at];
    if (!now) return [el('p', {}, t.empty)];
    const go = now.ms === null ? T.quick.goFree : !now.row || now.row.mine ? t.own : t.go;
    return [
      el('div.rows', {}, ...lines.map((l, i) => this.line(l, i, l.row !== null && l.row === board?.mine))),
      el('div.row', {}, button('go', go, () => void this.start(now)), ...(board ? [el('p', {}, t.players(board.players))] : [])),
    ];
  }

  render(): (Node | string)[] {
    void this.ask();
    const { track, car } = this, { accounts, me } = net.online, t = T.times;
    return [
      el('header.bar', {}, el('h1', {}, t.title), el('p', {}, t.note)),
      el('section.sheet.left', {},
        el('div.choices', {},
          choice('track', t.track, T.tracks[track][0], (dir) => this.look(turn(TRACKS.map((x) => x.id), track, dir), car)),
          ...(accounts ? [choice('car', t.car, car ? carById(car).name : t.any, (dir) => this.look(track, turn([null, ...CARS.map((c) => c.id)], car, dir)))] : [])),
        ...this.table(),
        ...(accounts && !me?.nickname ? [el('p.why', {}, me ? t.nameless : t.guest)] : [])),
      this.hints(true),
    ];
  }
}

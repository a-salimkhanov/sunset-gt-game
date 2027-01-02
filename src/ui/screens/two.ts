import type { CareerState } from '../../career/state';
import { T, money, number } from '../../i18n';
import { cloud } from '../../net';
import { el } from '../dom';
import { Screen, type Front } from '../front';
import { button } from '../kit';

/** This browser and the cloud have a career each, and they are not the same one. Nothing is sent until the player has chosen. */
export class TwoScreen extends Screen {
  constructor(front: Front) {
    super(front, 'dialog');
  }

  render(): (Node | string)[] {
    const t = T.account.two, q = cloud.question;
    if (!q) return [];
    const career = (which: 'own' | 'cloud', title: string, c: CareerState, saved: string | null): HTMLElement => {
      const line = (label: string, value: string): HTMLElement => el('div', {}, el('dt', {}, label), el('dd', {}, value));
      return el(
        'div.career', {},
        el('h3', {}, title),
        el('dl', {}, line(T.day, number(c.day)), line(t.money, money(c.credits)), line(t.cars, number(c.cars.length)), line(t.wins, number(c.stats.wins)), line(t.saved, saved ? T.account.when(new Date(saved)) : t.unknown)),
        button(which, t.pick, () => void this.choose(which)),
      );
    };
    return [
      el(
        'section.sheet.ask.two', { role: 'alertdialog' },
        el('h2', {}, t.title),
        el('p', {}, t.text),
        el('div.careers', {}, career('own', t.here, q.own, q.ownSaved), career('cloud', t.there, q.cloud, q.cloudSaved)),
        el('div.row', {}, button('later', t.later, () => this.back(), 'plain')),
      ),
    ];
  }

  private async choose(which: 'own' | 'cloud'): Promise<void> {
    const done = await cloud.choose(which);
    // The screen closes by itself when the question is settled.
    this.front.say(done ? T.account.two.kept : T.settings.importFailed);
  }

  override back(): void {
    cloud.later();
    super.back();
  }
}

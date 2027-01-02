import { onSave } from '../core/storage';
import { T } from '../i18n';
import { cloud, online } from '../net';
import { RETURNS } from '../net/types';
import type { Front } from './front';
import { AccountScreen } from './screens/account';
import { SettingsScreen } from './screens/settings';
import { TitleScreen } from './screens/title';
import { TownScreen } from './screens/town';
import { TwoScreen } from './screens/two';

/** Coming back to the page asks the server what is new, but not more often than this, ms. */
const LOOK = 20_000;

/** Ties the menus to the server, if there is one. Nobody waits for it: the game is playable before the first answer. */
export function goOnline(front: Front): void {
  // Back from Google. The address is tidied up at once, or the next reload would say it again.
  const back = (Object.keys(RETURNS) as (keyof typeof RETURNS)[]).find((how) => RETURNS[how] === location.hash);
  if (back) history.replaceState(null, '', location.pathname + location.search);

  cloud.host = {
    busy: () => !!front.app.ctx,
    taken(career) {
      if (career) {
        front.reload();
        const { career: now, app } = front;
        if (now?.car) void app.showroom.show(now.spec(now.car));
        // Everything below the town shows the career of before.
        if (front.holds(TownScreen)) front.reset(new TitleScreen(front));
        front.say(T.account.taken);
      }
      front.top?.enter();
      front.reread();
    },
    ask: () => (front.holds(TwoScreen) ? front.reread() : front.over(new TwoScreen(front))),
    signedOut: () => online.signedOut(),
  };
  cloud.watch(() => {
    const { top } = front;
    // The other tab has answered, or there is nothing to choose any more.
    if (top instanceof TwoScreen && !cloud.question) front.back();
    else if (top instanceof AccountScreen) top.refresh();
  });
  // The pages themselves are read again by the app.
  online.watch(() => void (online.account || cloud.hear(null, 0)));
  onSave((key, gone) => cloud.changed(key, gone));

  let last = -Infinity, none = false, arrived = back === 'in';
  const look = async (): Promise<void> => {
    if (none || performance.now() - last < LOOK) return;
    last = performance.now();
    const answer = await online.refresh();
    none = answer === false;
    if (!answer) return;
    // Unless he was faster and is somewhere else already.
    if (arrived && online.me && !front.app.ctx && front.top instanceof TitleScreen) {
      front.reset(new TitleScreen(front), new SettingsScreen(front), new AccountScreen(front));
      front.say(T.account.welcome);
    }
    arrived = false;
    void online.sendLaps();
    await cloud.hear(online.account, online.revision);
  };
  window.addEventListener('online', () => {
    last = -Infinity;
    void look();
  });
  window.addEventListener('pagehide', () => cloud.leave());
  document.addEventListener('visibilitychange', () => (document.hidden ? cloud.leave() : void look()));
  if (back === 'failed') front.say(T.account.failed);
  if (back === 'off') front.say(T.account.off);
  void look();
}

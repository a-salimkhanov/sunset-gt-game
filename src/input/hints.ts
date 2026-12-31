import { T } from '../i18n';
import { keys } from './keys';

/** Texts that name keys, with the keys the player has chosen. Everything that tells somebody what to press comes from here. */
export const hints = {
  /** To whoever does not drive yet. */
  drive: (): string => T.hud.keys(keys.name('throttle'), keys.name('steerLeft'), keys.name('steerRight')),
  /** To whoever gives gas and does not move. */
  stuck: (): string => T.hud.stuck(keys.name('reset')),
  gearboxManual: (): string => T.gearboxManual(keys.name('shiftUp'), keys.name('shiftDown')),
  /** The most important keys, for the way to the grid. */
  short: (): string => {
    const drive = (['throttle', 'steerLeft', 'brake', 'steerRight'] as const).map((b) => keys.name(b));
    return T.helpShort(drive.join('') === 'WASD' ? 'WASD' : drive.join(' '), keys.name('camera'), keys.name('reset'));
  },
  schoolRules: (): string => T.school.rules(keys.name('restart')),
  /** A key and what it does in the replay. The player's own keys do there what their place on the wheel suggests. */
  replay: (): [key: string, what: string][] => {
    const at = [keys.name('handbrake'), '← →', '↑ ↓', keys.name('camera'), `${keys.name('shiftDown')} ${keys.name('shiftUp')}`, keys.name('replay')];
    return T.replay.keys.map((what, i) => [at[i], what]);
  },
};

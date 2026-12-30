import type { GameModule } from '../app/module';
import './audio.css';
import { Bank } from './bank';
import { music } from './music';
import { Orchestra } from './orchestra';
import { output } from './output';

export { music } from './music';

/** Engines, tyres, wind and hits. Reads only CarState and the list of impacts, so a replay sounds by itself. */
export function createAudio(): GameModule {
  const bank = new Bank();
  let orchestra: Orchestra | null = null;
  return {
    name: 'audio',
    onSessionStart({ session }) {
      orchestra?.dispose();
      orchestra = new Orchestra(session, bank);
      music.play('race');
    },
    onFrame(ctx, dt) {
      const { context, mix } = output;
      orchestra?.frame(ctx, dt, context?.state === 'running' ? mix : null, context?.currentTime ?? 0);
    },
    onSessionEnd() {
      orchestra?.dispose();
      orchestra = null;
    },
    onUserGesture: () => output.unlock(),
  };
}

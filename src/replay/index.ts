import type { GameModule } from '../app/module';
import { StateRecorder } from './recorder';

/** Records the last minutes of every session. Playback and its cameras come later. */
export function createReplay(): GameModule & { recorder: StateRecorder | null } {
  return {
    name: 'replay',
    recorder: null,
    onSessionStart({ session }) {
      this.recorder = new StateRecorder(session.participants.length, 600);
    },
    onStep({ session }) {
      this.recorder?.record(session.world.tick, (i, out, offset) => session.participants[i].car.writeState(out, offset));
    },
  };
}

import type { GameModule } from '../app/module';
import { cloud } from '.';

/** What came from the cloud during a drive waits for its end. */
export const createOnline = (): GameModule => ({
  name: 'online',
  // Not at once: the session is still on its way out, or the next one is on its way in.
  onSessionEnd: () => void setTimeout(() => cloud.settle()),
});

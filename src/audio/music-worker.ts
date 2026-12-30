import { perform } from './band';
import { compose, type Tune } from './score';

/** Half a second of work for every section of 15-20 seconds, away from the frames of the game. */
export interface Request {
  id: number;
  tune: Tune;
  index: number;
  /** Seconds from the start of the tune. */
  start: number;
}
export interface Played {
  id: number;
  channels: [Float32Array, Float32Array];
  seconds: number;
  last: boolean;
}

const scope = globalThis as unknown as { onmessage: (e: MessageEvent<Request>) => void; postMessage(m: Played, t: Transferable[]): void };
scope.onmessage = ({ data: { id, tune, index, start } }) => {
  const section = compose(tune, index), channels = perform(tune, section, start);
  scope.postMessage({ id, channels, seconds: section.seconds, last: section.last }, channels.map((c) => c.buffer));
};

import { roadTest } from '../career/measure';
import type { CarSpec } from '../sim/spec';

// Sends every figure as soon as it is measured, then a last message without figures.
self.onmessage = (e: MessageEvent<{ id: number; spec: CarSpec }>) => {
  for (const part of roadTest(e.data.spec)) postMessage({ id: e.data.id, part });
  postMessage({ id: e.data.id, part: null });
};

import { LOOP_RATE, engineLoop, layerSpeeds } from './engine-synth';
import { HIT_NAMES, LOOP_NAMES, RATE, renderHit, renderLoop, tunnelImpulse } from './samples';
import { VOICES, voiceOf } from './voices';

export type Order = { kind: 'effects' } | /** Echo of the tunnel; must match the rate of the context. */ { kind: 'room'; rate: number } | { kind: 'engine'; model: string; idle: number; limiter: number };
export interface Rendered {
  key: string;
  rate: number;
  /** One or two channels. */
  channels: Float32Array[];
  /** Engine speed of an engine loop. */
  rpm?: number;
}
/** `key` names the order, `done` closes it. */
export type Delivery = { order: string; items: Rendered[] };

export const orderKey = (o: Order): string => (o.kind === 'effects' ? 'effects' : o.kind === 'room' ? `room:${o.rate}` : `${o.model}:${o.idle}:${o.limiter}`);

export function fulfil(o: Order): Rendered[] {
  if (o.kind === 'effects')
    return [
      ...LOOP_NAMES.map((n) => ({ key: n, rate: RATE, channels: [renderLoop(n)] })),
      ...HIT_NAMES.map((n) => ({ key: n, rate: RATE, channels: [renderHit(n)] })),
    ];
  if (o.kind === 'room') return [{ key: 'tunnel', rate: o.rate, channels: [tunnelImpulse(o.rate, 0), tunnelImpulse(o.rate, 1)] }];
  const voice = voiceOf(o.model), seed = 40 + Object.keys(VOICES).indexOf(o.model.replace(/\.glb$/, '')) * 101;
  return ([1, 0] as const).flatMap((load) =>
    layerSpeeds(o.idle, o.limiter).map((want, i) => {
      const { samples, rpm } = engineLoop(voice, want, load, seed);
      return { key: `${load ? 'open' : 'shut'}${i}`, rate: LOOP_RATE, channels: [samples], rpm };
    }),
  );
}

import { fulfil, orderKey, type Delivery, type Order } from './render';

/** Synthesis takes about a quarter of a second per car: here it never costs a frame. */
const scope = globalThis as unknown as { onmessage: (e: MessageEvent<Order>) => void; postMessage(m: Delivery, t: Transferable[]): void };
scope.onmessage = ({ data }) => {
  const items = fulfil(data);
  scope.postMessage({ order: orderKey(data), items }, items.flatMap((r) => r.channels.map((c) => c.buffer)));
};

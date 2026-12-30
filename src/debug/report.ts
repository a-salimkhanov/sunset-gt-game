import { CARS } from '../data/cars';
import { bench } from '../sim/bench';
import { lapReport } from './lap';

/** `npm run report` prints everything; `npm run report -- trace <car>` prints a lap trace. */
export function report(args: string[]): string {
  if (args[0] === 'trace') return lapReport((s) => console.log(s), args[1]);
  const rows = ['car      layout  0-100   1/4 mi   top     100-0    lat g'];
  for (const c of CARS) {
    const b = bench(c);
    rows.push(
      `${c.id.padEnd(8)} ${c.layout}    ${b.zeroTo100.toFixed(2)}s   ${b.quarterMile.toFixed(2)}s   ${b.topSpeedKmh.toFixed(0)}km/h  ${b.brake100.toFixed(1)}m   ${b.lateralG.toFixed(3)}`,
    );
  }
  return `${rows.join('\n')}\n\n${lapReport()}`;
}

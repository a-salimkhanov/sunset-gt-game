import { PerspectiveCamera, Scene } from 'three';
import { beforeAll, beforeEach } from 'vitest';
import type { SessionContext } from '../../src/app/module';
import { dressed } from '../../src/career/tune';
import { Autopilot } from '../../src/ai/autopilot';
import { S } from '../../src/core/carstate';
import { carById } from '../../src/data/cars';
import { trackById } from '../../src/data/tracks';
import { FakeOnline, driveLap } from '../../src/debug/online';
import { Session } from '../../src/game/session';
import { shelf } from '../../src/ghost';
import { Ghosts } from '../../src/ghost/module';
import { net } from '../../src/ghost/net';
import type { CarSpec } from '../../src/sim/spec';
import { makeFrame } from '../../src/track/track';
import { KeyboardBot, lineOf } from '../helpers';
import { seen } from './view';

export const ID = 'neon-bay', line = lineOf(ID), { track } = line;
export const specOf = (id: string): CarSpec => dressed(carById(id), trackById(ID));
export const settle = (ms = 0): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** What the app does with the module, without a picture: a test that uses it puts `./view` in the place of the real one. */
export class Game {
  readonly ghosts = new Ghosts();
  readonly said: string[] = [];
  readonly laps: number[] = [];
  ctx!: SessionContext;

  constructor() {
    this.ghosts.say = (text) => this.said.push(text);
  }

  async start(spec: CarSpec, skill = 0.72, rivals = 0): Promise<void> {
    if (this.ctx) this.ghosts.onSessionEnd();
    const field = Array.from({ length: rivals }, (_, grid) => ({ spec, driver: new Autopilot(line, spec), grid }));
    const session = new Session(track, line, [{ spec, driver: new KeyboardBot(spec, skill, 12, 1, line), grid: rivals }, ...field], rivals ? { laps: 3, countdown: 3 } : undefined);
    this.ctx = { session, track, scene: new Scene(), camera: new PerspectiveCamera(), focus: session.participants[0], view: 'chase', covered: false, playback: null } as unknown as SessionContext;
    this.ghosts.onSessionStart(this.ctx);
    await settle(20);
  }

  step(): void {
    const { ctx, ghosts } = this;
    ctx.session.step();
    ghosts.onStep(ctx);
    if (!ctx.focus.lapEvent) return;
    this.laps.push(ctx.focus.lapEvent.time);
    ghosts.onLap(ctx, ctx.focus.lapEvent);
  }

  /** Drives until the line has been crossed `times` more, and a few steps on. Draws at the end. */
  async cross(times = 1): Promise<void> {
    const { laps } = this.ctx.focus;
    for (let n = 0, was = laps.current; n < times; was = laps.current) {
      this.step();
      if (laps.running && laps.current < was) n++;
      else if (laps.running && was === 0) n++;
    }
    for (let i = 0; i < 5; i++) this.step();
    await settle(5);
    this.draw();
  }

  draw(alpha = 1): void {
    this.ctx.session.blend(alpha);
    this.ghosts.onFrame(this.ctx, 1 / 60);
  }
}

/** How far round the track the ghost was drawn, m. */
export const ghostAt = (): number => {
  const f = makeFrame();
  track.project(seen.state![S.x], seen.state![S.z], NaN, f);
  return f.s;
};
export const kept = async (car: string): Promise<number | undefined> => (await shelf.best(ID, car))?.ms;

/** A server that is made anew for every test, and a lap nobody on keys can beat. */
export let fake: FakeOnline;
export let swift: Awaited<ReturnType<typeof driveLap>>;
beforeAll(async () => void (swift = await driveLap(line, specOf('piko'))));
beforeEach(() => {
  Object.assign(shelf, { store: null });
  Object.assign(seen, { car: '', paint: '', state: null });
  fake = new FakeOnline();
  net.online = fake;
  fake.become(null);
});

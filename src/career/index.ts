import type { GameModule, SessionContext } from '../app/module';
import type { Action } from '../input/devices';
import type { SimEvent } from '../sim/types';

/** What a career session does besides driving: a race with a prize, or a licence test. */
export interface Job {
  /** False: laps driven here are not kept as records. */
  readonly records?: boolean;
  /** What its result is booked on. Without it the save may change under the drive, from another tab. */
  readonly needs?: 'career' | 'car';
  onStep(ctx: SessionContext, events: readonly SimEvent[]): void;
  onFrame(ctx: SessionContext, dt: number): void;
  onAction(ctx: SessionContext, action: Action): boolean;
  onEnd?(ctx: SessionContext): void;
  /** The player has changed the language while driving. */
  onLanguage?(ctx: SessionContext): void;
}

export interface CareerModule extends GameModule {
  /** Set after the session has started; free practice has none. */
  job: Job | null;
}

/** Passes the hooks of the session to the race or test that runs in it. */
export const createCareer = (): CareerModule => ({
  name: 'career',
  job: null,
  onStep(ctx, events) {
    this.job?.onStep(ctx, events);
  },
  onFrame(ctx, dt) {
    this.job?.onFrame(ctx, dt);
  },
  onAction(ctx, action) {
    return this.job?.onAction(ctx, action) ?? false;
  },
  onSessionEnd(ctx) {
    this.job?.onEnd?.(ctx);
    this.job = null;
  },
});

import type { PerspectiveCamera, Scene } from 'three';
import type { LapEvent } from '../game/laps';
import type { Participant, Session } from '../game/session';
import type { Action } from '../input/devices';
import type { SimEvent } from '../sim/types';
import type { WorldView } from '../render/world';
import type { Track } from '../track/track';

/** What a feature module can see while a session runs. */
export interface SessionContext {
  session: Session;
  track: Track;
  scene: Scene;
  camera: PerspectiveCamera;
  world: WorldView;
  /** The car the camera follows. */
  focus: Participant;
  /** 'chase' or 'hood': audio and effects may differ inside the car. */
  view: string;
  /** A menu lies over the session: pause, results, a verdict. */
  covered: boolean;
  /**
   * Set by a module to take over from the simulation, e.g. to show a replay. While it
   * is set the session stands still and this function must fill every participant's
   * `state` for the frame. Set it back to null to return to the live session.
   */
  playback: ((dt: number) => void) | null;
}

/**
 * A self-contained feature (audio, tyre smoke, replay recorder...). The app calls
 * the hooks; a module never calls the app. Register it in src/app/modules.ts.
 */
export interface GameModule {
  readonly name: string;
  onSessionStart?(ctx: SessionContext): void;
  /** After every simulation step; `events` are the events of that step only. */
  onStep?(ctx: SessionContext, events: readonly SimEvent[]): void;
  /** After `onStep` of the step in which the player has completed a lap that may be a record. The `lapEvent` of others says nothing of that. */
  onLap?(ctx: SessionContext, lap: LapEvent): void;
  /** Before every rendered frame; participants' `state` is already interpolated. */
  onFrame?(ctx: SessionContext, dt: number): void;
  /** A key or button. Return true to keep it from the app and the modules after this one. */
  onAction?(ctx: SessionContext, action: Action): boolean;
  onSessionEnd?(ctx: SessionContext): void;
  /** Called from a user gesture: the place to resume an AudioContext. */
  onUserGesture?(): void;
}

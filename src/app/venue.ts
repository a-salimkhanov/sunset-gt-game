import type { WebGLRenderer } from 'three';
import { Quality } from '../render/quality';
import { buildWorld, type WorldView } from '../render/world';
import { RacingLine } from '../track/line';
import { Track } from '../track/track';
import type { TrackData } from '../track/types';

/** A place to drive: the track, its racing line and the world around it, each made when it is first asked for. */
export class Venue {
  readonly id: string;
  private road: Track | null = null;
  private ideal: RacingLine | null = null;
  private around: WorldView | null = null;
  /** How many pixels this place can afford. A slow evening in one place says nothing about the other. */
  readonly quality = new Quality();

  constructor(private readonly data: TrackData) {
    this.id = data.id;
  }

  get track(): Track {
    return (this.road ??= new Track(this.data));
  }

  get line(): RacingLine {
    return (this.ideal ??= new RacingLine(this.track));
  }

  /** Whether the world is there already. Building it stops the page for a second or two. */
  get built(): boolean {
    return this.around !== null;
  }

  world(renderer: WebGLRenderer): WorldView {
    return (this.around ??= buildWorld(this.track, this.line, renderer));
  }
}

import type { GameModule, SessionContext } from '../app/module';
import { S } from '../core/carstate';
import { makeRng, saturate } from '../core/math';
import { now } from '../replay/now';
import { Surface, makeGroundSample } from '../sim/types';
import { Tap, dustRate, footOf, markOf, slideOf, smokeRate, sparksOf, surfaceOf } from './emit';
import { GravelRoad, type Foot } from './gravel';
import { Puffs, type Puff } from './puffs';
import { Skids, skidMaterial } from './skids';
import { Sparks } from './sparks';

/** Cars farther from the camera than this make no smoke, dust or sparks, m. */
const FAR = 260;

/** Everything one session leaves on the road and in the air. */
class Effects {
  private readonly puffs: Puffs;
  private readonly sparks = new Sparks();
  private readonly rubber = skidMaterial();
  /** Marks of the live session, and those a replay draws again from nothing. */
  private readonly live = new Skids(this.rubber);
  private readonly shown = new Skids(this.rubber);
  private readonly taps: { smoke: Tap; dust: Tap }[];
  private readonly ground = makeGroundSample();
  private readonly foot = { x: 0, y: 0, z: 0 };
  /** Null on the tracks where every road is paved. */
  private readonly gravel: GravelRoad | null;
  private readonly step: Foot;
  private readonly rng = makeRng(4);
  private readonly puff: Puff = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, size: 1, grown: 1, r: 1, g: 1, b: 1, alpha: 1, sun: 1 };

  constructor(private readonly ctx: SessionContext) {
    this.puffs = new Puffs(ctx.world.sunDir);
    this.taps = ctx.session.participants.flatMap(() => [0, 1, 2, 3].map(() => ({ smoke: new Tap(), dust: new Tap() })));
    ctx.scene.add(this.live.mesh, this.shown.mesh, this.puffs.mesh, this.sparks.mesh);
    this.gravel = ctx.track.data.road === 'gravel' ? new GravelRoad(ctx) : null;
    const { state, car: { spec } } = ctx.focus;
    this.step = { car: 0, wheel: 0, state, spec, slide: 0, surface: 0, x: 0, y: 0, z: 0, ground: this.ground };
  }

  frame(): void {
    const { ctx, puffs, sparks, live, shown } = this, replay = ctx.playback !== null, marks = replay ? shown : live;
    if (now.cut) {
      puffs.clear();
      sparks.clear();
      shown.clear();
      live.lift();
    }
    live.mesh.visible = !replay;
    shown.mesh.visible = replay;
    const dt = Math.min(now.dt, 0.1);
    puffs.update(dt);
    sparks.update(dt);
    this.gravel?.begin(dt, replay, now.cut);
    if (dt <= 0) return;
    const { x, y, z } = ctx.camera.position;
    ctx.session.participants.forEach((p, i) => {
      const { state } = p, near = Math.hypot(state[S.x] - x, state[S.y] - y, state[S.z] - z) < FAR;
      // Rivals share the pool: each of them gets less, so the car in view never runs dry.
      this.wheels(i, state, p.car.spec, marks, near ? (p === ctx.focus ? 1 : 0.5) : 0, dt, p.car.ground.s);
      if (this.gravel) this.loose(this.gravel, i, state, p.car.spec, dt, p.car.ground.s, replay);
    });
    // Straw, earth and wood stand along a dirt road: only metal throws sparks.
    for (const hit of now.impacts) if (hit.with === 'car' || (hit.with === 'barrier' && !this.gravel)) this.splinter(hit.x, hit.y, hit.z, hit.speed, ctx.session.participants[hit.car].state);
  }

  private wheels(car: number, state: Float32Array, spec: Parameters<typeof footOf>[1], marks: Skids, share: number, dt: number, s: number): void {
    const { ctx, ground, foot, rng, puffs, puff } = this, speed = state[S.speed];
    for (let w = 0; w < 4; w++) {
      const slide = slideOf(state, w), surface = surfaceOf(state, w), key = car * 4 + w;
      const dark = markOf(slide, surface) * (surface === Surface.Grass ? saturate(Math.abs(speed) / 3) : 1);
      const smoke = this.taps[key].smoke.take(smokeRate(slide, surface) * share, dt);
      const dust = this.gravel ? 0 : this.taps[key].dust.take(dustRate(slide, surface, speed) * share, dt);
      if (dark <= 0 && !smoke && !dust) {
        marks.draw(key, 0, 0, 0, ground.normal, 0, 0, false);
        continue;
      }
      footOf(state, spec, w, foot);
      ctx.track.sample(foot.x, foot.z, s, ground);
      marks.draw(key, foot.x, ground.height, foot.z, ground.normal, spec.wheel.width * 0.85, dark, surface === Surface.Grass);
      if (!smoke && !dust) continue;
      const light = ctx.world.lightAt(ground.s), sun = ctx.world.sunAt(foot.x, ground.height + 0.6, foot.z, ground.s);
      // At night smoke is as bright as the lamp it drifts under.
      const [lr, lg, lb] = ctx.world.lampsAt?.(foot.x, ground.height + 0.8, foot.z) ?? [light, light, light];
      for (let n = smoke + dust; n > 0; n--) {
        const earth = n <= dust, k = rng();
        puff.x = foot.x + (rng() - 0.5) * 0.3;
        puff.z = foot.z + (rng() - 0.5) * 0.3;
        // Thrown back by the tread, dragged along by the car.
        const drag = earth ? 0.32 : 0.22;
        puff.vx = state[S.vx] * drag + (rng() - 0.5) * 1.6;
        puff.vz = state[S.vz] * drag + (rng() - 0.5) * 1.6;
        puff.vy = (earth ? 0.9 : 0.5) + rng() * 0.9;
        puff.life = earth ? 0.8 + k * 0.7 : 1 + k * 0.9;
        puff.size = 0.22 + 0.12 * rng();
        puff.grown = earth ? 1.1 + k * 0.8 : 1.1 + k * 0.85;
        puff.y = ground.height + puff.size * 0.7;
        // Sky from above, lamps in the tunnel; the shader adds the sun.
        if (earth) [puff.r, puff.g, puff.b] = [0.2 * lr, 0.145 * lg, 0.1 * lb];
        else [puff.r, puff.g, puff.b] = [0.42 * lr, 0.38 * lg, 0.42 * lb];
        puff.alpha = earth ? 0.42 : 0.42 + 0.32 * slide;
        puff.sun = sun * (earth ? 0.42 : 0.8);
        puffs.add(puff, k);
      }
    }
  }

  /** The same wheels on a dirt track: its road answers for everything but smoke and rubber. */
  private loose(gravel: GravelRoad, car: number, state: Float32Array, spec: Foot['spec'], dt: number, s: number, replay: boolean): void {
    const { ctx, ground, step } = this;
    for (let w = 0; w < 4; w++) {
      Object.assign(step, { car, wheel: w, state, spec, slide: slideOf(state, w), surface: surfaceOf(state, w) });
      footOf(state, spec, w, step);
      ctx.track.sample(step.x, step.z, s, ground);
      step.y = ground.height;
      gravel.wheel(step, dt, replay);
    }
  }

  private splinter(x: number, y: number, z: number, speed: number, state: Float32Array): void {
    const { rng } = this;
    // The contact is reported at half height of the body; sparks fly where the rail is.
    for (let n = sparksOf(speed, state[S.speed]); n > 0; n--)
      this.sparks.add(
        x, y + rng() * 0.25, z,
        state[S.vx] * (0.45 + 0.5 * rng()) + (rng() - 0.5) * 5, 0.6 + rng() * 3.4, state[S.vz] * (0.45 + 0.5 * rng()) + (rng() - 0.5) * 5,
        0.25 + rng() * 0.5,
      );
  }

  dispose(): void {
    const all = [this.live, this.shown, this.puffs, this.sparks];
    this.ctx.scene.remove(...all.map((e) => e.mesh));
    all.forEach((e) => e.dispose());
    this.rubber.dispose();
    this.gravel?.dispose();
  }
}

/** Tyre smoke, marks, dust and sparks. Reads only CarState and the contacts of the frame, so it works in replays. */
export function createFx(): GameModule {
  let effects: Effects | null = null;
  return {
    name: 'fx',
    onSessionStart(ctx) {
      effects?.dispose();
      effects = new Effects(ctx);
    },
    onFrame: () => effects?.frame(),
    onSessionEnd() {
      effects?.dispose();
      effects = null;
    },
  };
}

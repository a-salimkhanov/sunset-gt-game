import { ACESFilmicToneMapping, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { Autopilot } from '../ai/autopilot';
import { CameraRig } from '../camera/rig';
import { S } from '../core/carstate';
import type { Driver } from '../core/driver';
import { load, save } from '../core/storage';
import { CARS, carById } from '../data/cars';
import { trackById } from '../data/tracks';
import type { RaceRules } from '../game/race';
import { Session, type Entry } from '../game/session';
import { Devices, type Action } from '../input/devices';
import { PlayerDriver } from '../input/player';
import { CarView, loadCarModel } from '../render/cars';
import { LOOKS, createPost, type Look, type PostPipeline } from '../render/post';
import { Showroom } from '../render/showroom';
import { buildWorld, type WorldView } from '../render/world';
import type { CarSpec } from '../sim/spec';
import { RacingLine } from '../track/line';
import { Track } from '../track/track';
import { Hud } from '../ui/hud';
import { SelectScreen } from '../ui/select';
import { T } from '../ui/strings';
import type { GameModule, SessionContext } from './module';
import { createModules } from './modules';

interface Settings {
  car: string;
  automatic: boolean;
  tractionControl: number;
  look: Look;
}

/** Wires everything together: renderer, screens, session, modules and the frame loop. */
export class App {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(55, 16 / 9, 0.12, 4000);
  readonly rig = new CameraRig(this.camera);
  readonly devices = new Devices(window);
  readonly track: Track;
  readonly line: RacingLine;
  readonly world: WorldView;
  readonly showroom: Showroom;
  readonly hud = new Hud();
  readonly select: SelectScreen;
  readonly modules: GameModule[] = createModules();
  post: PostPipeline;
  settings: Settings = { car: CARS[0].id, automatic: true, tractionControl: 0, look: LOOKS[0], ...load<Partial<Settings>>('settings', {}) };

  ctx: SessionContext | null = null;
  private views: CarView[] = [];
  private player: PlayerDriver | null = null;
  private readonly focus = new Vector3();
  private last = 0;
  /** Stops the frame loop while the debug hook steps the game by hand. */
  paused = false;
  private fixedSize = false;

  constructor(canvas: HTMLCanvasElement, private readonly ui: HTMLElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    if (!LOOKS.includes(this.settings.look)) this.settings.look = LOOKS[0];
    this.post = createPost(this.renderer, this.settings.look);

    this.track = new Track(trackById('amber-pass'));
    this.line = new RacingLine(this.track);
    this.world = buildWorld(this.scene, this.track, this.line, this.renderer);
    this.showroom = new Showroom(this.world);
    this.select = new SelectScreen(CARS, (c) => this.bestLap(c), (c) => void this.showroom.show(c), (c) => void this.start(c));

    this.devices.onAction((a) => this.onAction(a));
    const gesture = (): void => this.modules.forEach((m) => m.onUserGesture?.());
    window.addEventListener('pointerdown', gesture);
    window.addEventListener('keydown', gesture);
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  async init(): Promise<void> {
    this.select.pick(Math.max(0, CARS.findIndex((c) => c.id === this.settings.car)));
    await Promise.all(CARS.map(loadCarModel));
    this.openMenu();
    this.renderer.setAnimationLoop((now: number) => {
      const dt = this.last ? (now - this.last) / 1000 : 0;
      this.last = now;
      if (this.paused) return;
      this.frame(Math.min(dt, 0.1));
    });
  }

  private bestKey(spec: CarSpec): string {
    return `best.${this.track.data.id}.${spec.id}`;
  }

  bestLap(spec: CarSpec): number | null {
    return load<number | null>(this.bestKey(spec), null);
  }

  // ------------------------------------------------------------------ screens

  openMenu(): void {
    this.endSession();
    this.select.render();
    this.ui.replaceChildren(this.select.root);
  }

  /** Starts a session with the player as participant 0, last on the grid behind `rivals`. With `rules` it is a race. */
  async start(spec: CarSpec, driver?: Driver | 'autopilot', rivals: Entry[] = [], rules?: RaceRules): Promise<SessionContext> {
    const models = await Promise.all([spec, ...rivals.map((r) => r.spec)].map(loadCarModel));
    this.endSession();
    this.settings.car = spec.id;
    save('settings', this.settings);

    this.player = new PlayerDriver(this.devices.raw);
    const who = driver === 'autopilot' ? new Autopilot(this.line, spec) : (driver ?? this.player);
    const session = new Session(this.track, this.line, [
      { spec, driver: who, assists: { automatic: this.settings.automatic, tractionControl: this.settings.tractionControl }, bestLap: this.bestLap(spec), grid: rivals.length },
      ...rivals.map((r, i) => ({ grid: i, ...r })),
    ], rules);
    this.views = session.participants.map((p) => {
      const view = new CarView(p.entry.spec, models[p.index], this.world.environment, p.entry.paint);
      this.scene.add(view.root);
      return view;
    });
    const focus = session.participants[0];
    this.ctx = { session, track: this.track, scene: this.scene, camera: this.camera, world: this.world, focus, view: this.rig.view, playback: null };
    this.hud.attach(session, focus);
    this.ui.replaceChildren(this.hud.root);
    this.rig.cut();
    for (const m of this.modules) m.onSessionStart?.(this.ctx);
    return this.ctx;
  }

  private endSession(): void {
    if (!this.ctx) return;
    for (const m of this.modules) m.onSessionEnd?.(this.ctx);
    for (const v of this.views) {
      this.scene.remove(v.root);
      v.dispose();
    }
    this.views = [];
    this.ctx = null;
    this.player = null;
  }

  private onAction(a: Action): void {
    const { ctx } = this;
    if (a === 'look') {
      this.setLook(LOOKS[(LOOKS.indexOf(this.settings.look) + 1) % LOOKS.length]);
      return;
    }
    if (!ctx) {
      if (a === 'left') this.select.move(-1);
      else if (a === 'right') this.select.move(1);
      else if (a === 'confirm') this.select.start();
      return;
    }
    if (this.modules.some((m) => m.onAction?.(ctx, a))) return;
    const { focus, session } = ctx;
    const { assists } = focus.car;
    switch (a) {
      case 'camera':
        ctx.view = this.rig.cycle();
        break;
      case 'reset':
        session.recover(focus.index);
        this.player?.reset();
        this.rig.cut();
        break;
      case 'restart':
        session.toGrid(focus.index);
        this.player?.reset();
        this.rig.cut();
        break;
      case 'menu':
        this.openMenu();
        break;
      case 'shiftUp':
        this.player?.shift(1);
        break;
      case 'shiftDown':
        this.player?.shift(-1);
        break;
      case 'gearbox':
        assists.automatic = this.settings.automatic = !assists.automatic;
        save('settings', this.settings);
        this.hud.say(assists.automatic ? T.gearboxAuto : T.gearboxManual);
        break;
      case 'traction':
        assists.tractionControl = this.settings.tractionControl = assists.tractionControl > 0 ? 0 : 1;
        save('settings', this.settings);
        this.hud.say(assists.tractionControl > 0 ? T.tcOn : T.tcOff);
        break;
    }
  }

  // ------------------------------------------------------------------ frame

  /** One rendered frame that covers `dt` seconds. The debug hook calls it directly. */
  frame(dt: number): void {
    this.devices.poll();
    const { ctx } = this;
    if (!ctx) {
      this.showroom.update(dt);
      this.post.render(this.showroom.scene, this.showroom.camera);
      return;
    }
    if (ctx.playback) ctx.playback(dt);
    else ctx.session.advance(dt, this.afterStep);
    this.present(dt);
  }

  /** Module and lap bookkeeping after one simulation step. */
  readonly afterStep = (): void => {
    const { ctx } = this;
    if (!ctx) return;
    for (const m of this.modules) m.onStep?.(ctx, ctx.session.events);
    const lap = ctx.focus.lapEvent;
    if (lap && ctx.focus.entry.driver === this.player) {
      if (lap.best) {
        save(this.bestKey(ctx.focus.car.spec), lap.time);
        this.hud.say(T.newBest, 3.5);
      }
    }
  };

  /** Draws the current interpolated state without advancing the simulation. */
  present(dt: number): void {
    const { ctx } = this;
    if (!ctx) return;
    const { focus, session } = ctx;
    session.participants.forEach((p, i) => {
      const s = p.car.ground.s;
      this.views[i].apply(p.state);
      this.views[i].setLight(this.world.lightAt(s), this.world.sunAt(p.state[S.x], p.state[S.y] + 0.4, p.state[S.z], s));
    });
    this.rig.update(focus.state, focus.car.spec, dt);
    this.focus.set(focus.state[S.x], focus.state[S.y], focus.state[S.z]);
    this.world.update(this.focus, this.camera, dt);
    for (const m of this.modules) m.onFrame?.(ctx, dt);
    this.hud.update(focus, dt);
    this.post.render(this.scene, this.camera);
  }

  setLook(look: Look): void {
    if (look === this.settings.look) return;
    this.settings.look = look;
    save('settings', this.settings);
    this.post.dispose();
    this.post = createPost(this.renderer, look);
    this.resize();
  }

  /** Pins the canvas to an exact pixel size (debug hook), or follows the window again. */
  setFixedSize(width?: number, height?: number): void {
    this.fixedSize = false;
    if (width && height) this.resize(width, height, 1);
    else this.resize();
    this.fixedSize = !!width;
  }

  private resize(w = window.innerWidth, h = window.innerHeight, ratio = Math.min(window.devicePixelRatio, 1.25)): void {
    if (this.fixedSize) return;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, true);
    this.post.setSize(w, h, ratio);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.showroom.setAspect(w / h);
  }

  carSpec(id: string): CarSpec {
    return carById(id);
  }
}

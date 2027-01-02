import { ACESFilmicToneMapping, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three';
import { Autopilot } from '../ai/autopilot';
import { music } from '../audio/music';
import { CameraRig } from '../camera/rig';
import type { CareerModule } from '../career';
import { CAREER_KEY } from '../career/career';
import { S } from '../core/carstate';
import type { Driver } from '../core/driver';
import { load, save } from '../core/storage';
import { CARS, carById } from '../data/cars';
import { TRACKS } from '../data/tracks';
import type { RaceRules } from '../game/race';
import { Session, type Entry } from '../game/session';
import type { Ghosts } from '../ghost/module';
import { net } from '../ghost/net';
import { LANG_KEY, T, onLanguage, preferred, speak } from '../i18n';
import { Devices, type Action } from '../input/devices';
import { hints } from '../input/hints';
import { PlayerDriver } from '../input/player';
import { STEER_BY, TOUCH, TouchWheel, type SteerBy } from '../input/touch';
import { CarView, loadCarModel } from '../render/cars';
import { LOOKS, createPost, type Look, type PostPipeline } from '../render/post';
import { SHARPNESS, type Quality, type Sharpness } from '../render/quality';
import { Showroom } from '../render/showroom';
import type { WorldView } from '../render/world';
import { now } from '../replay/now';
import type { CarSpec } from '../sim/spec';
import type { RacingLine } from '../track/line';
import { makeFrame, type Track } from '../track/track';
import { el } from '../ui/dom';
import { Front } from '../ui/front';
import { Hud } from '../ui/hud';
import { goOnline } from '../ui/online';
import { TitleScreen } from '../ui/screens/title';
import { TouchBar } from '../ui/touchbar';
import type { GameModule, SessionContext } from './module';
import { createModules } from './modules';
import { Venue } from './venue';

export interface Settings {
  /** Car of the quick race and the free drive. */
  car: string;
  automatic: boolean;
  tractionControl: number;
  look: Look;
  /** Resolution of the modern look. */
  sharpness: Sharpness;
  /** What steers on a phone. */
  steerBy: SteerBy;
}

/** How long the loading card waits for pictures that are still being painted, ms. On a busy machine they come into view later. */
const PATIENCE = 800;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** Wires everything together: renderer, screens, session, modules and the frame loop. */
export class App {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(55, 16 / 9, 0.12, 4000);
  readonly rig = new CameraRig(this.camera);
  readonly devices = new Devices(window);
  readonly showroom: Showroom;
  readonly hud = new Hud();
  readonly modules: GameModule[] = createModules();
  readonly ghosts = this.modules.find((m) => m.name === 'ghost') as Ghosts;
  readonly front: Front;
  post: PostPipeline;
  settings: Settings = { car: CARS[0].id, automatic: true, tractionControl: 0, look: LOOKS[0], sharpness: SHARPNESS[0], steerBy: STEER_BY[0], ...load<Partial<Settings>>('settings', {}) };

  /** One per track, in the order of TRACKS. The world of a track is built on the first visit and kept. */
  private readonly venues = TRACKS.map((t) => new Venue(t));
  private venue = this.venues[0];
  /** Where the last `goTo` wants to be. */
  private heading = this.venue;

  ctx: SessionContext | null = null;
  private views: CarView[] = [];
  private player: PlayerDriver | null = null;
  /** Buttons on the screen of a phone. */
  private readonly touchBar = TOUCH ? new TouchBar((a) => this.devices.press(a), (which, down) => this.devices.touch?.pedal(which, down)) : null;
  private readonly focus = new Vector3();
  private last = 0;
  /** Stops the frame loop while the debug hook steps the game by hand. */
  paused = false;
  /** The game is paused: the session stands still and modules get frames of 0 s. */
  held = false;
  private fixedSize = false;
  /** The loading card is up: keys pressed now were meant for the screen under it, which has done its job. */
  private loading = false;

  constructor(canvas: HTMLCanvasElement, private readonly ui: HTMLElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    // Reading the compiler's log stops the frame for a few milliseconds per shader.
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    if (!LOOKS.includes(this.settings.look)) this.settings.look = LOOKS[0];
    if (!CARS.some((c) => c.id === this.settings.car)) this.settings.car = CARS[0].id;
    if (!SHARPNESS.includes(this.settings.sharpness)) this.settings.sharpness = SHARPNESS[0];
    if (!STEER_BY.includes(this.settings.steerBy)) this.settings.steerBy = STEER_BY[0];
    if (TOUCH) this.phone(canvas);
    for (const v of this.venues) v.quality.set(this.settings.sharpness);
    this.post = createPost(this.renderer, this.settings.look);

    this.ghosts.say = (text, seconds) => this.hud.say(text, seconds);
    this.world.enter(this.scene);
    this.showroom = new Showroom(this.world);
    this.front = new Front(this, this.modules.find((m) => m.name === 'career') as CareerModule);

    // Whoever plays with keys or a pad does not need the mouse pointer over the road. It returns when the mouse moves.
    const page = document.documentElement.classList;
    this.devices.onAction((a) => {
      page.add('no-pointer');
      this.onAction(a);
    });
    window.addEventListener('pointermove', (e) => {
      if (e.movementX || e.movementY) page.remove('no-pointer');
    });
    const gesture = (): void => this.modules.forEach((m) => m.onUserGesture?.());
    window.addEventListener('pointerdown', gesture);
    window.addEventListener('pointerdown', () => page.remove('no-pointer'));
    window.addEventListener('keydown', gesture);
    window.addEventListener('resize', () => this.resize());
    // The graphics driver was reset. Skies and reflections are painted once at the start and are gone now; the career is saved.
    this.renderer.domElement.addEventListener('webglcontextrestored', () => location.reload());
    // The career went on in another tab: this one must not write its old copy over it.
    window.addEventListener('storage', (e) => {
      if (e.key === LANG_KEY) void speak(preferred()).catch(() => {});
      if (e.key === CAREER_KEY && this.front.reload() && !this.ctx) this.front.reset(new TitleScreen(this.front));
    });
    // Names of the rivals first: the table and the order below read them.
    onLanguage(() => {
      if (this.ctx) this.front.module.job?.onLanguage?.(this.ctx);
      this.hud.relabel();
      this.touchBar?.relabel();
      this.front.reread();
    });
    // The server has answered, or somebody has signed in: pages with a table or a name on them read it again.
    net.online.watch(() => this.front.reread());
    this.resize();
  }

  /** A phone: the screen is the wheel, the game fills it, and it is held on its side. */
  private phone(canvas: HTMLCanvasElement): void {
    const touch = (this.devices.touch = new TouchWheel(window, canvas));
    touch.by = this.hud.touch = this.settings.steerBy;
    document.documentElement.classList.add('touch');
    let asked = false;
    window.addEventListener('pointerup', () => {
      // Both need a finger that has just touched the screen. An iPhone has no full screen for a page; it stays as it is.
      const page = document.documentElement;
      if (!document.fullscreenElement && page.requestFullscreen)
        void page
          .requestFullscreen({ navigationUI: 'hide' })
          .then(() => (screen.orientation as { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
          .catch(() => {});
      // Only a phone without the sense, or an owner who said no, gives the wheel to the finger for good. One that lies on
      // a table steers by the finger until it is picked up.
      if (!asked && touch.by === 'tilt') void touch.listen().then((ok) => ok || touch.felt || touch.by !== 'tilt' || this.steerBy('finger'));
      asked = true;
    });
  }

  /** Hands the wheel to the finger or to the phone's tilt. False if the phone does not tell how it is held: the finger keeps it. */
  async steerBy(by: SteerBy): Promise<boolean> {
    const { touch } = this.devices;
    const ok = by === 'finger' || (!!touch && (await touch.listen()));
    const now = ok ? by : 'finger';
    if (touch) {
      touch.by = this.hud.touch = now;
      touch.release();
    }
    this.change({ steerBy: now });
    return ok;
  }

  /** True while a phone is held upright: the game waits until it is turned. */
  private get upright(): boolean {
    return TOUCH && window.innerHeight > window.innerWidth;
  }

  async init(): Promise<void> {
    await Promise.all(CARS.map(loadCarModel));
    this.hud.root.hidden = true;
    this.ui.replaceChildren(this.hud.root, this.front.root);
    if (this.touchBar) this.ui.append(this.touchBar.root, this.touchBar.pedals, this.touchBar.turn);
    this.front.reset(new TitleScreen(this.front));
    goOnline(this.front);
    this.renderer.setAnimationLoop((now: number) => {
      const dt = this.last ? (now - this.last) / 1000 : 0;
      this.last = now;
      if (this.paused || this.upright) return;
      // Before drawing: a resized canvas is empty until the next frame.
      if (this.ctx && !this.held && this.settings.look === 'modern' && this.quality.frame(dt)) this.resize();
      this.frame(Math.min(dt, 0.1));
    });
  }

  private bestKey(spec: CarSpec, track: string): string {
    return `best.${track}.${spec.id}`;
  }

  /** Best lap of a car, on the current track unless told otherwise. */
  bestLap(spec: CarSpec, track = this.track.data.id): number | null {
    return load<number | null>(this.bestKey(spec, track), null);
  }

  // ------------------------------------------------------------------ track

  get track(): Track {
    return this.venue.track;
  }

  get line(): RacingLine {
    return this.venue.line;
  }

  private get quality(): Quality {
    return this.venue.quality;
  }

  get world(): WorldView {
    return this.venue.world(this.renderer);
  }

  /** Track and racing line of any place, without going there: rivals and maps need no world. */
  venueOf(id: string): Venue {
    const venue = this.venues.find((v) => v.id === id);
    if (!venue) throw new Error(`Unknown track "${id}"`);
    return venue;
  }

  /**
   * Moves the game to another track; the next `start` drives there. The first visit builds its world and shows a
   * loading card for that second. A session that still runs somewhere else ends.
   */
  async goTo(id: string): Promise<void> {
    const venue = (this.heading = this.venueOf(id));
    if (venue === this.venue) return;
    if (venue.built) return this.move(venue);
    const card = el('div.loading', {}, el('strong', {}, T.tracks[id][0]), el('span', {}, T.loading));
    this.ui.append(card);
    this.loading = true;
    try {
      // Lets the card paint first. Not rAF: a background tab never gets one.
      await pause(30);
      await Promise.race([venue.world(this.renderer).complete, pause(PATIENCE)]);
      // Somebody changed his mind in the meantime, or asked twice.
      if (venue !== this.heading || venue === this.venue) return;
      this.move(venue);
      await this.firstPicture();
    } finally {
      this.loading = false;
      card.remove();
    }
  }

  private move(venue: Venue): void {
    if (this.ctx) this.leave();
    this.world.leave(this.scene);
    const { scale } = this.quality;
    this.venue = venue;
    this.world.enter(this.scene);
    if (this.quality.scale !== scale) this.resize();
  }

  /**
   * The first picture of a world takes the graphics card as long as six others, because every texture goes there
   * with it. It is drawn from the grid while the loading card is up, and the race starts without a hitch.
   */
  private async firstPicture(): Promise<void> {
    const { camera, renderer } = this, f = this.track.frameAt(this.track.length - 30, makeFrame());
    camera.position.set(f.x, f.y + 3, f.z);
    camera.lookAt(f.x + f.tx * 50, f.y, f.z + f.tz * 50);
    camera.updateMatrixWorld();
    this.post.prepare(this.scene, camera);
    this.post.render(this.scene, camera);
    const gl = renderer.getContext() as WebGL2RenderingContext, drawn = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!drawn) return;
    gl.flush();
    for (let i = 0; i < 40 && gl.getSyncParameter(drawn, gl.SYNC_STATUS) !== gl.SIGNALED; i++) await pause(8);
    gl.deleteSync(drawn);
  }

  // ------------------------------------------------------------------ screens

  /** Ends the session. The caller shows the menu that comes next. */
  leave(): void {
    for (const v of this.endSession()) v.dispose();
    this.hud.root.hidden = true;
  }

  /**
   * Starts a session with the player as participant 0, last on the grid behind `rivals`. With `rules` it is a
   * race. The menus step aside; `front.unpark()` brings them back.
   */
  async start(spec: CarSpec, driver?: Driver | 'autopilot', rivals: Entry[] = [], rules?: RaceRules): Promise<SessionContext> {
    const models = await Promise.all([spec, ...rivals.map((r) => r.spec)].map(loadCarModel));
    this.front.park();
    const old = this.endSession();
    // Cars of the career have ids of their own; only a free drive is remembered.
    if (CARS.some((c) => c.id === spec.id)) this.change({ car: spec.id });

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
    this.ctx = { session, track: this.track, scene: this.scene, camera: this.camera, world: this.world, focus, view: this.rig.view, covered: false, playback: null };
    this.hud.attach(session, focus);
    this.hud.root.hidden = false;
    this.rig.cut();
    this.quality.rest();
    for (const m of this.modules) m.onSessionStart?.(this.ctx);
    // Smoke, sparks and the far side of the pass: their shaders must not wait for the first puff in a corner.
    this.post.prepare(this.scene, this.camera);
    for (const v of old) v.dispose();
    music.play('race');
    return this.ctx;
  }

  /** Changes settings, in a running session too. */
  change(s: Partial<Settings>): void {
    Object.assign(this.settings, s);
    save('settings', this.settings);
    if (s.sharpness) {
      for (const v of this.venues) v.quality.set(s.sharpness);
      this.resize();
    }
    if (this.ctx) Object.assign(this.ctx.focus.car.assists, { automatic: this.settings.automatic, tractionControl: this.settings.tractionControl });
  }

  /** Everybody back to the grid, and the same run once more. Modules see it by `session.runs`. */
  restart(): void {
    const { ctx, player } = this;
    if (!ctx) return;
    ctx.session.restart();
    player?.reset();
    this.rig.cut();
  }

  /** The player's car drives itself from here on, slower and slower like after the flag. */
  autopilot(): void {
    const { ctx } = this;
    if (!ctx) return;
    const pilot = new Autopilot(this.line, ctx.focus.car.spec);
    pilot.finish();
    ctx.focus.entry.driver = pilot;
    // It has no hand for the gear lever.
    ctx.focus.car.assists.automatic = true;
  }

  /** The player lets go of everything and the car rolls to a stop. */
  handsOff(): void {
    if (this.player) this.player.enabled = false;
  }

  /** A new attempt from any point of the lap: the player at rest on the racing line, with the wheel in hand and a fresh clock. */
  placePlayer(s: number): void {
    const { ctx, player } = this;
    if (!ctx || !player) return;
    const { focus, session } = ctx;
    focus.entry.driver = player;
    focus.car.assists.automatic = this.settings.automatic;
    player.enabled = true;
    this.restart();
    session.placeAt(focus.index, s, this.line.offsetAt(s));
    focus.laps.reset();
  }

  /** Returns what is left of the cars. The next session takes over their shaders, so they are thrown away only after it is there. */
  private endSession(): CarView[] {
    const old = this.views;
    if (!this.ctx) return old;
    for (const m of this.modules) m.onSessionEnd?.(this.ctx);
    for (const v of old) this.scene.remove(v.root);
    this.views = [];
    this.ctx = null;
    this.player = null;
    this.held = false;
    return old;
  }

  /** Offers an action to the modules. True when one of them took it. */
  send(a: Action): boolean {
    const { ctx } = this;
    if (!ctx) return false;
    ctx.covered = this.front.open;
    return this.modules.some((m) => m.onAction?.(ctx, a));
  }

  private onAction(a: Action): void {
    if (this.loading) return;
    const { ctx, front } = this;
    if (a === 'look') {
      this.setLook(LOOKS[(LOOKS.indexOf(this.settings.look) + 1) % LOOKS.length]);
      // The settings screen names the look.
      if (!ctx) front.top?.refresh();
      return;
    }
    // A replay covers the menus: until it ends, everything goes to the modules.
    if (!ctx || (front.open && !ctx.playback)) {
      front.handle(a);
      return;
    }
    if (this.send(a)) return;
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
        this.restart();
        break;
      case 'menu':
        this.leave();
        front.unpark();
        break;
      case 'shiftUp':
        this.player?.shift(1);
        break;
      case 'shiftDown':
        this.player?.shift(-1);
        break;
      case 'gearbox':
        this.change({ automatic: !assists.automatic });
        this.hud.say(assists.automatic ? T.gearboxAuto : hints.gearboxManual());
        break;
      case 'traction':
        this.change({ tractionControl: assists.tractionControl > 0 ? 0 : 1 });
        this.hud.say(assists.tractionControl > 0 ? T.tcOn : T.tcOff);
        break;
    }
  }

  // ------------------------------------------------------------------ frame

  /** One rendered frame that covers `dt` seconds. The debug hook calls it directly. */
  frame(dt: number): void {
    // Directions repeat while held in menus, but not in a replay that covers them.
    this.devices.menu = this.front.open && !this.ctx?.playback;
    this.devices.poll();
    const { ctx } = this;
    if (!ctx) {
      this.touchBar?.update(false, false);
      this.front.root.hidden = false;
      this.showroom.update(dt);
      this.post.render(this.showroom.scene, this.showroom.camera);
      return;
    }
    const still = this.held && !ctx.playback;
    if (ctx.playback) ctx.playback(dt);
    else if (!still) ctx.session.advance(dt, this.afterStep);
    this.present(still ? 0 : dt);
    // The menus over a session give way to a replay and come back after it.
    this.front.root.hidden = !!ctx.playback;
    this.hud.root.hidden = this.front.open;
    this.touchBar?.update(!this.front.open, !!ctx.playback);
  }

  /** Module and lap bookkeeping after one simulation step. */
  readonly afterStep = (): void => {
    const { ctx } = this;
    if (!ctx) return;
    for (const m of this.modules) m.onStep?.(ctx, ctx.session.events);
    const lap = ctx.focus.lapEvent;
    if (!lap || ctx.focus.entry.driver !== this.player || this.front.module.job?.records === false) return;
    for (const m of this.modules) m.onLap?.(ctx, lap);
    if (lap.best) {
      save(this.bestKey(ctx.focus.car.spec, ctx.track.data.id), lap.time);
      this.hud.say(T.newBest, 3.5);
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
    const raced = ctx.playback ? now.dt : dt;
    this.rig.update(focus.state, focus.car.spec, dt, this.track.data.road === 'gravel', raced);
    this.focus.set(focus.state[S.x], focus.state[S.y], focus.state[S.z]);
    this.world.update(this.focus, this.camera, dt, raced);
    for (const m of this.modules) m.onFrame?.(ctx, dt);
    this.hud.update(focus, dt);
    this.hud.meet(this.ghosts.now, dt);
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

  private resize(w = window.innerWidth, h = window.innerHeight, ratio = Math.min(window.devicePixelRatio, 1.25) * (this.settings.look === 'modern' ? this.quality.scale : 1)): void {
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

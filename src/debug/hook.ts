import type { App } from '../app/app';
import { Autopilot } from '../ai/autopilot';
import type { View } from '../camera/rig';
import { dressed } from '../career/tune';
import type { Driver } from '../core/driver';
import { net } from '../ghost/net';
import type { Who } from '../ghost/who';
import { speak, type Lang } from '../i18n';

/**
 * window.__gt: drives the game from the console or from an agent. A background
 * tab gets no animation frames, so every call here steps and draws by itself. In a
 * visible tab the first call pauses the normal loop; __gt.play() resumes it.
 *
 *   await __gt.start('vela', true)   start a session, true = autopilot; a third argument names the track, a fourth the ghost
 *   __gt.run(600)                    600 simulation steps (5 s), then draw
 *   __gt.goto(1500, 0, 20)           put the car at s, lateral, speed m/s
 *   __gt.view('hood')
 *   await __gt.shot('hairpin')       write .shots/hairpin.png (dev server only)
 *   await __gt.bench()               CPU and GPU time per frame, ms
 *   __gt.key('KeyW', true)           press or release a key
 *   await __gt.online(['rook'])      a table of times without a server, with a lap of the autopilot in each of these cars (dev server only)
 *   await __gt.lang('az')            another language until the next visit; the choice of the player stays as it is
 */
export function installHook(app: App): void {
  const g = {
    app,
    play(): void {
      app.setFixedSize();
      app.paused = false;
    },
    async start(car = 'vela', auto = true, track = app.track.data.id, ghost: Who = 'none'): Promise<string> {
      app.paused = true;
      await app.goTo(track);
      app.ghosts.meet(ghost);
      await app.start(dressed(app.carSpec(car), app.track.data), auto ? 'autopilot' : undefined);
      app.rig.cut();
      app.present(0);
      return g.info();
    },
    run(steps: number, drawEvery = 0): string {
      const { ctx } = app;
      if (!ctx) throw new Error('No session: call start first');
      app.devices.poll();
      for (let i = 1; i <= steps; i++) {
        ctx.session.step();
        app.afterStep();
        if (drawEvery && i % drawEvery === 0) {
          ctx.session.blend(1);
          app.present(drawEvery / 120);
        }
      }
      ctx.session.blend(1);
      app.present(0.5);
      return g.info();
    },
    goto(s: number, lateral = NaN, speed = 0): string {
      const { ctx } = app;
      if (!ctx) throw new Error('No session: call start first');
      const lat = Number.isNaN(lateral) ? app.line.offsetAt(s) : lateral;
      ctx.session.placeAt(ctx.focus.index, s, lat);
      if (speed) ctx.focus.car.launchAt(speed);
      ctx.session.snap(ctx.focus.index);
      app.rig.cut();
      app.present(0);
      return g.info();
    },
    view(v: View): void {
      app.rig.view = v;
      if (app.ctx) app.ctx.view = v;
      app.rig.cut();
      app.present(0);
    },
    /** Free camera: world position and target, drawn once. */
    look(from: [number, number, number], to: [number, number, number], fov = 55): void {
      app.camera.position.set(...from);
      app.camera.fov = fov;
      app.camera.updateProjectionMatrix();
      app.camera.lookAt(...to);
      app.camera.updateMatrixWorld();
      app.post.render(app.scene, app.camera);
    },
    size(w?: number, h?: number): void {
      app.paused = true;
      app.setFixedSize(w, h);
      app.frame(0);
    },
    key(code: string, down: boolean): void {
      window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
    },
    lang: (l: Lang): Promise<void> => speak(l),
    async online(cars: string[] = [], track = app.track.data.id): Promise<unknown> {
      if (!import.meta.env.DEV) return null;
      const { FakeOnline, driveLap } = await import('./online');
      const { line } = app.venueOf(track), fake = net.online instanceof FakeOnline ? net.online : new FakeOnline();
      for (const id of cars) {
        const spec = dressed(app.carSpec(id), line.track.data), lap = await driveLap(line, spec);
        fake.add(track, `Bot ${spec.name}`, id, lap.ms, lap.file);
      }
      if (net.online !== fake) fake.watch(() => app.front.reread());
      net.online = fake;
      app.front.reread();
      return fake;
    },
    drive(driver: Driver | null): void {
      const { ctx } = app;
      if (ctx) ctx.focus.entry.driver = driver ?? new Autopilot(app.line, ctx.focus.car.spec);
    },
    async shot(name: string, redraw = true): Promise<string> {
      if (redraw) app.ctx ? app.present(0) : app.frame(0);
      const data = app.renderer.domElement.toDataURL('image/png');
      const blob = await (await fetch(data)).blob();
      await fetch(`/__shot?name=${encodeURIComponent(name)}`, { method: 'POST', body: blob });
      return `${name}.png ${(blob.size / 1024).toFixed(0)} kB, ${g.info()}`;
    },
    /**
     * Cost of a 60 Hz frame (two steps plus drawing) in ms. `gpu` comes from timer
     * queries, `cpu` is JavaScript including the simulation. A frame holds 60 fps while
     * both stay under 16.7. `wall` waits for the GPU with readPixels, so it also contains
     * the browser's own round trip and is an upper bound.
     */
    async bench(frames = 120): Promise<Record<string, number>> {
      const gl = app.renderer.getContext() as WebGL2RenderingContext;
      const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number } | null;
      const px = new Uint8Array(4);
      const wall: number[] = [], cpu: number[] = [], gpu: number[] = [];
      for (let i = 0; i < frames; i++) {
        const query = ext && gl.createQuery();
        const t0 = performance.now();
        if (ext && query) gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
        if (app.ctx) {
          for (let k = 0; k < 2; k++) {
            app.ctx.session.step();
            app.afterStep();
          }
          app.ctx.session.blend(1);
          app.present(1 / 60);
        } else app.frame(1 / 60);
        if (ext && query) gl.endQuery(ext.TIME_ELAPSED_EXT);
        cpu.push(performance.now() - t0);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        wall.push(performance.now() - t0);
        if (query) {
          // Results only arrive after control returns to the browser.
          for (let n = 0; n < 50 && !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE); n++) await new Promise((r) => setTimeout(r, 1));
          gpu.push((gl.getQueryParameter(query, gl.QUERY_RESULT) as number) / 1e6);
          gl.deleteQuery(query);
        }
      }
      const stat = (a: number[], q: number): number => (a.length ? +[...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))].toFixed(2) : NaN);
      const { render } = app.renderer.info;
      const size = app.renderer.domElement;
      return {
        width: size.width, height: size.height,
        gpu: stat(gpu, 0.5), gpu95: stat(gpu, 0.95), cpu: stat(cpu, 0.5), cpu95: stat(cpu, 0.95), wall: stat(wall, 0.5), wall95: stat(wall, 0.95),
        calls: render.calls, triangles: render.triangles,
      };
    },
    info(): string {
      const p = app.ctx?.focus;
      if (!p) return 'menu';
      const { car, laps } = p;
      return `s=${car.ground.s.toFixed(0)} lat=${car.ground.lateral.toFixed(2)} v=${(car.speed * 3.6).toFixed(0)}km/h gear=${car.gear} rpm=${car.rpm.toFixed(0)} pos=${car.pos.x.toFixed(1)},${car.pos.y.toFixed(1)},${car.pos.z.toFixed(1)} lap=${laps.laps} t=${laps.current.toFixed(2)} last=${laps.last ?? '-'}`;
    },
  };
  (window as unknown as { __gt: typeof g }).__gt = g;
}

import type { App } from '../app/app';
import { Autopilot } from '../ai/autopilot';
import type { View } from '../camera/rig';
import type { Driver } from '../core/driver';

/**
 * window.__gt: drives the game from the console or from an agent. A background
 * tab gets no animation frames, so every call here steps and draws by itself.
 *
 *   await __gt.start('vela', true)   start a session, true = autopilot
 *   __gt.run(600)                    600 simulation steps (5 s), then draw
 *   __gt.goto(1500, 0, 20)           put the car at s, lateral, speed m/s
 *   __gt.view('hood')
 *   await __gt.shot('hairpin')       write .shots/hairpin.png (dev server only)
 *   __gt.bench(240)                  frame times in ms, GPU included
 *   __gt.key('KeyW', true)           press or release a key
 */
export function installHook(app: App): void {
  const g = {
    app,
    async start(car = 'vela', auto = true): Promise<string> {
      await app.start(app.carSpec(car), auto ? 'autopilot' : undefined);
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
      app.setFixedSize(w, h);
      app.frame(0);
    },
    key(code: string, down: boolean): void {
      window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code }));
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
    /** Two steps and one frame at a time; readPixels waits for the GPU, so CPU and GPU time add up. */
    bench(frames = 240): Record<string, number> {
      const gl = app.renderer.getContext();
      const px = new Uint8Array(4);
      const all: number[] = [], cpu: number[] = [];
      for (let i = 0; i < frames; i++) {
        const t0 = performance.now();
        if (app.ctx) {
          for (let k = 0; k < 2; k++) {
            app.ctx.session.step();
            app.afterStep();
          }
          app.ctx.session.blend(1);
          app.present(1 / 60);
        } else app.frame(1 / 60);
        cpu.push(performance.now() - t0);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        all.push(performance.now() - t0);
      }
      const stat = (a: number[], q: number): number => +[...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))].toFixed(2);
      const { render } = app.renderer.info;
      const size = app.renderer.domElement;
      return { width: size.width, height: size.height, median: stat(all, 0.5), p95: stat(all, 0.95), max: stat(all, 1), cpuMedian: stat(cpu, 0.5), calls: render.calls, triangles: render.triangles };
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

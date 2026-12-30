import type { App } from '../app/app';
import { Bank } from './bank';
import { band, peak, rms, spectrum } from './dsp';
import { Orchestra } from './orchestra';
import { Mixdown } from './output';

export interface Take {
  rate: number;
  left: Float32Array;
  right: Float32Array;
  /** Engine speed and speed of the player's car per frame. */
  rpm: number[];
  speed: number[];
}

/**
 * Plays the running session into an OfflineAudioContext: what comes out is exactly what the
 * speakers would get. Used from the console and by agents, never by the game:
 *   const { record, measure } = await import('/src/audio/probe.ts')
 */
export async function record(app: App, seconds: number, each: (frame: number) => void = () => {}, rate = 44100): Promise<Take> {
  const { ctx } = app;
  if (!ctx) throw new Error('No session');
  const offline = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
  const mix = new Mixdown(offline), bank = new Bank(), orchestra = new Orchestra(ctx.session, bank);
  await Promise.all([orchestra.ready, bank.get({ kind: 'room', rate })]);
  const fps = 60, rpm: number[] = [], speed: number[] = [];
  let failure: unknown;
  for (let k = 0; k < Math.floor(seconds * fps); k++)
    void offline.suspend(k / fps).then(() => {
      each(k);
      if (ctx.playback) ctx.playback(1 / fps);
      else {
        ctx.session.step();
        app.afterStep();
        ctx.session.step();
        app.afterStep();
        ctx.session.blend(1);
      }
      app.rig.update(ctx.focus.state, ctx.focus.car.spec, 1 / fps);
      for (const m of app.modules) if (m.name === 'replay') m.onFrame?.(ctx, 1 / fps);
      app.camera.updateMatrixWorld();
      orchestra.frame(ctx, 1 / fps, mix, offline.currentTime);
      rpm.push(ctx.focus.state[10]);
      speed.push(ctx.focus.state[14]);
    }).catch((e: unknown) => (failure ??= e)).then(() => offline.resume());
  const out = await offline.startRendering();
  if (failure) throw failure;
  orchestra.dispose();
  return { rate, left: out.getChannelData(0), right: out.getChannelData(1), rpm, speed };
}

/** Peak, loudness, spectrum and the largest jump between neighbours, in windows of `window` seconds. */
export function measure({ left, right, rate, rpm, speed }: Take, window = 1): string {
  const n = Math.floor(window * rate), lines = ['   t  peak    rms  <200 200-800 .8-2.5k >2.5k  L/R dB  jump   rpm  km/h'];
  for (let at = 0; at + n <= left.length; at += n) {
    const l = left.subarray(at, at + n), r = right.subarray(at, at + n);
    const mono = l.map((v, i) => (v + r[i]) / 2), p = spectrum(mono);
    let jump = 0;
    for (let i = 1; i < n; i++) jump = Math.max(jump, Math.abs(l[i] - l[i - 1]), Math.abs(r[i] - r[i - 1]));
    const k = Math.min(rpm.length - 1, Math.floor(((at + n / 2) / rate) * 60));
    const f = (v: number, d: number, w: number): string => v.toFixed(d).padStart(w);
    lines.push(`${f(at / rate, 1, 5)} ${f(Math.max(peak(l), peak(r)), 2, 5)} ${f(rms(mono), 3, 6)} ${[[0, 200], [200, 800], [800, 2500], [2500, 20000]].map(([a, b]) => f(band(p, rate, a, b) * 100, 0, 6)).join(' ')} ${f(20 * Math.log10((rms(l) + 1e-6) / (rms(r) + 1e-6)), 1, 7)} ${f(jump, 3, 6)} ${f(rpm[k], 0, 6)} ${f(speed[k] * 3.6, 0, 5)}`);
  }
  return lines.join('\n');
}

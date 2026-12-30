import { S } from '../core/carstate';
import { formatTime } from '../game/laps';
import type { Participant, Session } from '../game/session';
import { el, setText, svg } from './dom';
import { T } from './strings';

/** Dial geometry: degrees clockwise from straight down. */
const DIAL_FROM = 50;
const DIAL_SPAN = 250;
const R = 84;

const polar = (deg: number, r: number): [number, number] => {
  const a = ((deg + 90) * Math.PI) / 180;
  return [Math.cos(a) * r, Math.sin(a) * r];
};

const arc = (from: number, to: number, r: number): string => {
  const [x0, y0] = polar(from, r), [x1, y1] = polar(to, r);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};

/** Text changes at most this often, s: repainting it every frame costs whole milliseconds. */
const TEXT_PERIOD = 0.045;

/** In-race overlay: tachometer with speed and gear, lap times, track map. */
export class Hud {
  readonly root = el('div.hud');
  private readonly speed = el('b.speed', {}, '0');
  private readonly gear = el('b.gear', {}, 'N');
  private readonly mode = el('span.mode');
  private readonly now = el('b');
  private readonly best = el('b');
  private readonly last = el('b');
  private readonly lapNo = el('b');
  private readonly message = el('div.message');
  /** The needle and the dot are layers of their own, so moving them repaints nothing. */
  private readonly needle = svg('svg', { viewBox: '-100 -100 200 200', class: 'needle' });
  private readonly dot = el('i.me');
  /** World position to percent of the map width. */
  private toMap: (x: number, z: number) => [number, number] = () => [0, 0];
  private textIn = 0;
  private readonly dial: HTMLElement;
  private readonly map: HTMLElement;
  private messageLeft = 0;
  private maxRpm = 8000;

  constructor() {
    const row = (label: string, value: HTMLElement, cls = ''): HTMLElement => el(`div.row${cls}` as 'div', {}, el('span', {}, label), value);
    this.dial = el('div.dial');
    this.map = el('div.map');
    this.root.append(
      el('div.times', {}, row(T.lap, this.lapNo), row(T.time, this.now, '.now'), row(T.best, this.best, '.best'), row(T.last, this.last)),
      this.map,
      this.message,
      el('div.cluster', {}, this.dial, el('div.readout', {}, this.speed, el('span.unit', {}, T.kmh)), el('div.gearbox', {}, this.gear, this.mode)),
    );
  }

  /** Builds the dial and the map for the car and track of this session. */
  attach(session: Session, me: Participant): void {
    const { engine } = me.car.spec;
    this.maxRpm = Math.ceil((engine.limiterRpm + 500) / 1000) * 1000;
    const at = (rpm: number): number => DIAL_FROM + (rpm / this.maxRpm) * DIAL_SPAN;
    const face = svg('svg', { viewBox: '-100 -100 200 200' });
    face.append(
      svg('circle', { r: 97, class: 'face' }),
      svg('path', { d: arc(DIAL_FROM, at(this.maxRpm), R), class: 'scale' }),
      svg('path', { d: arc(at(engine.redlineRpm), at(this.maxRpm), R - 3), class: 'red' }),
    );
    for (let rpm = 0; rpm <= this.maxRpm; rpm += 500) {
      const major = rpm % 1000 === 0;
      const [x0, y0] = polar(at(rpm), R), [x1, y1] = polar(at(rpm), R - (major ? 13 : 7));
      const hot = rpm >= engine.redlineRpm;
      face.append(svg('line', { x1: x0, y1: y0, x2: x1, y2: y1, class: `tick${major ? ' major' : ''}${hot ? ' hot' : ''}` }));
      if (major) {
        const [tx, ty] = polar(at(rpm), R - 24);
        const label = svg('text', { x: tx, y: ty + 5.5, class: hot ? 'hot' : '' });
        label.textContent = String(rpm / 1000);
        face.append(label);
      }
    }
    this.needle.replaceChildren(svg('path', { d: 'M-2.6 -14L-1 79L1 79L2.6 -14Z' }), svg('circle', { r: 7 }));
    this.dial.replaceChildren(face, this.needle);

    const { track } = session;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, d = '';
    for (let i = 0; i < track.count; i += 4) {
      const x = track.px[i], z = track.pz[i];
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
      d += `${i ? 'L' : 'M'}${x.toFixed(0)} ${z.toFixed(0)}`;
    }
    const pad = 40;
    const w = maxX - minX + pad * 2, h = maxZ - minZ + pad * 2;
    this.toMap = (x, z) => [((x - minX + pad) / w) * 100, ((z - minZ + pad) / w) * 100];
    const view = svg('svg', { viewBox: `${minX - pad} ${minZ - pad} ${w} ${h}` });
    const lx = track.tz[0], lz = -track.tx[0];
    view.append(
      svg('path', { d: `${d}Z`, class: 'halo' }),
      svg('path', { d: `${d}Z`, class: 'road' }),
      svg('line', { x1: track.px[0] - lx * 26, y1: track.pz[0] - lz * 26, x2: track.px[0] + lx * 26, y2: track.pz[0] + lz * 26, class: 'line' }),
    );
    this.map.replaceChildren(view, this.dot);
    this.textIn = 0;
    this.message.classList.remove('on');
    this.messageLeft = 0;
  }

  say(text: string, seconds = 2.2): void {
    setText(this.message, text);
    this.message.classList.add('on');
    this.messageLeft = seconds;
  }

  update(me: Participant, dt: number): void {
    const { state, laps, car } = me;
    const deg = DIAL_FROM + (Math.min(state[S.rpm], this.maxRpm) / this.maxRpm) * DIAL_SPAN;
    this.needle.style.transform = `rotate(${deg.toFixed(1)}deg)`;
    const [mx, my] = this.toMap(state[S.x], state[S.z]);
    this.dot.style.transform = `translate(${mx.toFixed(2)}cqw, ${my.toFixed(2)}cqw)`;
    if (this.messageLeft > 0 && (this.messageLeft -= dt) <= 0) this.message.classList.remove('on');
    if ((this.textIn -= dt) > 0) return;
    this.textIn = TEXT_PERIOD;
    setText(this.speed, String(Math.round(Math.abs(state[S.speed]) * 3.6)));
    const gear = state[S.gear];
    setText(this.gear, gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear));
    setText(this.mode, `${car.assists.automatic ? T.auto : T.manual}${car.assists.tractionControl > 0 ? ` ${T.tc}` : ''}`);
    this.dial.classList.toggle('shift', state[S.rpm] > car.spec.engine.redlineRpm * 0.97);
    setText(this.now, laps.running ? formatTime(laps.current) : T.outLap);
    setText(this.best, formatTime(laps.best));
    setText(this.last, formatTime(laps.last));
    setText(this.lapNo, String(laps.laps + (laps.running ? 1 : 0)));
  }
}

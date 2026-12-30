import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MUSIC_RATE, RING, hertz, perform, strike } from '../src/audio/band';
import { band, mean, peak, rms, spectrum } from '../src/audio/dsp';
import { Player, type Studio } from '../src/audio/music';
import { steps } from '../src/audio/report';
import { STYLES, compose, readChords, readMelody, sectionName, solo, voicings, type Instrument, type Tune } from '../src/audio/score';
import { makeRng } from '../src/core/math';

const TUNES = Object.keys(STYLES) as Tune[];

describe('written music', () => {
  it.each(TUNES)('%s: bars add up and no held note rubs against its chord', (tune) => {
    const { parts, perBar } = STYLES[tune], beat = perBar / 4;
    for (const [name, { chords, melody }] of Object.entries(parts)) {
      const row = readChords(chords, perBar);
      expect(row.at(-1)!.at + row.at(-1)!.len, name).toBe(chords.split('|').length * perBar);
      if (!melody) continue;
      const notes = readMelody(melody, perBar);
      expect(melody.split('|').length, name).toBe(chords.split('|').length);
      for (const n of notes) {
        expect(n.midi, name).toBeGreaterThanOrEqual(62);
        expect(n.midi, name).toBeLessThanOrEqual(84);
        const chord = row.findLast((c) => c.at <= n.at)!;
        if (n.at % beat === 0 || n.len > beat) expect([...chord.scale, ...chord.tones], `${name} bar ${Math.floor(n.at / perBar) + 1}: ${n.midi} over ${chord.name}`).toContain(n.midi % 12);
      }
      // A tune one can hum: mostly steps and small leaps.
      const leaps = notes.slice(1).map((n, i) => Math.abs(n.midi - notes[i].midi));
      expect(Math.max(...leaps), name).toBeLessThanOrEqual(12);
      expect(leaps.reduce((a, b) => a + b) / leaps.length, name).toBeLessThan(4.5);
    }
  });

  it('chords move by small steps between E3 and A4', () => {
    for (const tune of TUNES)
      for (const { chords } of Object.values(STYLES[tune].parts)) {
        const hands = voicings(readChords(chords, 16));
        hands.forEach((h, i) => {
          expect(Math.min(...h)).toBeGreaterThanOrEqual(52);
          expect(Math.max(...h)).toBeLessThanOrEqual(69);
          if (i) expect(h.reduce((s, n, k) => s + Math.abs(n - hands[i - 1][k]), 0) / 4).toBeLessThanOrEqual(4);
        });
      }
  });

  it('solos land on chord notes, stay in reach and never repeat a round', () => {
    const chords = readChords(STYLES.menu.parts.turn.chords, 8);
    for (let seed = 1; seed < 60; seed++)
      for (const n of solo(chords, 8, makeRng(seed), 65, 81)) {
        const chord = chords.findLast((c) => c.at <= n.at)!;
        expect(chord.scale).toContain(n.midi % 12);
        if (n.at % 2 === 0) expect(chord.tones).toContain(n.midi % 12);
        expect(n.midi).toBeGreaterThan(58);
        expect(n.midi).toBeLessThan(88);
      }
    const { opening, round } = STYLES.menu, at = opening.length + round.indexOf('turn+vibes');
    const line = (i: number): string => compose('menu', i).notes.filter((n) => n.by === 'vibes').map((n) => n.midi).join();
    expect(line(at)).not.toBe(line(at + round.length));
    expect(line(at)).toBe(line(at));
  });

  it('menu and race go on for ever, the results end', () => {
    for (const tune of ['menu', 'race'] as const) {
      expect(sectionName(tune, 1000)).not.toBeNull();
      expect(compose(tune, 40).last).toBe(false);
    }
    expect(compose('results', 0).last).toBe(true);
    expect(compose('results', 0).seconds).toBeLessThan(15);
  });
});

describe('played music', () => {
  it.each(['keys', 'vibes', 'guitar', 'lead', 'pad', 'bass', 'slap'] as Instrument[])('%s is in tune', (by) => {
    for (const midi of by === 'bass' || by === 'slap' ? [28, 34, 43] : [60, 67, 76]) {
      const x = strike(by, midi, 2.2, 0.7), p = spectrum(x, 65536), bin = MUSIC_RATE / 65536, want = hertz(midi);
      let top = 0, sum = 0, all = 0;
      const from = Math.round((want * 0.94) / bin), to = Math.round((want * 1.06) / bin);
      for (let i = from; i <= to; i++) top = Math.max(top, p[i]);
      for (let i = from; i <= to; i++) if (p[i] > top * 0.05) (sum += p[i] * i), (all += p[i]);
      // Ten cents: less than anybody hears in a chord.
      expect(Math.abs(1200 * Math.log2(((sum / all) * bin) / want)), `${by} ${midi}`).toBeLessThan(10);
    }
  });

  it.each([['menu', [1, 3, 6]], ['race', [1, 3, 5]], ['results', [0]]] as [Tune, number[]][])('%s: even, clean, without clicks', (tune, picks) => {
    const levels: number[] = [];
    for (const i of picks) {
      const s = compose(tune, i), [l, r] = perform(tune, s), name = `${tune} ${s.name}`;
      for (const x of [l, r]) {
        expect(peak(x), name).toBeLessThan(0.85);
        expect(peak(x), name).toBeGreaterThan(0.2);
        expect(Math.abs(mean(x)), name).toBeLessThan(0.002);
        expect(steps(x).inside, name).toBeLessThan(0.35);
        // Begins and ends in silence, so sections can be laid over one another.
        expect(Math.abs(x[0]) + Math.abs(x[x.length - 1]), name).toBeLessThan(0.001);
        expect(band(spectrum(x), MUSIC_RATE, 6000, 16000), name).toBeLessThan(0.02);
      }
      expect(l.length).toBe(Math.ceil((s.seconds + RING) * MUSIC_RATE));
      levels.push(rms(l.subarray(0, Math.round(s.seconds * MUSIC_RATE))), rms(r.subarray(0, Math.round(s.seconds * MUSIC_RATE))));
    }
    expect(Math.max(...levels) / Math.min(...levels)).toBeLessThan(1.35);
    expect(Math.min(...levels)).toBeGreaterThan(0.06);
  });
});

describe('player', () => {
  class Source extends EventTarget {
    static all: Source[] = [];
    at = 0;
    stopped = false;
    onended: (() => void) | null = null;
    constructor(_: unknown, readonly o: { buffer: { length: number } }) {
      super();
      Source.all.push(this);
    }
    connect(): void {}
    disconnect(): void {}
    start(at: number): void {
      this.at = at;
    }
    stop(): void {
      this.stopped = true;
    }
    end(): void {
      this.onended?.();
      this.dispatchEvent(new Event('ended'));
    }
  }
  const param = { setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} };
  const node = () => ({ gain: param, connect: (n: unknown) => n, disconnect() {} });
  const ctx = { currentTime: 10, createGain: node };
  const asked: { index: number; start: number }[] = [];
  const studio: Studio = async (_tune, index, start) => {
    asked.push({ index, start });
    return { channels: [new Float32Array(8), new Float32Array(8)], seconds: 15, last: false };
  };
  const make = (): Player => new Player(ctx as unknown as BaseAudioContext, node() as unknown as AudioNode, 'menu', studio);
  const rest = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

  beforeEach(() => {
    vi.stubGlobal('AudioBufferSourceNode', Source);
    vi.stubGlobal('AudioBuffer', class { constructor(o: object) { Object.assign(this, o); } copyToChannel() {} });
    Source.all = [];
    asked.length = 0;
    ctx.currentTime = 10;
  });
  afterEach(() => vi.unstubAllGlobals());

  it('lays sections end to end and writes the next one only when an old one is over', async () => {
    make();
    await rest();
    expect(asked.map((a) => a.start)).toEqual([0, 15]);
    for (let i = 0; i < 20; i++) {
      ctx.currentTime = Source.all[i].at + 18;
      Source.all[i].end();
      await rest();
      expect(Source.all.length).toBe(i + 3);
    }
    Source.all.slice(1).forEach((s, i) => expect(s.at - Source.all[i].at).toBeCloseTo(15, 6));
  });

  it('after a hold-up it goes on from now', async () => {
    make();
    await rest();
    ctx.currentTime = 100;
    Source.all[0].end();
    await rest();
    expect(Source.all[2].at).toBeGreaterThan(100);
  });

  it('stops for good when it leaves', async () => {
    const p = make();
    await rest();
    p.leave();
    expect(Source.all.every((s) => s.stopped)).toBe(true);
    Source.all.forEach((s) => s.end());
    await rest();
    expect(Source.all.length).toBe(2);
  });
});

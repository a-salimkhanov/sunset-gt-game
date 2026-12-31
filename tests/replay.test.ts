import { DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { S, makeCarState } from '../src/core/carstate';
import { carById } from '../src/data/cars';
import { trackById } from '../src/data/tracks';
import { sightLine } from '../src/replay/cameraman';
import { Director, Operator, Scout, kindOf, onTripod, runsOver, scenesOf, spotsFor, type ShotKind } from '../src/replay/director';
import { ImpactLog, type Impact } from '../src/replay/impacts';
import { PACES, Playback, SCRUB, TAP } from '../src/replay/playback';
import { StateRecorder } from '../src/replay/recorder';
import { gravelKit } from '../src/sim/gravel';
import { World } from '../src/sim/world';
import { Track, makeFrame } from '../src/track/track';

const track = new Track(trackById('amber-pass'));

describe('clock of a replay', () => {
  const run = (p: Playback, seconds: number): void => {
    for (let i = 0; i < seconds * 60; i++) p.step(1 / 60);
  };
  it('runs, pauses and slows down', () => {
    const p = new Playback(100, 10);
    run(p, 2);
    expect(p.time).toBeCloseTo(12, 1);
    p.paused = true;
    run(p, 2);
    expect(p.time).toBeCloseTo(12, 1);
    p.paused = false;
    p.slower();
    p.slower();
    p.slower();
    expect(p.rate).toBe(PACES.at(-1));
    p.faster();
    p.faster();
    expect(p.rate).toBe(1);
  });
  it('a tap jumps, holding scrubs, both stop at the ends', () => {
    const p = new Playback(60, 30);
    p.tap(-1);
    expect(p.time).toBe(30 - TAP);
    p.hold(1);
    run(p, 0.2);
    expect(p.scrubbing).toBe(false);
    run(p, 1);
    expect(p.scrubbing).toBe(true);
    expect(p.time).toBeGreaterThan(30 - TAP + SCRUB * 0.7);
    p.hold(-1);
    run(p, 20);
    expect(p.time).toBe(0);
    p.release();
    p.tap(-1);
    expect(p.time).toBe(0);
    p.seek(1e6);
    expect(p.time).toBe(60);
  });
  it('a held button that repeats does not add taps to the scrubbing', () => {
    const p = new Playback(100, 50);
    p.paused = true;
    p.tap(1);
    p.hold(1);
    for (let i = 0; i < 20; i++) p.tap(1);
    expect(p.time).toBe(50 + TAP);
    p.release();
    // A pad has no key to hold: its repeats are thinned out.
    run(p, 1);
    const from = p.time;
    for (let i = 0; i < 10; i++) {
      p.tap(1);
      run(p, 0.095);
    }
    expect(p.time - from).toBeCloseTo(TAP * 5, 5);
  });
  it('scrubs while paused', () => {
    const p = new Playback(60, 30);
    p.paused = true;
    p.hold(1);
    run(p, 1);
    p.release();
    const at = p.time;
    expect(at).toBeGreaterThan(33);
    run(p, 1);
    expect(p.time).toBe(at);
  });
  it('the loop back to the start is a jump like any other', () => {
    const p = new Playback(5, 4);
    let jumps = 0, back = 0;
    for (let i = 0; i < 60 * 5; i++) {
      const was = p.time;
      p.step(1 / 60);
      if (p.jumped) jumps++;
      if (p.time < was) {
        back++;
        expect(p.jumped).toBe(true);
      }
    }
    expect([jumps, back]).toEqual([2, 1]);
  });
  it('says when it stands on the last picture, whatever keys are pressed: nothing should sound then', () => {
    const p = new Playback(5, 4.5);
    let still = 0;
    for (let i = 0; i < 60 * 2; i++) {
      if (i === 60) p.hold(1);
      const passed = p.step(1 / 60);
      if (i && !passed) {
        still++;
        expect(p.resting).toBe(true);
      }
    }
    expect(still).toBeGreaterThan(60);
    p.release();
    p.tap(-1);
    p.step(1 / 60);
    expect(p.resting).toBe(false);
  });
  it('reports a jump exactly once and starts over at the end', () => {
    const p = new Playback(5, 0);
    expect(p.step(1 / 60)).toBe(0);
    expect(p.step(1 / 60)).toBeCloseTo(1 / 60);
    p.seek(3);
    expect([p.step(0.1), p.step(0.1)].map((v) => v > 0)).toEqual([false, true]);
    run(p, 8);
    expect(p.time).toBeLessThan(5);
    expect(p.time).toBeGreaterThan(0);
  });
});

describe('director', () => {
  const { segments } = new Director(track);
  it('cuts the whole lap into shots without gaps, none too short or endless', () => {
    expect(segments[0].from).toBe(0);
    expect(segments.at(-1)!.to).toBeCloseTo(track.length, 3);
    segments.forEach((s, i) => {
      if (i) expect(s.from).toBe(segments[i - 1].to);
      expect(s.to - s.from).toBeGreaterThan(50);
      expect(s.to - s.from).toBeLessThan(420);
    });
  });
  it('shows a mix of pictures and another one on the next lap', () => {
    const lap = (n: number): ShotKind[] => segments.map((s) => kindOf(s, n));
    const kinds = new Set(lap(0));
    for (const k of ['pan', 'air', 'right'] as const) expect(kinds.has(k), k).toBe(true);
    expect(lap(0).filter((k) => k === 'pan').length).toBeGreaterThan(segments.length * 0.35);
    expect(lap(1)).not.toEqual(lap(0));
    expect(lap(0)).toEqual(lap(0));
  });
  it('never flies in the tunnel', () => {
    const inside = segments.filter((s) => s.tunnel);
    expect(inside.length).toBeGreaterThan(0);
    for (const s of inside) for (let lap = 0; lap < 16; lap++) expect(['air', 'still']).not.toContain(kindOf(s, lap));
  });
  it('cuts once per segment and does not flicker when a car spins on the border', () => {
    const d = new Director(track);
    let cuts = 0;
    for (let s = 5; s < track.length + 300; s += 0.7) if (d.update(track.wrap(s), 0).fresh) cuts++;
    expect(cuts).toBeGreaterThanOrEqual(segments.length);
    expect(cuts).toBeLessThanOrEqual(segments.length + 3);
    const edge = segments[3].to;
    d.cut();
    d.update(edge - 5, 0);
    let flicker = 0;
    for (let i = 0; i < 200; i++) if (d.update(edge + 3 * Math.sin(i / 5), 0).fresh) flicker++;
    expect(flicker).toBe(1);
  });
  it('puts tripods at the barrier, never on the road', () => {
    for (const seg of segments)
      for (const kind of ['pan', 'still'] as const)
        for (const p of spotsFor(track, seg, kind)) {
          const { half, barrierLeft, barrierRight } = track.frameAt(p.s, makeFrame());
          expect(Math.abs(p.lateral)).toBeGreaterThan(half);
          expect(Math.abs(p.lateral)).toBeLessThan(Math.max(barrierLeft, -barrierRight) + 0.5);
        }
  });

  it('looks for a place that sees the road, a few sight lines at a time', () => {
    const seg = segments[4], places = spotsFor(track, seg, 'pan');
    const good = places[7];
    let rays = 0;
    const scout = new Scout(track, (from) => (rays++, from.x === good.x && from.y === good.y && from.z === good.z), 0, 1);
    scout.want(seg, 'pan');
    scout.work(1);
    expect(rays).toBe(1);
    for (let i = 0; i < 300; i++) scout.work(1);
    expect(scout.spot(seg, 'pan', 0)).toEqual(good);
    expect(rays).toBeLessThanOrEqual(places.length * 6);
    // An open view ends the search at once.
    let few = 0;
    const easy = new Scout(track, () => (few++, true), 0, 1);
    expect(easy.spot(seg, 'pan', 12)).toEqual(places[0]);
    expect(few).toBe(6);
    // How good the best place is decides whether a tripod is worth it at all.
    expect(easy.share(seg, 'pan')).toBe(1);
    const wall = new Scout(track, () => false, 0, 1);
    wall.spot(seg, 'pan', 1e4);
    expect(wall.share(seg, 'pan')).toBe(0);
  });
});

describe('director on a dirt track', () => {
  // The hollow with a hump in the middle of its longest straight and nothing else changed.
  const data = trackById('birch-hollow'), hump = 3;
  const dirt = new Track({ ...data, nodes: data.nodes.map((n, i) => (i === hump ? { ...n, y: n.y + 18 } : n)) }), { segments } = new Director(dirt);
  const scenes = scenesOf(dirt), crest = scenes.find((s) => s.kind === 'crest')!;

  it('gives every crest and hairpin a low picture of its own, on every lap', () => {
    expect(crest).toBeDefined();
    expect(scenesOf(track)).toEqual([]);
    for (const scene of scenes) {
      const seg = segments.filter((s) => s.scene?.s === scene.s);
      expect(seg).toHaveLength(1);
      expect(seg[0].from).toBeLessThan(scene.s - 15);
      expect(seg[0].to).toBeGreaterThan(scene.s + 15);
      for (let lap = 0; lap < 4; lap++) expect(kindOf(seg[0], lap)).toBe('low');
    }
    segments.forEach((s, i) => {
      if (i) expect(s.from).toBe(segments[i - 1].to);
      expect(s.to - s.from).toBeGreaterThan(38);
      expect(s.to - s.from).toBeLessThan(440);
    });
    expect(segments[0].from).toBe(0);
    expect(segments.at(-1)!.to).toBeCloseTo(dirt.length, 3);
  });

  it('puts that camera on the ground beside the road, behind the crest', () => {
    const f = makeFrame(), seg = segments.find((s) => s.scene?.s === crest.s)!, p = { x: 0, y: 0, z: 0 };
    for (const spot of spotsFor(dirt, seg, 'low')) {
      dirt.frameAt(spot.s, f);
      dirt.point(spot.s, spot.lateral, p);
      expect(Math.abs(spot.lateral)).toBeGreaterThan(f.half + 0.4);
      expect(Math.abs(spot.lateral)).toBeLessThan(f.half + 2);
      expect(spot.y - p.y).toBeLessThan(0.8);
      expect(dirt.delta(crest.s, spot.s)).toBeGreaterThan(10);
      expect(dirt.delta(crest.s, spot.s)).toBeLessThan(40);
    }
  });

  it('a camera that lies still is at the fence, where nobody drives, and near the end of its picture', () => {
    const f = makeFrame(), length = (s: { from: number; to: number }): number => s.to - s.from;
    for (const seg of segments)
      for (const spot of spotsFor(dirt, seg, 'still')) {
        dirt.frameAt(spot.s, f);
        expect((spot.lateral > 0 ? f.barrierLeft : -f.barrierRight) - Math.abs(spot.lateral)).toBeLessThan(0.5);
        expect(dirt.wrap(spot.s - seg.from) / length(seg)).toBeGreaterThan(0.75);
      }
  });

  it('goes on to the next picture when a car is about to drive over the lens, and stays there', () => {
    const d = new Director(dirt), seg = segments[5], s = seg.from + (seg.to - seg.from) * 0.7;
    d.update(s, 2);
    d.skip();
    expect(d.update(s + 0.4, 2)).toMatchObject({ segment: segments[6], fresh: true });
    d.skip();
    let cuts = 0;
    for (let at = s + 0.8; at < seg.to + 60; at += 0.7) if (d.update(at, 2).fresh || d.next(0).segment.index !== 6) cuts++;
    expect(cuts).toBe(0);
    // A jump back in time shows the old picture again.
    d.cut();
    expect(d.update(s, 2)).toMatchObject({ segment: seg, fresh: true });
    // Across the line into the next lap.
    const last = segments.at(-1)!;
    d.cut();
    d.update(last.to - 9, 0);
    d.skip();
    d.update(last.to - 8, 0);
    expect(d.next(0)).toEqual({ segment: segments[0], kind: kindOf(segments[0], 1) });
  });

  it('knows a car that is about to drive over the lens from one that passes beside it', () => {
    const spec = carById('vela'), state = makeCarState(), yaw = 0.8, v = 25;
    const over = (ahead: number, left: number): boolean => {
      const x = Math.sin(yaw) * ahead + Math.cos(yaw) * left, z = Math.cos(yaw) * ahead - Math.sin(yaw) * left;
      return runsOver({ x, y: 0.45, z, s: 0, lateral: 0 }, state, spec);
    };
    state[S.qy] = Math.sin(yaw / 2);
    state[S.qw] = Math.cos(yaw / 2);
    state[S.y] = 0.5;
    state[S.vx] = Math.sin(yaw) * v;
    state[S.vz] = Math.cos(yaw) * v;
    expect(over(0, 0)).toBe(true);
    expect(over(4.3, 0.5)).toBe(true);
    expect(over(7, 0)).toBe(false);
    expect(over(2, 1.6)).toBe(false);
    expect(over(-4.5, 0)).toBe(false);
  });

  it('never stands in the cloud behind the car', () => {
    for (const seg of segments)
      for (let lap = 0; lap < 16; lap++) {
        const kind = kindOf(seg, lap);
        expect(kind).not.toBe('tail');
        // A tripod is passed near the end of its picture, so the car comes towards it for most of the time. Only where trees leave no view from there it moves up the road.
        if (kind === 'pan') spotsFor(dirt, seg, kind).forEach((p, i) => expect(dirt.wrap(p.s - seg.from) / (seg.to - seg.from)).toBeGreaterThan(i < 6 ? 0.75 : 0.55));
      }
    expect(onTripod('low')).toBe(true);
    expect(onTripod('air')).toBe(false);
  });
});

it('no tripod stands with a sign in front of the lens, even one the sight line just misses', () => {
  const look = (name: string, aside: number, ahead: number, up = 1.6): boolean => {
    const world = new Group(), sign = new Mesh(new PlaneGeometry(1.24, 1.24), new MeshBasicMaterial({ side: DoubleSide }));
    sign.name = name;
    // Seen from behind.
    sign.rotation.y = 0.2;
    sign.position.set(aside, up, ahead);
    world.add(sign);
    world.updateMatrixWorld(true);
    return sightLine(world)({ x: 0, y: 1.7, z: 0, s: 0, lateral: 0 }, 0, 0.9, 60);
  };
  expect(look('plates', 0, 2)).toBe(false);
  expect(look('plates', 0.6, 5)).toBe(false);
  // 14 m from a long lens a sign takes a quarter of the picture.
  expect(look('plates', -1.7, 14)).toBe(false);
  expect(look('plates', 1.7, 14)).toBe(false);
  // With others around the car the picture is twice as wide, and the car keeps to one side of the road.
  expect(look('plates', -3.2, 14)).toBe(false);
  expect(look('plates', 3.2, 14)).toBe(false);
  // Above the line to the car or below it, but still in the picture.
  expect(look('plates', 3.2, 22, 2.4)).toBe(false);
  expect(look('plates', 3.2, 22, -0.4)).toBe(false);
  expect(look('plates', 3.2, 22, 5)).toBe(true);
  // Outside of the picture, or so far away that it is small.
  expect(look('plates', 1.4, 2)).toBe(true);
  expect(look('plates', -5.4, 14)).toBe(true);
  expect(look('plates', 2, 40)).toBe(true);
  expect(look('rail', 0.9, 14)).toBe(true);
});

it('on a dirt road the arrow boards of the corners count as signs', () => {
  const look = (loose: boolean, aside: number): boolean => {
    const world = new Group(), boards = new InstancedMesh(new PlaneGeometry(1.7, 1.7), new MeshBasicMaterial({ side: DoubleSide }), 2);
    boards.name = 'boards';
    boards.setMatrixAt(0, new Matrix4().makeTranslation(0, 1.7, -8));
    boards.setMatrixAt(1, new Matrix4().makeTranslation(aside, 1.7, 4));
    world.add(boards);
    world.updateMatrixWorld(true);
    return sightLine(world, loose)({ x: 0, y: 1.7, z: 0, s: 0, lateral: 0 }, 0, 0.9, 40);
  };
  expect(look(true, 1.4)).toBe(false);
  expect(look(false, 1.4)).toBe(true);
  expect(look(true, 4)).toBe(true);
});

describe('operator', () => {
  it('keeps a car that passes at 160 km/h in the picture and about the same size', () => {
    const op = new Operator(), v = 45, dt = 1 / 60;
    let worst = 0;
    for (let z = -160; z < 160; z += v * dt) {
      // Eight metres away at the closest, aimed 0.07 s ahead like the cameraman does.
      op.update(8, -2, z + v * 0.07, 7, dt);
      const real = Math.atan2(8, z), error = Math.abs(((op.yaw - real + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      const wide = Math.atan(Math.tan((op.fov * Math.PI) / 360) * (16 / 9));
      worst = Math.max(worst, error / wide);
      expect(op.fov).toBeGreaterThanOrEqual(7);
      expect(op.fov).toBeLessThanOrEqual(50);
    }
    expect(worst).toBeLessThan(0.75);
  });
});

describe('recording', () => {
  it('a car put back on the road does not fly across the map', () => {
    const r = new StateRecorder(1, 10), out = makeCarState();
    [0, 1, 2, 300, 301].forEach((x, i) =>
      r.record(i * 4, (_, data, o) => {
        data.fill(0, o, o + out.length);
        data[o + S.x] = x;
        data[o + S.qw] = 1;
      }),
    );
    expect(r.sample(0, 1.5 / 30, out)[S.x]).toBeCloseTo(1.5);
    for (const u of [2.1, 2.4, 2.6, 2.9]) expect([2, 300]).toContain(r.sample(0, u / 30, out)[S.x]);
  });

  it('keeps the dirt a car had at every moment, and a real car gets it on gravel only', () => {
    const track = new Track(trackById('birch-hollow')), sim = new World(track), car = sim.addCar(gravelKit(carById('fjell'))), p = { x: 0, y: 0, z: 0 };
    const r = new StateRecorder(1, 30), out = makeCarState(), seen: number[] = [], tarmac = trackById('birch-hollow').tarmac![0];
    const drive = (from: number, ticks: number, at: number): void => {
      track.point(from, 0, p);
      car.place(track, p.x, p.z, track.yawAt(from), from);
      for (let i = 0; i < ticks; i++) {
        car.controls.throttle = 1;
        sim.step();
        r.record(at + i, (_, data, offset) => car.writeState(data, offset));
        seen.push(car.dirt);
      }
    };
    drive(480, 600, 0);
    const after = car.dirt;
    expect(after).toBeGreaterThan(0.005);
    expect(r.sample(0, 0, out)[S.dirt]).toBeLessThan(after * 0.1);
    expect(r.sample(0, 596 / 120, out)[S.dirt]).toBeCloseTo(seen[596], 6);
    expect(r.sample(0, 300 / 120, out)[S.dirt]).toBeCloseTo(seen[300], 6);
    drive((tarmac.from + tarmac.to) / 2, 120, 600);
    expect(car.dirt).toBeCloseTo(after, 5);
  });
  it('keeps contacts in order and finds those of one frame', () => {
    const log = new ImpactLog(), out: Impact[] = [];
    const hit = (time: number, speed: number, car = 0): void => void log.add({ type: 'impact', car, x: 0, y: 0, z: 0, impulse: 1, speed, with: 'barrier' }, time);
    // A scrape reports 120 contacts per second; a quarter is enough. A hard hit is always kept.
    for (let i = 0; i < 120; i++) hit(i / 120, 1);
    expect(log.list.length).toBeLessThan(35);
    hit(1.001, 9);
    hit(1.002, 1, 1);
    log.between(1, 1.01, out);
    expect(out.map((h) => [h.car, h.speed])).toEqual([[0, 9], [1, 1]]);
    log.between(5, 6, out);
    expect(out).toHaveLength(0);
    expect(log.add({ type: 'limiter', car: 0 }, 2)).toBeNull();
  });
});

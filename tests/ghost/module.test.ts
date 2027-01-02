import { describe, expect, it, vi } from 'vitest';
import { S } from '../../src/core/carstate';
import { shelf } from '../../src/ghost';
import { Game, ID, ghostAt, kept, settle, specOf, swift, track } from './game';
import { seen } from './view';

vi.mock('../../src/render/cars', () => import('./view'));
vi.mock('../../src/ghost/view', () => import('./view'));

describe('the best lap drives along', () => {
  it('from the line on, as soon as there is one, and a better one takes its place', async () => {
    const game = new Game(), piko = { ...specOf('piko'), paint: '#123456' };
    game.ghosts.meet('mine');
    await game.start(piko);
    const { now } = game.ghosts;
    await game.cross();
    expect([now.gap, seen.state]).toEqual([null, null]);

    await game.cross();
    expect([seen.car, seen.paint, now.name]).toEqual(['piko', '#123456', null]);
    const { laps, car } = game.ctx.focus;
    expect(laps.current).toBeLessThan(0.06);
    // Both have just crossed the line. The first lap came from the grid and was slower there.
    expect(ghostAt()).toBeGreaterThan(0.2);
    expect(ghostAt()).toBeLessThan(laps.current * 60);
    expect(now.gap).toBeLessThan(0.02);
    expect(now.gap).toBeGreaterThan(-0.3);
    expect([now.x, now.z]).toEqual([seen.state![S.x], seen.state![S.z]]);

    // On the way the gap is the difference between two clocks at the same spot.
    for (let i = 0; i < 120 * 30; i++) game.step();
    game.draw();
    expect(now.gap).not.toBeNull();
    const ahead = track.delta(car.ground.s, ghostAt());
    expect(Math.abs(ahead - now.gap! * car.speed)).toBeLessThan(Math.abs(ahead) * 0.35 + 0.5);

    const first = game.laps[0];
    await game.cross();
    expect(now.gap).toBeCloseTo(game.laps[1] - first, 2);
    await settle(600);
    expect(await kept('piko')).toBe(Math.round(Math.min(...game.laps) * 1000));
  });

  it('the one from the last visit is there at once, and the gap at the line is the difference of the lap times', async () => {
    const game = new Game();
    await shelf.keep(ID, 'piko', swift.ms, swift.file);
    game.ghosts.meet('mine');
    await game.start(specOf('piko'));
    await game.cross();
    expect(seen.car).toBe('piko');
    await game.cross();
    expect(game.laps[0] * 1000).toBeGreaterThan(swift.ms);
    expect(game.ghosts.now.gap).toBeCloseTo(game.laps[0] - swift.ms / 1000, 3);
    await settle(600);
    // A slower lap changes nothing.
    expect(await kept('piko')).toBe(swift.ms);
  });

  it('a new attempt, a replay and the end of the drive send it away', async () => {
    const game = new Game();
    await shelf.keep(ID, 'piko', swift.ms, swift.file);
    game.ghosts.meet('mine');
    await game.start(specOf('piko'));
    await game.cross();
    const { ctx, ghosts } = game, { now } = ghosts;
    expect(now.x).not.toBeNaN();
    Object.assign(ctx, { playback: {} });
    game.draw();
    expect([now.gap, now.x]).toEqual([null, NaN]);
    Object.assign(ctx, { playback: null });
    game.draw();
    expect(now.x).not.toBeNaN();
    ctx.session.restart();
    game.step();
    game.draw();
    expect([now.gap, now.x]).toEqual([null, NaN]);
    await game.cross();
    expect(now.x).not.toBeNaN();
    expect(Math.abs(now.gap!)).toBeLessThan(0.05);
    ghosts.onSessionEnd();
    expect([now.gap, now.x]).toEqual([null, NaN]);
    expect(ctx.scene.children).toHaveLength(0);
  });

  it('stands still between two steps: what is drawn belongs to one moment', async () => {
    const game = new Game();
    await shelf.keep(ID, 'piko', swift.ms, swift.file);
    game.ghosts.meet('mine');
    await game.start(specOf('piko'));
    await game.cross();
    const at = [0, 0.5, 1].map((alpha) => (game.draw(alpha), ghostAt()));
    expect(at[1] - at[0]).toBeCloseTo(at[2] - at[1], 2);
    expect(at[2] - at[0]).toBeCloseTo(seen.state![S.speed] / 120, 2);
  });
});

describe('which laps count', () => {
  it('those of a race do, but nobody drives along there', async () => {
    const game = new Game();
    await shelf.keep(ID, 'piko', 900_000, swift.file);
    game.ghosts.meet('mine');
    await game.start(specOf('piko'), 0.72, 1);
    expect(game.ctx.scene.children).toHaveLength(0);
    await game.cross(2);
    expect([game.ghosts.now.gap, seen.state]).toEqual([null, null]);
    await settle(600);
    expect(await kept('piko')).toBe(Math.round(game.laps[0] * 1000));
  });

  it('a car of the career has no ghost', async () => {
    const game = new Game();
    game.ghosts.meet('mine');
    await game.start({ ...specOf('piko'), id: 'piko~7-c1' });
    await game.cross(2);
    await settle(600);
    expect(game.laps).toHaveLength(1);
    expect(seen.state).toBeNull();
    expect(await shelf.unsent()).toEqual([]);
  });

  it('the wish holds for one drive', async () => {
    const game = new Game();
    await shelf.keep(ID, 'piko', swift.ms, swift.file);
    game.ghosts.meet('mine');
    await game.start(specOf('piko'));
    await game.start(specOf('piko'));
    await game.cross();
    expect(seen.state).toBeNull();
  });
});

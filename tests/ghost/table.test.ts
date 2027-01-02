import { describe, expect, it, vi } from 'vitest';
import { shelf } from '../../src/ghost';
import { T } from '../../src/i18n';
import { Game, ID, fake, settle, specOf, swift } from './game';
import { seen } from './view';

vi.mock('../../src/render/cars', () => import('./view'));
vi.mock('../../src/ghost/view', () => import('./view'));

describe('the table of times', () => {
  const lapWith = async (me: { nickname: string | null } | null, down = false): Promise<Game> => {
    fake.become(me);
    fake.add(ID, 'Quick One', 'piko', 1000);
    fake.down = down;
    const game = new Game();
    await game.start(specOf('piko'));
    await game.cross(2);
    await settle(2200);
    return game;
  };

  it.each([['a guest', null, false], ['somebody without a name', { nickname: null }, false], ['somebody without a connection', { nickname: 'Test' }, true]] as const)('a lap of %s waits in the browser', async (_, me, down) => {
    const game = await lapWith(me, down);
    expect(await shelf.unsent()).toHaveLength(1);
    expect(game.said).toEqual([]);
  });

  it('a lap of a player with a name goes there, and he reads his place', async () => {
    const game = await lapWith({ nickname: 'Test' });
    expect(game.said).toEqual([T.ghost.placed(2)]);
    expect(await shelf.unsent()).toEqual([]);
    expect((await fake.board(ID, 'piko'))?.top.map((r) => r.ms)).toEqual([1000, Math.round(game.laps[0] * 1000)]);
  });

  it('its best lap, or a chosen one in another car, drives along under its name', async () => {
    fake.add(ID, 'Quick One', 'piko', swift.ms, swift.file);
    fake.add(ID, 'Slow One', 'piko', swift.ms + 9000);
    const game = new Game();
    game.ghosts.meet('best');
    await game.start(specOf('rook'));
    // Nobody has driven a Rook here, and the player has no lap either.
    expect([game.said, game.ghosts.now.name]).toEqual([[], null]);
    game.ghosts.meet('best');
    await game.start(specOf('piko'));
    await game.cross();
    expect([game.ghosts.now.name, seen.car]).toEqual(['Quick One', 'piko']);
    const [row] = (await fake.board(ID, 'piko'))!.top;
    game.ghosts.meet('rival', { ...row, track: ID });
    await game.start(specOf('rook'));
    await game.cross(2);
    expect([game.ghosts.now.name, seen.car]).toEqual(['Quick One', 'piko']);
    expect(game.ghosts.now.gap).toBeCloseTo(game.laps.at(-1)! - swift.ms / 1000, 3);
  });

  it('a file that is none is missed aloud, and the own lap comes instead', async () => {
    await shelf.keep(ID, 'piko', swift.ms, swift.file);
    for (const file of [null, new Uint8Array([1, 2, 3]), swift.file.slice(0, 500)]) {
      fake.laps.length = 0;
      fake.add(ID, 'Quick One', 'piko', 1000, file);
      const game = new Game();
      game.ghosts.meet('best');
      await game.start(specOf('piko'));
      await game.cross();
      expect(game.said).toEqual([T.ghost.lost]);
      expect([game.ghosts.now.name, seen.car]).toEqual([null, 'piko']);
    }
  });

  it('an answer that comes after the drive is over belongs to nobody', async () => {
    fake.add(ID, 'Quick One', 'piko', swift.ms, swift.file);
    fake.delay = 60;
    const game = new Game();
    game.ghosts.meet('best');
    await game.start(specOf('piko'));
    game.ghosts.meet('none');
    await game.start(specOf('piko'));
    await settle(250);
    await game.cross();
    expect([game.ghosts.now.name, game.ghosts.now.gap, seen.state]).toEqual([null, null, null]);
    expect(game.ctx.scene.children).toHaveLength(0);
  });
});

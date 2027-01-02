import { describe, expect, it } from 'vitest';
import { GHOST_UNPACKED, openGhost, packGhost, type GhostHead } from '../src/ghost/file';

const head: GhostHead = { track: 'amber-pass', car: 'piko', paint: '#d96a1d', ms: 134_509, hz: 15, frames: 2018 };
const body = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) & 255);

describe('a ghost as a file', () => {
  it('comes back as it went in', async () => {
    const opened = await openGhost(await packGhost(head, 3, body));
    expect(opened).toEqual({ head, times: 3, body });
  });

  it('refuses what is not one: rubbish, a cut file, another format, a wrong head', async () => {
    const file = await packGhost(head, 1, body);
    expect(await openGhost(new Uint8Array())).toBeNull();
    expect(await openGhost(new TextEncoder().encode('hello'))).toBeNull();
    expect(await openGhost(file.subarray(0, file.length >> 1))).toBeNull();
    for (const wrong of [{ ms: 0 }, { ms: 1.5 }, { ms: -5 }, { hz: 1000 }, { frames: 1e9 }, { paint: 'red' }, { car: 7 }])
      expect(await openGhost(await packGhost({ ...head, ...wrong } as GhostHead, 1, body)), JSON.stringify(wrong)).toBeNull();
  });

  it('does not let a small file blow up', async () => {
    const bomb = await packGhost(head, 1, new Uint8Array(GHOST_UNPACKED * 4));
    expect(bomb.length).toBeLessThan(20_000);
    expect(await openGhost(bomb)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { pack, replace, unpack } from '../../src/career/backup';
import { newCareer } from '../../src/career/state';

/** What the page storage does, with a limit to hit. */
class Shelf {
  readonly box = new Map<string, string>();
  constructor(entries: Record<string, string> = {}, public room = Infinity) {
    for (const [k, v] of Object.entries(entries)) this.box.set(k, v);
  }
  get length(): number {
    return this.box.size;
  }
  key(i: number): string | null {
    return [...this.box.keys()][i] ?? null;
  }
  getItem(k: string): string | null {
    return this.box.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    if (v.length > this.room) throw new Error('QuotaExceededError');
    this.box.set(k, v);
  }
  removeItem(k: string): void {
    this.box.delete(k);
  }
}

const career = { ...newCareer(7), day: 12, credits: 4321 };
const full = {
  'sunset-gt.career': JSON.stringify(career),
  'sunset-gt.settings': '{"look":"1999"}',
  'sunset-gt.best.amber-pass.piko': '134.509',
  'someone-else': 'keep me',
};

describe('Save file', () => {
  it('carries the career, records and settings to an empty browser', () => {
    const there = new Shelf({ 'someone-else': 'theirs' });
    expect(replace(there, unpack(pack(new Shelf(full)))!)).toBe(true);
    expect(Object.fromEntries(there.box)).toEqual({ ...full, 'someone-else': 'theirs' });
  });

  it('replaces what was there, not mixes with it', () => {
    const there = new Shelf({ 'sunset-gt.best.neon-bay.rook': '70', 'sunset-gt.career': '{"version":1}' });
    replace(there, unpack(pack(new Shelf(full)))!);
    expect(there.getItem('sunset-gt.best.neon-bay.rook')).toBeNull();
    expect(JSON.parse(there.getItem('sunset-gt.career')!)).toMatchObject({ day: 12, credits: 4321 });
  });

  it('leaves the old save alone when the browser refuses the new one', () => {
    const there = new Shelf({ 'sunset-gt.career': '{"a":1}', 'sunset-gt.muted': 'true' });
    const before = Object.fromEntries(there.box);
    there.room = 40;
    expect(replace(there, unpack(pack(new Shelf(full)))!)).toBe(false);
    expect(Object.fromEntries(there.box)).toEqual(before);
  });

  it('skips entries that cannot be read', () => {
    expect(unpack(pack(new Shelf({ ...full, 'sunset-gt.quick': '{oops' })))).not.toHaveProperty('quick');
  });

  it('refuses files that are not a save, or a career from a newer game', () => {
    const file = (data: unknown, more = {}): string => JSON.stringify({ game: 'sunset-gt', version: 1, data, ...more });
    expect(unpack(file({ muted: true }))).toEqual({ muted: true });
    for (const bad of ['', 'null', '[]', 'photo', '{"game":"other","version":1,"data":{"a":1}}', file({}), file([1]), file(null), file({ muted: true }, { version: 2 }), file({ career: { ...career, version: 99 } }), file({ career: 'x' })])
      expect(unpack(bad), bad.slice(0, 60)).toBeNull();
  });
});

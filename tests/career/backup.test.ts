import { describe, expect, it } from 'vitest';
import { pack, progress, putProgress, replace, unpack } from '../../src/career/backup';
import { newCareer } from '../../src/career/state';
import { Shelf } from '../net-kit';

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

  it('has nothing about the cloud in it, takes nothing of it from a file, and leaves alone what this browser knows', () => {
    const base = { 'sunset-gt.cloud.base': '{"revision":3}' };
    expect(pack(new Shelf({ ...full, ...base }))).not.toContain('cloud');
    const file = JSON.stringify({ game: 'sunset-gt', version: 1, data: { muted: true, 'cloud.base': { revision: 9 } } });
    const there = new Shelf({ ...full, ...base });
    replace(there, unpack(file)!);
    expect(Object.fromEntries(there.box)).toEqual({ ...base, 'sunset-gt.muted': 'true', 'someone-else': 'keep me' });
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

describe('Progress', () => {
  it('is the career and the lap records, as far as they can be read', () => {
    const odd = { 'sunset-gt.best.a.b': '"x"', 'sunset-gt.best.a.c': '-1', 'sunset-gt.best.a.d': '{', 'sunset-gt.raced': 'true', 'sunset-gt.career.damaged': '{}' };
    expect(progress(new Shelf({ ...full, ...odd }))).toEqual({ career, 'best.amber-pass.piko': 134.509 });
    expect(progress(new Shelf({ 'sunset-gt.career': 'null' }))).toEqual({});
  });

  it('comes in place of the old one and leaves everything else, or nothing happens at all', () => {
    const there = new Shelf(full), before = Object.fromEntries(there.box);
    there.room = 10;
    expect(putProgress(there, { career })).toBe(false);
    there.room = Infinity;
    expect(Object.fromEntries(there.box)).toEqual(before);
    expect(putProgress(there, { 'best.neon-bay.nori': 120 })).toBe(true);
    expect(Object.fromEntries(there.box)).toEqual({ 'sunset-gt.settings': '{"look":"1999"}', 'someone-else': 'keep me', 'sunset-gt.best.neon-bay.nori': '120' });
  });
});

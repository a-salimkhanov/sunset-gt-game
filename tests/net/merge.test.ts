import { describe, expect, it } from 'vitest';
import { newCareer } from '../../src/career/state';
import { joined, merge, sum, type Base } from '../../src/net/merge';
import type { Progress } from '../../src/net/types';
import { played } from '../net-kit';

const A = played(1, 3), A2 = played(1, 5), A3 = played(1, 6), B = played(2, 9), fresh = newCareer(7);
const has = (career: unknown, more: Progress = {}): Progress => ({ ...(career !== undefined && { career }), ...more });
const since = (career: unknown, more: Partial<Base> = {}): Base => ({ career: sum(career), sent: [], chosen: false, ...more });
const lost = undefined;

describe('The stand-in for a save', () => {
  it('is the same for the same progress, in any order, and another one for any other', () => {
    expect(sum({ a: 1, b: { c: [1, 2], d: null } })).toBe(sum({ b: { d: null, c: [1, 2] }, a: 1 }));
    expect(sum(JSON.parse(JSON.stringify(A)))).toBe(sum(A));
    expect(new Set([undefined, {}, [], A, A2, { ...A, credits: 1 }, { ...A, seed: 2 }, 'x', 0].map(sum)).size).toBe(9);
  });
});

describe('Two saves that meet for the first time', () => {
  it('take the one that is there', () => {
    expect(merge(has(A), {}, null)).toEqual(has(A));
    expect(merge({}, has(A), null)).toEqual(has(A));
    expect(merge({}, {}, null)).toEqual({});
  });

  it('do not ask about a career nobody has played yet', () => {
    expect(merge(has(fresh), has(A), null)).toEqual(has(A));
    expect(merge(has(A), has(fresh), null)).toEqual(has(A));
  });

  it('do not ask when both are the same, and ask when they are not', () => {
    expect(merge(has(A), has(JSON.parse(JSON.stringify(A))), null)).toEqual(has(A));
    expect(merge(has(A), has(A2), null)).toBe('ask');
    expect(merge(has(A), has(B), null)).toBe('ask');
  });

  it('always keep the faster lap of both', () => {
    const own = has(A, { 'best.x.piko': 10, 'best.x.nori': 30 }), cloud = has(A, { 'best.x.piko': 11, 'best.x.nori': 20, 'best.y.rook': 5 });
    const both = { 'best.x.piko': 10, 'best.x.nori': 20, 'best.y.rook': 5 };
    expect(merge(own, cloud, null)).toEqual(has(A, both));
    expect(merge({ ...own, career: undefined }, cloud, null)).toEqual(has(A, both));
    expect(joined(undefined, own, cloud)).toEqual(both);
    expect(joined(undefined, { 'best.x.piko': -1, 'best.x.nori': 'x' } as Progress, {})).toEqual({});
  });
});

describe('Two saves with a past in common', () => {
  it('go on with the one that was played', () => {
    expect(merge(has(A2), has(A), since(A))).toEqual(has(A2));
    expect(merge(has(A), has(A2), since(A))).toEqual(has(A2));
    expect(merge(has(A2), has(A3), since(A))).toBe('ask');
  });

  it('know a save that arrived without an answer', () => {
    expect(merge(has(A3), has(A2), since(A, { sent: [sum(A2)] }))).toEqual(has(A3));
  });

  it('follow a career that was erased or begun anew on purpose', () => {
    expect(merge({}, has(A), since(A, { chosen: true }))).toEqual({});
    expect(merge(has(fresh), has(A), since(A, { chosen: true }))).toEqual(has(fresh));
    expect(merge(has(A), {}, since(A))).toEqual({});
    // But not over what was played elsewhere in the meantime.
    expect(merge({}, has(A2), since(A, { chosen: true }))).toEqual(has(A2));
  });

  it('bring back a career that the browser has lost', () => {
    expect(merge(has(lost), has(A), since(A))).toEqual(has(A));
    expect(merge(has(fresh), has(A), since(A))).toEqual(has(A));
    expect(merge(has(B), has(A), since(A))).toBe('ask');
  });
});

describe('A save from a newer game', () => {
  it('is not touched', () => {
    for (const base of [null, since(A)]) expect(merge(has(A), has({ ...A2, version: 99 }), base)).toBe('newer');
    expect(merge({}, has({ broken: true }), null)).toBe('newer');
  });
});

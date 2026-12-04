import { afterEach, describe, expect, it } from 'vitest';

import {
  bootHoldCount,
  countBootReady,
  holdBoot,
  isBootDismissed,
  isBootSettled,
  markBootReady,
  noteBootPath,
  releaseBoot,
  resetBootReadyForTests,
} from '../boot-ready';

const GATES = ['page', 'fonts'] as const;

afterEach(() => {
  resetBootReadyForTests();
});

describe('boot ready', () => {
  it('stays open until every required gate has reported', () => {
    expect(isBootSettled(GATES)).toBe(false);
    markBootReady('page');
    expect(isBootSettled(GATES)).toBe(false);
    markBootReady('fonts');
    expect(countBootReady(GATES)).toBe(2);
    expect(isBootSettled(GATES)).toBe(true);
  });

  it('stays open while a screen still holds, then opens when that screen releases', () => {
    markBootReady('page');
    markBootReady('fonts');
    holdBoot('home-screen');
    expect(bootHoldCount()).toBe(1);
    expect(isBootSettled(GATES)).toBe(false);
    releaseBoot('home-screen');
    expect(isBootSettled(GATES)).toBe(true);
  });

  it('closes once the person leaves the opening screen', () => {
    noteBootPath('/en/dho/el-antipartido/messages');
    holdBoot('messages-list');
    expect(isBootDismissed()).toBe(false);
    noteBootPath('/en/dho/el-antipartido/members');
    expect(isBootDismissed()).toBe(true);
  });

  it('ignores a second report of the same gate', () => {
    markBootReady('page');
    markBootReady('page');
    expect(countBootReady(['page'])).toBe(1);
  });
});

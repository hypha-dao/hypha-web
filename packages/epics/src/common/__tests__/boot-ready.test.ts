import { afterEach, describe, expect, it } from 'vitest';

import {
  bootCriticalHoldCount,
  bootHoldCount,
  bootSplashShouldLeave,
  countBootReady,
  dismissBoot,
  holdBoot,
  isBootDismissed,
  isBootSettled,
  markBootReady,
  noteBootPath,
  releaseBoot,
  resetBootReadyForTests,
  subscribeBootReady,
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

  it('keeps the splash up when the opening path redirects', () => {
    noteBootPath('/en');
    holdBoot('root-entry');
    expect(isBootDismissed()).toBe(false);
    noteBootPath('/en/dho/hypha-energy');
    expect(isBootDismissed()).toBe(false);
    expect(bootHoldCount()).toBe(1);
  });

  it('keeps an ordinary hold until the opening budget, then lets the screen paint', () => {
    expect(
      bootSplashShouldLeave({
        forced: false,
        gatesReady: true,
        holds: 1,
        contentBudgetElapsed: false,
      }),
    ).toBe(false);
    expect(
      bootSplashShouldLeave({
        forced: false,
        gatesReady: false,
        holds: 3,
        contentBudgetElapsed: true,
      }),
    ).toBe(true);
  });

  it('does not lift a critical hold for the safety timer or the opening budget', () => {
    expect(
      bootSplashShouldLeave({
        forced: true,
        gatesReady: true,
        holds: 1,
        criticalHolds: 1,
        contentBudgetElapsed: true,
      }),
    ).toBe(false);
  });

  it('lifts an ordinary hold on the safety timer', () => {
    expect(
      bootSplashShouldLeave({
        forced: true,
        gatesReady: false,
        holds: 2,
        criticalHolds: 0,
      }),
    ).toBe(true);
  });

  it('tracks the root redirect separately from screen fetches', () => {
    holdBoot('home-screen');
    holdBoot('root-entry', true);
    expect(bootHoldCount()).toBe(2);
    expect(bootCriticalHoldCount()).toBe(1);
    releaseBoot('root-entry');
    expect(bootCriticalHoldCount()).toBe(0);
    expect(bootHoldCount()).toBe(1);
  });

  it('notifies listeners when the splash dismisses so covered skeletons can paint', () => {
    let calls = 0;
    const stop = subscribeBootReady(() => {
      calls += 1;
    });
    dismissBoot();
    expect(isBootDismissed()).toBe(true);
    expect(calls).toBe(1);
    dismissBoot();
    expect(calls).toBe(1);
    stop();
  });

  it('lifts the splash once nothing is holding', () => {
    expect(
      bootSplashShouldLeave({ forced: false, gatesReady: true, holds: 0 }),
    ).toBe(true);
    expect(
      bootSplashShouldLeave({ forced: true, gatesReady: false, holds: 0 }),
    ).toBe(true);
    expect(
      bootSplashShouldLeave({ forced: false, gatesReady: false, holds: 0 }),
    ).toBe(false);
  });

  it('ignores a second report of the same gate', () => {
    markBootReady('page');
    markBootReady('page');
    expect(countBootReady(['page'])).toBe(1);
  });
});

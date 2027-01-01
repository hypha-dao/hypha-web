import { afterEach, describe, expect, it } from 'vitest';

import {
  bootCoversScreen,
  bootHoldCount,
  bootLeavesOnServerPaint,
  bootOpenedOnServerPaint,
  bootSplashShouldLeave,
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

  it('keeps the splash up when the opening path redirects', () => {
    noteBootPath('/en');
    holdBoot('root-entry');
    expect(isBootDismissed()).toBe(false);
    noteBootPath('/en/dho/hypha-energy');
    expect(isBootDismissed()).toBe(false);
    expect(bootHoldCount()).toBe(1);
  });

  it('does not lift the splash over an active hold, even after the safety timer', () => {
    expect(
      bootSplashShouldLeave({ forced: true, gatesReady: true, holds: 1 }),
    ).toBe(false);
    expect(
      bootSplashShouldLeave({ forced: false, gatesReady: true, holds: 1 }),
    ).toBe(false);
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

describe('screens the opening frame leaves with the server HTML', () => {
  it.each([
    '/en/dho/hypha-platform',
    '/en/dho/hypha-platform/overview',
    '/pt/dho/hypha-platform/agreements/proposal/ratify-compass',
    '/en/network',
    '/de/network/exchange',
  ])('%s is painted by the server', (pathname) => {
    expect(bootLeavesOnServerPaint(pathname)).toBe(true);
  });

  it.each([
    '',
    '/',
    '/en',
    '/en/home',
    '/en/messages',
    '/en/my-wallet',
    '/en/my-spaces',
    '/en/profile/someone',
    '/en/networking',
    '/en/dho',
    '/dho/hypha-platform/overview',
    '/wl/7/en/overview',
  ])('%s keeps waiting for the browser', (pathname) => {
    expect(bootLeavesOnServerPaint(pathname)).toBe(false);
  });

  // No `window` in this file: these are the server's answers, from the path
  // it renders. The browser's first render gives the same ones from the
  // address of the document.
  it('the server renders a space with its masks, not blank under the frame', () => {
    expect(bootOpenedOnServerPaint('/en/dho/hypha-platform/overview')).toBe(
      true,
    );
    expect(bootCoversScreen('/en/dho/hypha-platform/overview')).toBe(false);
  });

  it('the server renders Home blank under the frame, as before', () => {
    expect(bootOpenedOnServerPaint('/en/home')).toBe(false);
    expect(bootCoversScreen('/en/home')).toBe(true);
    expect(bootCoversScreen(null)).toBe(true);
  });
});

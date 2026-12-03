import { describe, expect, it } from 'vitest';
import {
  FOCUS_MOBILE_ROOT_SLOTS,
  isAppMenuItemVisible,
  splitFocusMobileSections,
} from '../app-layout-mode';

describe('isAppMenuItemVisible', () => {
  it('keeps every app menu in complete', () => {
    expect(isAppMenuItemVisible('complete', '/en/home')).toBe(true);
    expect(isAppMenuItemVisible('complete', '/en/messages')).toBe(true);
    expect(isAppMenuItemVisible('complete', '/en/my-wallet')).toBe(true);
    expect(isAppMenuItemVisible('complete', '/en/my-spaces')).toBe(true);
    expect(isAppMenuItemVisible('complete', '/en/network')).toBe(true);
  });

  it('drops only network in expanded', () => {
    expect(isAppMenuItemVisible('expanded', '/en/home')).toBe(true);
    expect(isAppMenuItemVisible('expanded', '/en/messages')).toBe(true);
    expect(isAppMenuItemVisible('expanded', '/en/my-wallet')).toBe(true);
    expect(isAppMenuItemVisible('expanded', '/en/my-spaces')).toBe(true);
    expect(isAppMenuItemVisible('expanded', '/en/network')).toBe(false);
    expect(isAppMenuItemVisible('expanded', '/en/network/exchange')).toBe(
      false,
    );
  });

  it('hides the app menu in focus and leaves other links alone', () => {
    expect(isAppMenuItemVisible('focus', '/en/home')).toBe(false);
    expect(isAppMenuItemVisible('focus', '/en/messages')).toBe(false);
    expect(isAppMenuItemVisible('focus', '/en/my-wallet')).toBe(false);
    expect(isAppMenuItemVisible('focus', '/en/my-spaces')).toBe(false);
    expect(isAppMenuItemVisible('focus', '/en/network')).toBe(false);
    expect(isAppMenuItemVisible('focus', '/en/profile/member-sentinel')).toBe(
      true,
    );
  });
});

describe('splitFocusMobileSections', () => {
  it('puts the first screens on the root bar and the rest in the secondary menu', () => {
    const items = [
      'overview',
      'energy',
      'wallet',
      'messages',
      'coherence',
      'agreements',
      'treasury',
      'members',
    ].map((key) => ({ key }));

    const { root, more } = splitFocusMobileSections(items);

    expect(root.map((item) => item.key)).toEqual([
      'overview',
      'energy',
      'wallet',
      'messages',
      'coherence',
    ]);
    expect(more.map((item) => item.key)).toEqual([
      'agreements',
      'treasury',
      'members',
    ]);
    expect(root).toHaveLength(FOCUS_MOBILE_ROOT_SLOTS);
  });

  it('follows a different screen order into the root bar', () => {
    const items = [
      'treasury',
      'members',
      'agreements',
      'overview',
      'coherence',
      'quests',
    ].map((key) => ({ key }));

    const { root, more } = splitFocusMobileSections(items);

    expect(root.map((item) => item.key)).toEqual([
      'treasury',
      'members',
      'agreements',
      'overview',
      'coherence',
    ]);
    expect(more.map((item) => item.key)).toEqual(['quests']);
  });

  it('keeps a short menu entirely on the root bar', () => {
    const items = [{ key: 'overview' }, { key: 'members' }];
    expect(splitFocusMobileSections(items)).toEqual({
      root: items,
      more: [],
    });
  });
});

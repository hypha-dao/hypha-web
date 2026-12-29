import { describe, expect, it } from 'vitest';

import {
  getDhoSpaceSlugFromPathname,
  isDhoSpacePath,
  routeSpaceSlugFromLocation,
} from '../get-dho-space-slug-from-pathname';
import {
  isMemberHomeFeedPath,
  isMemberHomePath,
  isNetworkAiPath,
} from '../use-is-space-context';

describe('isMemberHomePath', () => {
  it('matches Home and its SEE ALL pages so short lists keep the sticky footer shell', () => {
    expect(isMemberHomePath('/en/home')).toBe(true);
    expect(isMemberHomePath('/en/home/')).toBe(true);
    expect(isMemberHomePath('/en/home/proposals')).toBe(true);
    expect(isMemberHomePath('/en/home/calls')).toBe(true);
    expect(isMemberHomePath('/en/home/signals')).toBe(true);
    expect(isMemberHomePath('/en/home/adventures')).toBe(true);
    expect(isMemberHomePath('/pt/my-dashboard')).toBe(true);
    expect(isMemberHomePath('/pt/my-dashboard/attention')).toBe(true);
  });

  it('does not match other member surfaces', () => {
    expect(isMemberHomePath('/en/messages')).toBe(false);
    expect(isMemberHomePath('/en/my-spaces')).toBe(false);
    expect(isMemberHomePath('/en/network')).toBe(false);
    expect(isMemberHomePath('/en/dho/hypha/home')).toBe(false);
    expect(isMemberHomePath(null)).toBe(false);
  });

  it('keeps SEE ALL Home pages on the Network AI shell', () => {
    expect(isNetworkAiPath('/en/home/proposals')).toBe(true);
  });
});

describe('isMemberHomeFeedPath', () => {
  it('matches only the Home feed, not SEE ALL list pages', () => {
    expect(isMemberHomeFeedPath('/en/home')).toBe(true);
    expect(isMemberHomeFeedPath('/en/home/')).toBe(true);
    expect(isMemberHomeFeedPath('/pt/my-dashboard')).toBe(true);
    expect(isMemberHomeFeedPath('/en/home/proposals')).toBe(false);
    expect(isMemberHomeFeedPath('/en/home/calls')).toBe(false);
    expect(isMemberHomeFeedPath('/en/home/signals')).toBe(false);
    expect(isMemberHomeFeedPath(null)).toBe(false);
  });
});

describe('getDhoSpaceSlugFromPathname', () => {
  it('extracts slug from proposal create paths', () => {
    expect(
      getDhoSpaceSlugFromPathname(
        '/en/dho/treetop/agreements/create/change-voting-method',
      ),
    ).toBe('treetop');
  });
});

describe('routeSpaceSlugFromLocation', () => {
  it('prefers the DHO pathname over params.id', () => {
    expect(
      routeSpaceSlugFromLocation({
        pathname: '/en/dho/treetop/agreements',
        paramId: 'other',
      }),
    ).toBe('treetop');
  });

  it('ignores a stale params.id on Network and Home', () => {
    expect(
      routeSpaceSlugFromLocation({
        pathname: '/en/network',
        paramId: 'hypha-energy',
      }),
    ).toBe('');
    expect(
      routeSpaceSlugFromLocation({
        pathname: '/en/home',
        paramId: 'hypha-energy',
      }),
    ).toBe('');
    expect(isDhoSpacePath('/en/network')).toBe(false);
  });

  it('allows params.id only while still on a DHO route', () => {
    expect(
      routeSpaceSlugFromLocation({
        pathname: '/en/dho',
        paramId: 'treetop',
      }),
    ).toBe('treetop');
  });
});

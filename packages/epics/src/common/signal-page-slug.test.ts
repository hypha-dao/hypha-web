import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  consumeSkipSignalArrivalOpen,
  openSignalThreadSlug,
  skipNextSignalArrivalOpen,
  signalPageSlugFromPath,
} from './signal-page-slug';

describe('signalPageSlugFromPath', () => {
  it('reads the slug on a signal page', () => {
    expect(signalPageSlugFromPath('/en/dho/hypha/coherence/signal/coh-1')).toBe(
      'coh-1',
    );
    expect(
      signalPageSlugFromPath('/en/dho/hypha/coherence/signal/a%20b/'),
    ).toBe('a b');
  });

  it('is null elsewhere', () => {
    expect(signalPageSlugFromPath('/en/dho/hypha/coherence')).toBeNull();
    expect(signalPageSlugFromPath('/en/dho/hypha/overview')).toBeNull();
    expect(signalPageSlugFromPath(null)).toBeNull();
  });
});

describe('openSignalThreadSlug', () => {
  const page = '/en/dho/hypha/coherence/signal/coh-1';
  const base = {
    inCoherenceMode: true,
    slug: 'coh-1',
    channel: null,
    itemHref: null,
  };

  it('keeps a thread tagged as a signal', () => {
    expect(openSignalThreadSlug({ ...base, channel: 'signal' })).toBe('coh-1');
  });

  it('keeps an untagged thread whose item link is the signal page', () => {
    expect(openSignalThreadSlug({ ...base, itemHref: page })).toBe('coh-1');
  });

  it('drops quest, pipeline and untagged proposal threads', () => {
    expect(openSignalThreadSlug({ ...base, channel: 'quest' })).toBeNull();
    expect(openSignalThreadSlug({ ...base, channel: 'pipeline' })).toBeNull();
    expect(
      openSignalThreadSlug({
        ...base,
        itemHref: '/en/dho/hypha/agreements/proposal/coh-1',
      }),
    ).toBeNull();
    expect(openSignalThreadSlug(base)).toBeNull();
  });

  it('is null outside coherence mode or without a slug', () => {
    expect(
      openSignalThreadSlug({ ...base, itemHref: page, inCoherenceMode: false }),
    ).toBeNull();
    expect(
      openSignalThreadSlug({ ...base, itemHref: page, slug: ' ' }),
    ).toBeNull();
  });
});

describe('skip arrival open after a logo tap', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-11T12:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('skips once for the tapped signal only', () => {
    skipNextSignalArrivalOpen('/en/dho/s/coherence/signal/a');
    expect(consumeSkipSignalArrivalOpen('b')).toBe(false);
    skipNextSignalArrivalOpen('/en/dho/s/coherence/signal/a');
    expect(consumeSkipSignalArrivalOpen('a')).toBe(true);
    expect(consumeSkipSignalArrivalOpen('a')).toBe(false);
  });
  it('expires after thirty seconds', () => {
    skipNextSignalArrivalOpen('/en/dho/s/coherence/signal/a');
    vi.setSystemTime(new Date('2026-12-11T12:00:31Z'));
    expect(consumeSkipSignalArrivalOpen('a')).toBe(false);
  });
  it('ignores non-signal links', () => {
    skipNextSignalArrivalOpen('/en/dho/s/coherence');
    expect(consumeSkipSignalArrivalOpen('a')).toBe(false);
  });
});

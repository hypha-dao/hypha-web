import { describe, expect, it } from 'vitest';
import { signalPageSlugFromPath } from './signal-page-slug';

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

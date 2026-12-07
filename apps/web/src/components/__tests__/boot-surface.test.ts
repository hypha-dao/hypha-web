import { describe, expect, it } from 'vitest';

import { resolveBootSurface } from '../boot-surface';

describe('resolveBootSurface', () => {
  it('treats the locale root as the Hypha splash', () => {
    expect(resolveBootSurface('/en')).toEqual({ kind: 'root' });
    expect(resolveBootSurface('/en/home')).toEqual({ kind: 'root' });
    expect(resolveBootSurface('/en/network')).toEqual({ kind: 'root' });
  });

  it('treats a space URL as the space splash', () => {
    expect(resolveBootSurface('/en/dho/hypha-energy')).toEqual({
      kind: 'space',
      slug: 'hypha-energy',
    });
    expect(resolveBootSurface('/pt/dho/commercial-energy-hub/signals')).toEqual(
      {
        kind: 'space',
        slug: 'commercial-energy-hub',
      },
    );
  });
});

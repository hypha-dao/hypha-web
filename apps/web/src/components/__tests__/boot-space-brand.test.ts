// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import { readBootSpaceBrand, writeBootSpaceBrand } from '../boot-space-brand';

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

describe('boot space brand cache', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: memoryStorage(),
    });
  });

  it('stores and returns the mark for the same slug', () => {
    writeBootSpaceBrand({
      slug: 'Hypha-Energy',
      title: 'Hypha Energy',
      logoUrl: 'https://cdn.example/logo.png',
    });

    expect(readBootSpaceBrand('hypha-energy')).toEqual({
      slug: 'Hypha-Energy',
      title: 'Hypha Energy',
      logoUrl: 'https://cdn.example/logo.png',
    });
  });

  it('does not return a mark for a different slug', () => {
    writeBootSpaceBrand({
      slug: 'alpha',
      title: 'Alpha',
      logoUrl: 'https://cdn.example/a.png',
    });

    expect(readBootSpaceBrand('beta')).toBeNull();
  });
});

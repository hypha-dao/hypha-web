// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';

import {
  bootSpaceDisplayName,
  bootSpaceLogoForSplash,
  isLegacySpaceAvatarUrl,
  LEGACY_SPACE_AVATAR_PATH,
  readBootSpaceBrand,
  writeBootSpaceBrand,
} from '../boot-space-brand';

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

  it('strips the legacy Hypha placeholder from stored and read logos', () => {
    writeBootSpaceBrand({
      slug: 'el-antipartido',
      title: 'El Antipartido',
      logoUrl: LEGACY_SPACE_AVATAR_PATH,
    });

    expect(readBootSpaceBrand('el-antipartido')).toEqual({
      slug: 'el-antipartido',
      title: 'El Antipartido',
      logoUrl: '',
    });
  });

  it('treats a previously cached legacy logo as absent on read', () => {
    window.localStorage.setItem(
      'hypha:boot-space-brand:v1',
      JSON.stringify({
        slug: 'el-antipartido',
        title: 'El Antipartido',
        logoUrl: LEGACY_SPACE_AVATAR_PATH,
      }),
    );

    expect(readBootSpaceBrand('el-antipartido')?.logoUrl).toBe('');
  });
});

describe('legacy space avatar helpers', () => {
  it('detects the platform placeholder path', () => {
    expect(isLegacySpaceAvatarUrl(LEGACY_SPACE_AVATAR_PATH)).toBe(true);
    expect(isLegacySpaceAvatarUrl('')).toBe(true);
    expect(isLegacySpaceAvatarUrl(null)).toBe(true);
    expect(bootSpaceLogoForSplash(LEGACY_SPACE_AVATAR_PATH)).toBeNull();
    expect(bootSpaceLogoForSplash('https://cdn.example/mark.png')).toBe(
      'https://cdn.example/mark.png',
    );
  });

  it('humanizes a slug until the real title arrives', () => {
    expect(bootSpaceDisplayName(null, 'el-antipartido')).toBe('El Antipartido');
    expect(bootSpaceDisplayName('  El Antipartido  ', 'el-antipartido')).toBe(
      'El Antipartido',
    );
  });
});

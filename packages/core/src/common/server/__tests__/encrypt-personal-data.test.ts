import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  decryptPersonalData,
  encryptPersonalData,
} from '../encrypt-personal-data';

/** Other bytes on each call, and the same ones on each run. */
const random = vi.hoisted(() => ({ calls: 0 }));
vi.mock('node:crypto', async (original) => ({
  ...(await original<typeof import('node:crypto')>()),
  randomBytes: (size: number) => Buffer.alloc(size, (random.calls += 1)),
}));

const place = { purpose: 'test-email', owner: '7:did:privy:guest' };
const EMAIL = 'guest@example.test';

beforeEach(() => {
  random.calls = 0;
  vi.stubEnv('PERSONAL_DATA_ENCRYPTION_KEY', 'a1'.repeat(32));
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('personal data', () => {
  it('is read back only where it was stored, and looks different each time', () => {
    const stored = encryptPersonalData(EMAIL, place);
    expect(stored).toMatch(/^v1\.[\w-]+$/);
    expect(stored).not.toContain(EMAIL);
    expect(encryptPersonalData(EMAIL, place)).not.toBe(stored);
    expect(decryptPersonalData(stored, place)).toBe(EMAIL);
    expect(
      decryptPersonalData(stored, { ...place, owner: '7:did:privy:other' }),
    ).toBeNull();
    expect(
      decryptPersonalData(stored, { ...place, purpose: 'other' }),
    ).toBeNull();
  });

  it('is not readable with another key, changed, or when it was never encrypted', () => {
    const stored = encryptPersonalData(EMAIL, place);
    const changed =
      stored.slice(0, 10) + (stored[10] === 'A' ? 'B' : 'A') + stored.slice(11);
    for (const value of [changed, EMAIL, '', 'v1.', 'v1.AAAA', `${stored}.x`])
      expect(decryptPersonalData(value, place)).toBeNull();
    vi.stubEnv('PERSONAL_DATA_ENCRYPTION_KEY', 'b2'.repeat(32));
    expect(decryptPersonalData(stored, place)).toBeNull();
  });

  it.each(['', 'short', 'z'.repeat(64)])(
    'is never stored without a good key (%j)',
    (key) => {
      vi.stubEnv('PERSONAL_DATA_ENCRYPTION_KEY', key);
      expect(() => encryptPersonalData(EMAIL, place)).toThrow(
        'PERSONAL_DATA_ENCRYPTION_KEY',
      );
    },
  );
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

// A fixed UUIDv7 sequence: no real randomness and no clock in these tests.
const uuid = vi.hoisted(() => ({ next: [] as string[] }));
vi.mock('uuid', () => ({
  v7: () => {
    const value = uuid.next.shift();
    if (!value) throw new Error('no UUID left in the test sequence');
    return value;
  },
}));

import { encodeTypeIdSuffix, newSignalSlug } from '../signal-id';
import { schemaUpdateCoherenceSignalBySlug } from '../validation';

// The valid vectors of the TypeID specification 0.3.0 (spec/valid.yml), suffix only.
const VECTORS: Array<[string, string]> = [
  ['00000000-0000-0000-0000-000000000000', '00000000000000000000000000'],
  ['00000000-0000-0000-0000-000000000001', '00000000000000000000000001'],
  ['00000000-0000-0000-0000-00000000000a', '0000000000000000000000000a'],
  ['00000000-0000-0000-0000-000000000010', '0000000000000000000000000g'],
  ['00000000-0000-0000-0000-000000000020', '00000000000000000000000010'],
  ['ffffffff-ffff-ffff-ffff-ffffffffffff', '7zzzzzzzzzzzzzzzzzzzzzzzzz'],
  ['0110c853-1d09-52d8-d73e-1194e95b5f19', '0123456789abcdefghjkmnpqrs'],
  ['01890a5d-ac96-774b-bcce-b302099a8057', '01h455vb4pex5vsknk084sn02q'],
];

/** UUIDv7 values in creation order (same millisecond, then later ones). */
const ORDERED_V7 = [
  '01890a5d-ac96-774b-bcce-b302099a8057',
  '01890a5d-ac96-774b-bcce-b302099a8058',
  '01890a5d-ac97-7000-8000-000000000000',
  '0193b2c4-0000-7000-8000-000000000000',
];

beforeEach(() => {
  uuid.next = [];
});

describe('signal ids', () => {
  it.each(VECTORS)('encodes %s as the TypeID suffix %s', (value, suffix) => {
    expect(encodeTypeIdSuffix(value)).toBe(suffix);
  });

  it('refuses what is not a UUID', () => {
    expect(() => encodeTypeIdSuffix('not-a-uuid')).toThrow();
  });

  it('makes a new slug of `signal_` and the encoded UUIDv7', () => {
    uuid.next = ['01890a5d-ac96-774b-bcce-b302099a8057'];
    const slug = newSignalSlug();
    expect(slug).toBe('signal_01h455vb4pex5vsknk084sn02q');
    expect(slug).toHaveLength(33);
  });

  it('keeps the creation order of the UUIDs when sorted as text', () => {
    uuid.next = [...ORDERED_V7];
    const slugs = ORDERED_V7.map(() => newSignalSlug());
    expect(new Set(slugs).size).toBe(slugs.length);
    expect([...slugs].sort()).toEqual(slugs);
  });

  it('accepts old and new slugs where a signal is changed by slug', () => {
    for (const slug of ['coh-1a2b3c4d', 'signal_01h455vb4pex5vsknk084sn02q'])
      expect(
        schemaUpdateCoherenceSignalBySlug.shape.slug.safeParse(slug).success,
      ).toBe(true);
  });
});

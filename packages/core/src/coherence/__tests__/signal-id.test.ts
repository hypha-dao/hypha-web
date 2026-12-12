import { describe, expect, it } from 'vitest';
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

describe('signal ids', () => {
  it.each(VECTORS)('encodes %s as the TypeID suffix %s', (uuid, suffix) => {
    expect(encodeTypeIdSuffix(uuid)).toBe(suffix);
  });

  it('refuses what is not a UUID', () => {
    expect(() => encodeTypeIdSuffix('not-a-uuid')).toThrow();
  });

  it('makes a new slug of `signal_` and 26 lowercase base32 characters', () => {
    const slug = newSignalSlug();
    expect(slug).toMatch(/^signal_[0-7][0-9a-hjkmnp-tv-z]{25}$/);
    expect(slug).toHaveLength(33);
  });

  it('makes a different slug each time, in creation order', () => {
    const slugs = Array.from({ length: 200 }, () => newSignalSlug());
    expect(new Set(slugs).size).toBe(slugs.length);
    expect([...slugs].sort()).toEqual(slugs);
  });

  it('accepts old and new slugs where a signal is changed by slug', () => {
    for (const slug of ['coh-1a2b3c4d', newSignalSlug()])
      expect(
        schemaUpdateCoherenceSignalBySlug.shape.slug.safeParse(slug).success,
      ).toBe(true);
  });
});

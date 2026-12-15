import { v7 as uuidv7 } from 'uuid';

/**
 * The slug of a new signal: `signal_` and a UUIDv7 in the TypeID suffix encoding (spec 0.3.0),
 * 33 characters. The slug is the signal's permanent id: never changed and never parsed. Signals
 * created before keep their `coh-` slugs, which stay valid.
 */
export const SIGNAL_SLUG_PREFIX = 'signal';

/** The 32 symbols of the TypeID suffix: Crockford's base32 in lowercase. */
const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz';

/**
 * Encode a UUID as a 26-character TypeID suffix: its 128 bits, big-endian, with two zero bits in
 * front, read five bits at a time.
 */
export function encodeTypeIdSuffix(uuid: string): string {
  const hex = uuid.replace(/-/g, '').toLowerCase();
  if (!/^[0-9a-f]{32}$/.test(hex)) throw new Error('not a UUID');
  let value = BigInt(`0x${hex}`);
  let out = '';
  for (let i = 0; i < 26; i += 1) {
    out = ALPHABET[Number(value & 31n)] + out;
    value >>= 5n;
  }
  return out;
}

/** The slug for a new signal. Every place that creates a signal takes its slug from here. */
export function newSignalSlug(): string {
  return `${SIGNAL_SLUG_PREFIX}_${encodeTypeIdSuffix(uuidv7())}`;
}

import 'server-only';
import { hkdfSync } from 'node:crypto';

/**
 * A 32-byte key for one purpose, derived from `INTERNAL_JWT_SECRET` via HKDF. The `purpose` keeps
 * the keys independent of each other and of the secret's own length, so one environment variable is
 * enough. Changing a purpose makes everything already signed or encrypted with its key invalid.
 */
export function deriveInternalKey(purpose: string): Uint8Array {
  const secret = process.env.INTERNAL_JWT_SECRET;
  if (!secret) {
    throw new Error(
      'Missing required environment variable: INTERNAL_JWT_SECRET',
    );
  }
  return new Uint8Array(
    hkdfSync(
      'sha256',
      Buffer.from(secret, 'utf8'),
      Buffer.alloc(0),
      purpose,
      32,
    ),
  );
}

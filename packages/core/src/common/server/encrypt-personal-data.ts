import 'server-only';
import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from 'node:crypto';

/**
 * Personal data encrypted before it is stored, for a reader of the database who does not run the
 * app. The key comes from `PERSONAL_DATA_ENCRYPTION_KEY`, a secret of its own: `INTERNAL_JWT_SECRET` only
 * signs links, so it can be changed at any time, while changing this one makes the stored values
 * unreadable. Every deployment that uses the same database needs the same value.
 */
const VERSION = 'v1';
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** `purpose` gives each kind of data its own key. */
function keyFor(purpose: string): Buffer {
  const secret = process.env.PERSONAL_DATA_ENCRYPTION_KEY;
  if (!secret || !/^[0-9a-f]{64}$/i.test(secret))
    throw new Error(
      'PERSONAL_DATA_ENCRYPTION_KEY is missing or not 64 hex characters (openssl rand -hex 32)',
    );
  return Buffer.from(
    hkdfSync(
      'sha256',
      Buffer.from(secret, 'hex'),
      Buffer.alloc(0),
      purpose,
      32,
    ),
  );
}

export type PersonalDataPlace = {
  /** What it is, for example `rsvp-email`. */
  purpose: string;
  /** Which row it belongs to: copied to another one, it cannot be read. */
  owner: string;
};

export function encryptPersonalData(
  value: string,
  { purpose, owner }: PersonalDataPlace,
): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', keyFor(purpose), iv);
  cipher.setAAD(Buffer.from(owner, 'utf8'));
  const sealed = Buffer.concat([
    iv,
    cipher.update(value, 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return `${VERSION}.${sealed.toString('base64url')}`;
}

/** Null when the value was not encrypted here, with this key and for this row. */
export function decryptPersonalData(
  stored: string,
  { purpose, owner }: PersonalDataPlace,
): string | null {
  const key = keyFor(purpose);
  const [version, body, ...rest] = stored.split('.');
  if (version !== VERSION || !body || rest.length > 0) return null;
  const sealed = Buffer.from(body, 'base64url');
  if (sealed.length < IV_BYTES + TAG_BYTES) return null;
  try {
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      sealed.subarray(0, IV_BYTES),
      { authTagLength: TAG_BYTES },
    );
    decipher.setAAD(Buffer.from(owner, 'utf8'));
    decipher.setAuthTag(sealed.subarray(-TAG_BYTES));
    return Buffer.concat([
      decipher.update(sealed.subarray(IV_BYTES, -TAG_BYTES)),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
}

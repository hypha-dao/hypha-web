/**
 * Secret store of the control plane (#2781, S7, S8). Resolves a `secret_ref` to its value:
 *
 * - `env:<NAME>`: an environment variable. Only names ending in `_DB_URL` or `_DATABASE_URL` resolve,
 *   so a registry row can never name an unrelated variable (a signing secret, an API key).
 * - `enc:<uuid>`: a row of `control_plane_secrets`: AES-256-GCM, a fresh 96-bit IV per secret, the
 *   row id and the key id bound into the authenticated data (a payload copied to another row, or
 *   relabelled with another key id, does not decrypt).
 *
 * Two key tiers by D29: `app` (the request-path key, in Vercel) and `ops` (only in the ops
 * environment, never on the request path). A keyring is `<keyId>:<base64 32-byte key>` entries
 * separated by commas; the first entry encrypts, every entry decrypts, so a key is rotated by
 * adding a new first entry. The store never logs and never puts a value into an error message.
 *
 * Server code only: it holds keys. This module has no `server-only` import because the ops script
 * runs outside Next; nothing client-side imports it (it is not reachable from `client.ts`).
 */
import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from 'node:crypto';

export type SecretTier = 'app' | 'ops';
export const SECRET_TIERS: readonly SecretTier[] = ['app', 'ops'];

/** Environment variables that hold the keyrings. Names only; the values never appear in code. */
export const APP_KEYRING_ENV = 'CONTROL_PLANE_APP_KEYS';
export const OPS_KEYRING_ENV = 'CONTROL_PLANE_OPS_KEYS';

const KEY_ID_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
const ENV_NAME_PATTERN = /^[A-Z][A-Z0-9_]{0,127}$/;
const ALLOWED_ENV_SUFFIX = /(_DB_URL|_DATABASE_URL)$/;
const PAYLOAD_VERSION = 'v1';
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type SecretErrorCode =
  | 'invalid_ref'
  | 'env_not_allowed'
  | 'env_missing'
  | 'keyring_missing'
  | 'secret_empty'
  | 'keyring_invalid'
  | 'not_found'
  | 'decrypt_failed'
  | 'audit_failed';

/** Carries a code, never a secret or a key. */
export class SecretStoreError extends Error {
  constructor(readonly code: SecretErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'SecretStoreError';
  }
}

export type SecretRef =
  | { scheme: 'env'; name: string }
  | { scheme: 'enc'; id: string };

/** Parses a `secret_ref`. Throws `invalid_ref` for anything outside the two schemes. */
export function parseSecretRef(ref: string): SecretRef {
  const at = ref.indexOf(':');
  const scheme = at === -1 ? '' : ref.slice(0, at);
  const rest = at === -1 ? '' : ref.slice(at + 1);
  if (scheme === 'env' && ENV_NAME_PATTERN.test(rest))
    return { scheme: 'env', name: rest };
  if (scheme === 'enc' && UUID_PATTERN.test(rest))
    return { scheme: 'enc', id: rest };
  throw new SecretStoreError('invalid_ref');
}

export type Keyring = {
  /** The key id new secrets are encrypted with. */
  currentId: string;
  keys: ReadonlyMap<string, Buffer>;
};

/** Parses `<keyId>:<base64 key>,...`. Each key must be exactly 32 bytes. Undefined/empty → null. */
export function parseKeyring(raw: string | undefined): Keyring | null {
  if (raw === undefined || raw.trim() === '') return null;
  const keys = new Map<string, Buffer>();
  let currentId: string | null = null;
  for (const entry of raw.split(',')) {
    const at = entry.trim().indexOf(':');
    const id = at === -1 ? '' : entry.trim().slice(0, at);
    const material = at === -1 ? '' : entry.trim().slice(at + 1);
    // A 32-byte key in standard base64 is 43 characters and one '='.
    if (
      !KEY_ID_PATTERN.test(id) ||
      keys.has(id) ||
      !/^[A-Za-z0-9+/]{43}=$/.test(material)
    )
      throw new SecretStoreError('keyring_invalid');
    const key = Buffer.from(material, 'base64');
    keys.set(id, key);
    currentId ??= id;
  }
  return { currentId: currentId!, keys };
}

export type Keyrings = Partial<Record<SecretTier, Keyring | null>>;

/** Reads both keyrings from an environment (default `process.env`). */
export function keyringsFromEnv(
  env: Record<string, string | undefined> = process.env,
): Keyrings {
  return {
    app: parseKeyring(env[APP_KEYRING_ENV]),
    ops: parseKeyring(env[OPS_KEYRING_ENV]),
  };
}

const aad = (id: string, keyId: string) =>
  Buffer.from(`hypha-control-plane-secret:${PAYLOAD_VERSION}:${id}:${keyId}`);

export type EncryptedSecret = {
  id: string;
  tier: SecretTier;
  keyId: string;
  payload: string;
};

/** Encrypts a value with the current key of the tier's keyring. The id is generated here. */
export function encryptSecret(
  plaintext: string,
  tier: SecretTier,
  keyrings: Keyrings,
  id: string = randomUUID(),
): EncryptedSecret {
  // An empty value would give an empty ciphertext, which neither decrypt nor the table accepts.
  if (plaintext.length === 0) throw new SecretStoreError('secret_empty');
  const ring = keyrings[tier];
  if (!ring) throw new SecretStoreError('keyring_missing');
  const key = ring.keys.get(ring.currentId)!;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad(id, ring.currentId));
  const body = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  return {
    id,
    tier,
    keyId: ring.currentId,
    payload: [
      PAYLOAD_VERSION,
      iv.toString('base64url'),
      body.toString('base64url'),
      cipher.getAuthTag().toString('base64url'),
    ].join('.'),
  };
}

/** Decrypts one row. Any failure (wrong key, tampering, a copied row) is `decrypt_failed`. */
export function decryptSecret(
  row: EncryptedSecret,
  keyrings: Keyrings,
): string {
  const ring = keyrings[row.tier];
  if (!ring) throw new SecretStoreError('keyring_missing');
  const key = ring.keys.get(row.keyId);
  if (!key) throw new SecretStoreError('decrypt_failed');
  try {
    const [version, iv, body, tag] = row.payload.split('.');
    if (version !== PAYLOAD_VERSION || !iv || !body || !tag)
      throw new Error('payload');
    const decipher = createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(iv, 'base64url'),
    );
    decipher.setAAD(aad(row.id, row.keyId));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(body, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw new SecretStoreError('decrypt_failed');
  }
}

/** Where encrypted rows come from (a table reader supplied by the caller). */
export type EncryptedSecretRows = {
  load(id: string): Promise<EncryptedSecret | null>;
};

/** What an audited read reports: never the value. */
export type SecretReadEvent = {
  scheme: SecretRef['scheme'];
  /** The environment variable name, or the secret row id. */
  target: string;
  tier: SecretTier | null;
  reason: string;
};

export type SecretStoreOptions = {
  env?: Record<string, string | undefined>;
  keyrings: Keyrings;
  rows?: EncryptedSecretRows;
  /**
   * Called and awaited before a value is returned (S8: ops reads are audited). If it throws the
   * read is refused (`audit_failed`): no audit row, no value.
   */
  onRead?: (event: SecretReadEvent) => Promise<void>;
};

export type SecretStore = {
  /** The value a `secret_ref` points at. `reason` is a short word for the audit trail. */
  resolve(ref: string, reason: string): Promise<string>;
};

export function createSecretStore(options: SecretStoreOptions): SecretStore {
  const env = options.env ?? process.env;
  return {
    async resolve(ref, reason) {
      const parsed = parseSecretRef(ref);
      let tier: SecretTier | null = null;
      let target: string;
      let read: () => Promise<string>;
      if (parsed.scheme === 'env') {
        if (!ALLOWED_ENV_SUFFIX.test(parsed.name))
          throw new SecretStoreError('env_not_allowed');
        target = parsed.name;
        read = async () => {
          const value = env[parsed.name];
          if (!value) throw new SecretStoreError('env_missing');
          return value;
        };
      } else {
        if (!options.rows) throw new SecretStoreError('not_found');
        target = parsed.id;
        const row = await options.rows.load(parsed.id);
        if (!row) throw new SecretStoreError('not_found');
        tier = row.tier;
        read = async () => decryptSecret(row, options.keyrings);
      }
      // Decrypt first, so a wrong key leaves no "read" in the trail; audit before returning.
      const value = await read();
      if (options.onRead) {
        try {
          await options.onRead({ scheme: parsed.scheme, target, tier, reason });
        } catch {
          throw new SecretStoreError('audit_failed');
        }
      }
      return value;
    },
  };
}

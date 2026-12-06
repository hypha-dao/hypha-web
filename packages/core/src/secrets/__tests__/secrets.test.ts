import { randomBytes, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  SecretStoreError,
  createSecretStore,
  decryptSecret,
  encryptSecret,
  keyringsFromEnv,
  parseKeyring,
  parseSecretRef,
  type EncryptedSecret,
  type SecretReadEvent,
} from '..';

const key = () => randomBytes(32).toString('base64');
const ringOf = (...ids: string[]) =>
  parseKeyring(ids.map((id) => `${id}:${key()}`).join(','));
const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    return (error as SecretStoreError).code;
  }
  return null;
};
const URL_VALUE = 'postgresql://user:pw@host.example/db?sslmode=require';

describe('secret refs', () => {
  it('parses env: and enc: and nothing else', () => {
    expect(parseSecretRef('env:DEFAULT_DB_URL')).toEqual({
      scheme: 'env',
      name: 'DEFAULT_DB_URL',
    });
    const id = randomUUID();
    expect(parseSecretRef(`enc:${id}`)).toEqual({ scheme: 'enc', id });
    for (const bad of [
      '',
      'env:',
      'env:lower',
      'enc:not-a-uuid',
      'aws-sm:x',
      'postgres://u:p@h/db',
      `enc:${id}:extra`,
    ])
      expect(codeOf(() => parseSecretRef(bad))).toBe('invalid_ref');
  });
});

describe('keyrings', () => {
  it('reads two tiers from the environment names', () => {
    const rings = keyringsFromEnv({
      CONTROL_PLANE_APP_KEYS: `a1:${key()}`,
      CONTROL_PLANE_OPS_KEYS: undefined,
    });
    expect(rings.app?.currentId).toBe('a1');
    expect(rings.ops).toBeNull();
  });

  it('refuses malformed entries', () => {
    for (const bad of [
      'noid',
      `a b:${key()}`,
      'a:short',
      `a:${randomBytes(16).toString('base64')}`,
      `a:${key()},a:${key()}`,
    ])
      expect(codeOf(() => parseKeyring(bad))).toBe('keyring_invalid');
    expect(parseKeyring('')).toBeNull();
  });

  it('encrypts with the first key and still decrypts with older ones', () => {
    const older = key();
    const only = parseKeyring(`k1:${older}`)!;
    const row = encryptSecret(URL_VALUE, 'app', { app: only });
    const rotated = parseKeyring(`k2:${key()},k1:${older}`)!;
    expect(rotated.currentId).toBe('k2');
    expect(decryptSecret(row, { app: rotated })).toBe(URL_VALUE);
    expect(encryptSecret('x', 'app', { app: rotated }).keyId).toBe('k2');
  });
});

describe('encrypted secrets', () => {
  const rings = { app: ringOf('app1'), ops: ringOf('ops1') };

  it('round-trips, with a fresh IV each time and no plaintext in the payload', () => {
    const a = encryptSecret(URL_VALUE, 'app', rings);
    const b = encryptSecret(URL_VALUE, 'app', rings);
    expect(a.payload).not.toEqual(b.payload);
    expect(a.payload).not.toContain('postgresql');
    expect(a.payload).toMatch(/^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(decryptSecret(a, rings)).toBe(URL_VALUE);
  });

  it('refuses a wrong key, with the same code and no value in the error', () => {
    const row = encryptSecret(URL_VALUE, 'app', rings);
    let error: unknown;
    try {
      decryptSecret(row, { app: ringOf('app1') }); // same id, other key material
    } catch (e) {
      error = e;
    }
    expect((error as SecretStoreError).code).toBe('decrypt_failed');
    expect(String(error)).not.toContain('postgresql');
    expect(codeOf(() => decryptSecret(row, { app: ringOf('other') }))).toBe(
      'decrypt_failed',
    );
  });

  it('refuses to encrypt an empty value', () => {
    expect(codeOf(() => encryptSecret('', 'app', rings))).toBe('secret_empty');
  });

  it('refuses tampering, a copied row, a relabelled key id and a missing keyring', () => {
    const row = encryptSecret(URL_VALUE, 'app', rings);
    const [v, iv, body, tag] = row.payload.split('.');
    // Flip one bit of the first ciphertext byte: always a different ciphertext.
    const bytes = Buffer.from(body!, 'base64url');
    bytes[0] = bytes[0]! ^ 1;
    const flipped = `${v}.${iv}.${bytes.toString('base64url')}.${tag}`;
    expect(
      codeOf(() => decryptSecret({ ...row, payload: flipped }, rings)),
    ).toBe('decrypt_failed');
    expect(
      codeOf(() => decryptSecret({ ...row, id: randomUUID() }, rings)),
    ).toBe('decrypt_failed');
    const twoKeys = { app: ringOf('app1', 'app2') };
    const own = encryptSecret(URL_VALUE, 'app', twoKeys);
    expect(
      codeOf(() => decryptSecret({ ...own, keyId: 'app2' }, twoKeys)),
    ).toBe('decrypt_failed');
    expect(codeOf(() => decryptSecret(row, { ops: rings.ops }))).toBe(
      'keyring_missing',
    );
    expect(codeOf(() => encryptSecret('x', 'ops', { app: rings.app }))).toBe(
      'keyring_missing',
    );
  });
});

describe('the store', () => {
  const rings = { app: ringOf('app1'), ops: ringOf('ops1') };
  const stored = new Map<string, EncryptedSecret>();
  const rows = { load: async (id: string) => stored.get(id) ?? null };

  it('resolves enc: and audits the read without the value', async () => {
    const row = encryptSecret(URL_VALUE, 'app', rings);
    stored.set(row.id, row);
    const events: SecretReadEvent[] = [];
    const store = createSecretStore({
      keyrings: rings,
      rows,
      onRead: async (e) => void events.push(e),
    });
    expect(await store.resolve(`enc:${row.id}`, 'source.check')).toBe(
      URL_VALUE,
    );
    expect(events).toEqual([
      { scheme: 'enc', target: row.id, tier: 'app', reason: 'source.check' },
    ]);
    expect(JSON.stringify(events)).not.toContain('postgresql');
  });

  it('refuses an ops-tier secret where the ops key is absent (the request path)', async () => {
    const row = encryptSecret(URL_VALUE, 'ops', rings);
    stored.set(row.id, row);
    const requestPath = createSecretStore({
      keyrings: { app: rings.app },
      rows,
    });
    await expect(
      requestPath.resolve(`enc:${row.id}`, 'r'),
    ).rejects.toMatchObject({ code: 'keyring_missing' });
  });

  it('refuses the read when the audit fails, and an unknown or wrong-key row', async () => {
    const row = encryptSecret(URL_VALUE, 'app', rings);
    stored.set(row.id, row);
    const failing = createSecretStore({
      keyrings: rings,
      rows,
      onRead: async () => {
        throw new Error('db down');
      },
    });
    await expect(failing.resolve(`enc:${row.id}`, 'r')).rejects.toMatchObject({
      code: 'audit_failed',
    });
    const wrong = createSecretStore({
      keyrings: { app: ringOf('app1') },
      rows,
    });
    await expect(wrong.resolve(`enc:${row.id}`, 'r')).rejects.toMatchObject({
      code: 'decrypt_failed',
    });
    await expect(
      wrong.resolve(`enc:${randomUUID()}`, 'r'),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('resolves env: for database URL variables only, and audits it', async () => {
    const events: SecretReadEvent[] = [];
    const store = createSecretStore({
      keyrings: {},
      env: { DEFAULT_DB_URL: URL_VALUE, AUTH_SERVER_SECRET: 'x'.repeat(40) },
      onRead: async (e) => void events.push(e),
    });
    expect(await store.resolve('env:DEFAULT_DB_URL', 'r')).toBe(URL_VALUE);
    expect(events[0]).toMatchObject({
      scheme: 'env',
      target: 'DEFAULT_DB_URL',
    });
    await expect(
      store.resolve('env:AUTH_SERVER_SECRET', 'r'),
    ).rejects.toMatchObject({ code: 'env_not_allowed' });
    await expect(store.resolve('env:BRANCH_DB_URL', 'r')).rejects.toMatchObject(
      { code: 'env_missing' },
    );
    expect(events).toHaveLength(1);
  });
});

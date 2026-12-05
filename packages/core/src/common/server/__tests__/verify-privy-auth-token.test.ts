import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from 'vitest';

const mocks = vi.hoisted(() => ({
  constructed: vi.fn(),
  /** One verifier per constructed client, in construction order. */
  verifiers: [] as Array<Mock<[string], Promise<unknown>>>,
  verifyAuthToken: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@privy-io/node', () => ({
  PrivyClient: class {
    private verifyAuthToken = vi.fn(
      async (token: string): Promise<unknown> => mocks.verifyAuthToken(token),
    );
    constructor(options: unknown) {
      mocks.constructed(options);
      mocks.verifiers.push(this.verifyAuthToken);
    }
    utils() {
      return { auth: () => ({ verifyAuthToken: this.verifyAuthToken }) };
    }
  },
}));

const ENV = { ...process.env };

async function loadVerifier() {
  vi.resetModules();
  return (await import('../verify-privy-auth-token')).verifyPrivyAuthToken;
}

describe('verifyPrivyAuthToken', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.verifiers.length = 0;
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    process.env.NEXT_PUBLIC_PRIVY_APP_ID = 'app-1';
    process.env.PRIVY_APP_SECRET = 'secret-1';
    mocks.verifyAuthToken.mockResolvedValue({ user_id: 'did:privy:ada' });
  });

  afterEach(() => {
    process.env = { ...ENV };
  });

  it('reuses one client across verifications', async () => {
    const verify = await loadVerifier();
    await expect(verify('a')).resolves.toEqual({
      ok: true,
      userId: 'did:privy:ada',
    });
    await verify('b');
    await verify('c');
    expect(mocks.constructed).toHaveBeenCalledTimes(1);
    expect(mocks.verifiers).toHaveLength(1);
    expect(mocks.verifiers[0]).toHaveBeenCalledTimes(3);
  });

  it('creates a new client when the app credentials change', async () => {
    const verify = await loadVerifier();
    await verify('a');
    process.env.PRIVY_APP_SECRET = 'secret-2';
    await verify('b');
    expect(mocks.constructed).toHaveBeenCalledTimes(2);
    expect(mocks.constructed).toHaveBeenLastCalledWith({
      appId: 'app-1',
      appSecret: 'secret-2',
    });
    const [original, replacement] = mocks.verifiers;
    expect(original).toHaveBeenCalledTimes(1);
    expect(original).toHaveBeenCalledWith('a');
    expect(original).not.toHaveBeenCalledWith('b');
    expect(replacement).toHaveBeenCalledTimes(1);
    expect(replacement).toHaveBeenCalledWith('b');
  });

  it('rejects without creating a client when the credentials are missing', async () => {
    delete process.env.PRIVY_APP_SECRET;
    const verify = await loadVerifier();
    const result = await verify('a');
    expect(result.ok).toBe(false);
    expect(mocks.constructed).not.toHaveBeenCalled();
  });

  it('rejects a token the SDK does not accept', async () => {
    mocks.verifyAuthToken.mockRejectedValue(new Error('expired'));
    const verify = await loadVerifier();
    await expect(verify('a')).resolves.toEqual({
      ok: false,
      reason: 'expired',
    });
  });
});

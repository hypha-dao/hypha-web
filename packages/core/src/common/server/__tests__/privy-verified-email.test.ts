import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { findPrivyVerifiedEmail } from '../privy-verified-email';

const find = (linked_accounts: Array<Record<string, unknown>>) =>
  findPrivyVerifiedEmail('did:privy:abc', async () => ({
    linked_accounts: linked_accounts as Array<{ type: string }>,
  }));

describe('findPrivyVerifiedEmail', () => {
  it('prefers the sign-in email, in lower case', async () => {
    expect(
      await find([
        { type: 'google_oauth', email: 'google@example.test' },
        { type: 'email', address: 'Person@Example.test' },
      ]),
    ).toEqual({ ok: true, email: 'person@example.test' });
  });

  it('uses the Google, Apple or LinkedIn email when there is no other', async () => {
    expect(
      await find([{ type: 'google_oauth', email: 'google@example.test' }]),
    ).toEqual({ ok: true, email: 'google@example.test' });
    expect(
      await find([{ type: 'apple_oauth', email: 'apple@example.test' }]),
    ).toEqual({ ok: true, email: 'apple@example.test' });
    expect(
      await find([
        { type: 'smart_wallet', address: '0x1' },
        { type: 'linkedin_oauth', email: 'LinkedIn@Example.test' },
      ]),
    ).toEqual({ ok: true, email: 'linkedin@example.test' });
  });

  it('takes no email from other accounts, and logs only the account types', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    warn.mockClear();
    expect(
      await find([
        { type: 'discord_oauth', email: 'discord@example.test' },
        { type: 'wallet', address: '0x1' },
        { type: 'wallet', address: '0x2' },
        { type: 'apple_oauth', email: null },
      ]),
    ).toEqual({ ok: true, email: null });
    expect(warn.mock.calls).toEqual([
      [
        expect.stringContaining('email_required'),
        'apple_oauth, discord_oauth, wallet',
      ],
    ]);
  });

  it('reports a failed lookup or missing configuration instead of no email', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(
      await findPrivyVerifiedEmail('did:privy:abc', async () => {
        throw new Error('timeout');
      }),
    ).toEqual({ ok: false, reason: 'timeout' });
    expect(await findPrivyVerifiedEmail('did:privy:abc', null)).toMatchObject({
      ok: false,
    });
  });

  it('gives up on a lookup that never ends, and cancels it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let signal: AbortSignal | undefined;
    const result = await findPrivyVerifiedEmail(
      'did:privy:abc',
      (_userId, given) => {
        signal = given;
        return new Promise(() => undefined);
      },
      20,
    );
    expect(result).toEqual({ ok: false, reason: 'no answer after 20 ms' });
    expect(signal?.aborted).toBe(true);
  });
});

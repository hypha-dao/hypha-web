import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { findPrivySmartWalletAddress } from '../privy-smart-wallet';

const SMART = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01';
const EMBEDDED = '0x2222222222222222222222222222222222222222';

describe('findPrivySmartWalletAddress', () => {
  it('returns the smart wallet, not the embedded signer or other accounts', async () => {
    const lookup = vi.fn(async () => ({
      linked_accounts: [
        { type: 'email', address: 'person@example.org' },
        { type: 'wallet', address: EMBEDDED },
        { type: 'smart_wallet', address: SMART },
      ],
    }));
    await expect(
      findPrivySmartWalletAddress('did:privy:abc', lookup),
    ).resolves.toEqual({ ok: true, address: SMART });
    expect(lookup).toHaveBeenCalledWith('did:privy:abc');
  });

  it('returns null when the account has no smart wallet', async () => {
    const lookup = async () => ({
      linked_accounts: [{ type: 'wallet', address: EMBEDDED }],
    });
    await expect(
      findPrivySmartWalletAddress('did:privy:abc', lookup),
    ).resolves.toEqual({ ok: true, address: null });
  });

  it('ignores a smart wallet entry without a valid address', async () => {
    const lookup = async () => ({
      linked_accounts: [{ type: 'smart_wallet', address: 'not-an-address' }],
    });
    await expect(
      findPrivySmartWalletAddress('did:privy:abc', lookup),
    ).resolves.toEqual({ ok: true, address: null });
  });

  it('reports a failed lookup instead of returning no wallet', async () => {
    const lookup = async () => {
      throw new Error('timeout');
    };
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(
      findPrivySmartWalletAddress('did:privy:abc', lookup),
    ).resolves.toEqual({ ok: false, reason: 'timeout' });
  });

  it('fails closed when Privy is not configured', async () => {
    await expect(
      findPrivySmartWalletAddress('did:privy:abc', null),
    ).resolves.toMatchObject({ ok: false });
  });
});

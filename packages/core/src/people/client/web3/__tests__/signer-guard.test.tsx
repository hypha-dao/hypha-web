// @vitest-environment jsdom
import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const TOKEN = '0x1111111111111111111111111111111111111111';
const PROFILE = '0xAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAa';
const OTHER = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const RECIPIENT = '0xcccccccccccccccccccccccccccccccccccccccc';

const smartWallet = vi.hoisted(() => ({
  client: null as null | {
    account?: { address?: string };
    writeContract: ReturnType<typeof vi.fn>;
  },
}));
const decimals = vi.hoisted(() => vi.fn(async () => 6));

vi.mock('@privy-io/react-auth/smart-wallets', () => ({
  useSmartWallets: () => ({ client: smartWallet.client }),
}));
vi.mock('@hypha-platform/core/client', () => ({
  getTokenDecimals: decimals,
  ERC20_TOKEN_TRANSFER_ADDRESSES: [
    '0x1111111111111111111111111111111111111111',
  ],
}));
vi.mock('../../../../transaction/server/actions', () => ({
  createTransferAction: vi.fn(),
}));

import {
  checkSignerAddress,
  signerCheckFailureOf,
  SignerMismatchError,
} from '../signer-guard';
import { useTransferTokensMutation } from '../useTransferTokensMutation';

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <SWRConfig value={{ provider: () => new Map() }}>{children}</SWRConfig>
);

function walletFor(address: string | undefined) {
  const writeContract = vi.fn(async () => '0xhash');
  smartWallet.client = {
    account: address ? { address } : undefined,
    writeContract,
  };
  return writeContract;
}

async function transfer(
  hook: ReturnType<typeof useTransferTokensMutation>,
): Promise<unknown> {
  let caught: unknown = null;
  await act(async () => {
    try {
      await hook.transferTokens({
        recipient: RECIPIENT,
        payouts: [{ amount: '1', token: TOKEN }],
      });
    } catch (error) {
      caught = error;
    }
  });
  return caught;
}

describe('checkSignerAddress', () => {
  it('passes when the signer is the profile wallet, in any letter case', () => {
    expect(checkSignerAddress(PROFILE.toLowerCase(), PROFILE)).toBeNull();
    expect(checkSignerAddress(` ${PROFILE} `, PROFILE.toLowerCase())).toBe(
      null,
    );
  });

  it('refuses a different wallet', () => {
    expect(checkSignerAddress(OTHER, PROFILE)).toBe('mismatch');
  });

  it('refuses when either address is missing or malformed', () => {
    expect(checkSignerAddress(undefined, PROFILE)).toBe('signer-missing');
    expect(checkSignerAddress('', PROFILE)).toBe('signer-missing');
    expect(checkSignerAddress('0x123', PROFILE)).toBe('signer-missing');
    expect(checkSignerAddress(PROFILE, null)).toBe('profile-missing');
    expect(checkSignerAddress(PROFILE, '')).toBe('profile-missing');
    expect(checkSignerAddress(PROFILE, 'not-an-address')).toBe(
      'profile-missing',
    );
  });

  it('names the failure of a thrown check only', () => {
    expect(signerCheckFailureOf(new SignerMismatchError('mismatch'))).toBe(
      'mismatch',
    );
    expect(signerCheckFailureOf(new Error('other'))).toBeNull();
    expect(signerCheckFailureOf('mismatch')).toBeNull();
  });
});

describe('useTransferTokensMutation with a signer guard', () => {
  beforeEach(() => {
    decimals.mockClear();
    smartWallet.client = null;
  });

  it('signs when the signing wallet is the profile wallet', async () => {
    const writeContract = walletFor(PROFILE.toLowerCase());
    const { result } = renderHook(
      () =>
        useTransferTokensMutation({
          authToken: 'token',
          signerGuard: { profileAddress: PROFILE },
        }),
      { wrapper },
    );
    expect(await transfer(result.current)).toBeNull();
    expect(writeContract).toHaveBeenCalledTimes(1);
  });

  it('refuses a different signing wallet before building anything', async () => {
    const writeContract = walletFor(OTHER);
    const { result } = renderHook(
      () =>
        useTransferTokensMutation({
          authToken: 'token',
          signerGuard: { profileAddress: PROFILE },
        }),
      { wrapper },
    );
    const error = await transfer(result.current);
    expect(signerCheckFailureOf(error)).toBe('mismatch');
    expect(decimals).not.toHaveBeenCalled();
    expect(writeContract).not.toHaveBeenCalled();
  });

  it('refuses when the profile has no wallet address', async () => {
    const writeContract = walletFor(PROFILE);
    const { result } = renderHook(
      () =>
        useTransferTokensMutation({
          authToken: 'token',
          signerGuard: { profileAddress: undefined },
        }),
      { wrapper },
    );
    expect(signerCheckFailureOf(await transfer(result.current))).toBe(
      'profile-missing',
    );
    expect(writeContract).not.toHaveBeenCalled();
  });

  it('refuses when there is no signing wallet', async () => {
    const { result } = renderHook(
      () =>
        useTransferTokensMutation({
          authToken: 'token',
          signerGuard: { profileAddress: PROFILE },
        }),
      { wrapper },
    );
    expect(signerCheckFailureOf(await transfer(result.current))).toBe(
      'signer-missing',
    );
  });

  it('refuses a signing wallet without an address', async () => {
    const writeContract = walletFor(undefined);
    const { result } = renderHook(
      () =>
        useTransferTokensMutation({
          authToken: 'token',
          signerGuard: { profileAddress: PROFILE },
        }),
      { wrapper },
    );
    expect(signerCheckFailureOf(await transfer(result.current))).toBe(
      'signer-missing',
    );
    expect(writeContract).not.toHaveBeenCalled();
  });

  it('without a guard, signs as before whatever the addresses', async () => {
    const writeContract = walletFor(OTHER);
    const { result } = renderHook(
      () => useTransferTokensMutation({ authToken: 'token' }),
      { wrapper },
    );
    expect(await transfer(result.current)).toBeNull();
    expect(writeContract).toHaveBeenCalledTimes(1);
  });
});

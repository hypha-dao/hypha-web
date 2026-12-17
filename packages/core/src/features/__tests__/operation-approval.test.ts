import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
// The data-access boundary is faked (no database) and so are the on-chain checks.
const store = {
  selectOperationById: vi.fn(),
  claimOperationForSigning: vi.fn(),
  isSpaceSlugTaken: vi.fn(),
  rejectOperation: vi.fn(),
  recordOperationUserOpHash: vi.fn(),
  recordOperationWalletError: vi.fn(),
  failOperation: vi.fn(),
  saveOperationSearchBlock: vi.fn(),
  confirmSpaceCreate: vi.fn(),
};
vi.mock('../../data-access/operations', () => ({
  selectOperationById: (_r: unknown, ...a: unknown[]) =>
    store.selectOperationById(...a),
  claimOperationForSigning: (_r: unknown, ...a: unknown[]) =>
    store.claimOperationForSigning(...a),
  isSpaceSlugTaken: (_r: unknown, ...a: unknown[]) =>
    store.isSpaceSlugTaken(...a),
  rejectOperation: (_r: unknown, ...a: unknown[]) =>
    store.rejectOperation(...a),
  recordOperationUserOpHash: (_r: unknown, ...a: unknown[]) =>
    store.recordOperationUserOpHash(...a),
  recordOperationWalletError: (_r: unknown, ...a: unknown[]) =>
    store.recordOperationWalletError(...a),
  failOperation: (_r: unknown, ...a: unknown[]) => store.failOperation(...a),
  saveOperationSearchBlock: (_r: unknown, ...a: unknown[]) =>
    store.saveOperationSearchBlock(...a),
  confirmSpaceCreate: (_r: unknown, ...a: unknown[]) =>
    store.confirmSpaceCreate(...a),
}));
const verify = vi.fn();
vi.mock('../../app-operations/server/verify-space-create', () => ({
  verifySpaceCreate: (...a: unknown[]) => verify(...a),
}));

import {
  approveOperation,
  cancelOperation,
  loadApproval,
  reportTransaction,
  reportUserOperation,
  reportWalletError,
  type ApprovalDeps,
} from '../operation-approval';
import { confirmOnRead, confirmOperation } from '../confirm-operation';
import type { StoredOperation } from '../../app-operations/server/store';
import { SPACE_FACTORY_ADDRESS } from '../../app-operations/space-create';

const NOW = new Date('2026-12-16T12:00:00.000Z');
const SUB = 'did:privy:alice';
const CHANNEL = { id: 'chan-argonauts', slug: 'argonauts' };
const OP_ID = 'op_01jfz5k2m3n4p5q6r7s8t9v0wx';
const WALLET = '0x1111111111111111111111111111111111111111' as const;
const USER_OP = `0x${'a1'.repeat(32)}` as const;
const TX = `0x${'b1'.repeat(32)}` as const;
const INPUT = {
  title: 'Tidepool',
  description: 'A place',
  slug: 'tidepool',
  sandbox: true,
  unity: 80,
  quorum: 50,
  votingPowerSource: 2,
  exitMethod: 1,
  joinMethod: 2,
  access: 2,
  discoverability: 3,
};

const op = (over: Partial<StoredOperation> = {}): StoredOperation => ({
  id: OP_ID,
  clientId: 'argonauts-client',
  personId: 7,
  type: 'space.create',
  input: INPUT,
  status: 'pending',
  expiresAt: new Date(NOW.getTime() + 60_000),
  approvedAt: null,
  userOpHash: null,
  txHash: null,
  result: null,
  errorCode: null,
  createdAt: new Date(NOW.getTime() - 60_000),
  searchBlock: null,
  requestHash: 'h',
  ...over,
});

const submitted = (over: Partial<StoredOperation> = {}) =>
  op({
    status: 'submitted',
    approvedAt: new Date(NOW.getTime() - 30_000),
    expiresAt: new Date(NOW.getTime() + 60_000),
    userOpHash: USER_OP,
    ...over,
  });

let deps: ApprovalDeps & {
  [K in keyof ApprovalDeps]: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  deps = {
    now: vi.fn(() => NOW),
    apiEnabled: vi.fn(async () => true),
    findChannel: vi.fn(async () => CHANNEL),
    openChannel: vi.fn(async () => true),
    findClient: vi.fn(async () => ({
      displayName: 'Argonauts',
      channelId: CHANNEL.id,
      status: 'active',
      allowedOrigins: ['https://argonauts.example'],
    })),
    channelAccess: vi.fn(async () => ({
      ok: true,
      channelId: CHANNEL.id,
      slug: CHANNEL.slug,
      ceiling: ['spaces:read', 'spaces:create'],
      publishVotesOnChain: true,
    })),
    personIdOf: vi.fn(async () => 7),
    wallet: vi.fn(async () => ({
      ok: true,
      wallet: { address: WALLET, signer: 'privy-smart-wallet' },
    })),
    signerProof: vi.fn(async () => 'ok'),
    chain: {} as never,
  } as never;
  store.selectOperationById.mockResolvedValue(op());
  store.claimOperationForSigning.mockResolvedValue(true);
  store.isSpaceSlugTaken.mockResolvedValue(false);
  store.rejectOperation.mockResolvedValue(true);
  store.recordOperationUserOpHash.mockResolvedValue('recorded');
  store.recordOperationWalletError.mockResolvedValue(true);
  store.failOperation.mockResolvedValue(true);
});

const where = { channelSlug: 'argonauts', operationId: OP_ID, sub: SUB };

describe('opening an operation on the approval page', () => {
  it("shows the server's summary: the operation and its fields, in order", async () => {
    const loaded = await loadApproval(where, deps);
    expect(loaded.ok && loaded.view.summary).toEqual({
      operation: 'space.create',
      fields: [
        { name: 'kind', choice: 'kind.sandbox' },
        { name: 'title', text: 'Tidepool' },
        { name: 'description', text: 'A place' },
        { name: 'slug', text: 'tidepool' },
        { name: 'join', choice: 'join.invite' },
        { name: 'access', choice: 'level.organisation' },
        { name: 'discoverability', choice: 'level.space' },
      ],
    });
  });

  it('refuses another signed-in person without showing the operation', async () => {
    deps.personIdOf.mockResolvedValue(8);
    expect(await loadApproval(where, deps)).toEqual({
      ok: false,
      code: 'other_person',
    });
    deps.personIdOf.mockResolvedValue(null);
    expect(
      await approveOperation({ ...where, signerProof: 't' }, deps),
    ).toEqual({
      ok: false,
      code: 'other_person',
    });
    expect(store.claimOperationForSigning).not.toHaveBeenCalled();
  });

  it('is not found for a malformed id, an unserved channel, an unknown id, or an app of another channel', async () => {
    expect(
      await loadApproval({ ...where, operationId: 'op_bad' }, deps),
    ).toMatchObject({ code: 'not_found' });
    expect(deps.findChannel).not.toHaveBeenCalled();
    deps.findChannel.mockResolvedValueOnce(null);
    expect(await loadApproval(where, deps)).toMatchObject({
      code: 'not_found',
    });
    store.selectOperationById.mockResolvedValueOnce(null);
    expect(await loadApproval(where, deps)).toMatchObject({
      code: 'not_found',
    });
    deps.findClient.mockResolvedValueOnce({
      displayName: 'X',
      channelId: 'chan-other',
      status: 'active',
      allowedOrigins: [],
    });
    expect(await loadApproval(where, deps)).toMatchObject({
      code: 'not_found',
    });
  });

  it('is unavailable when the channel source does not open', async () => {
    deps.openChannel.mockResolvedValue(false);
    expect(await loadApproval(where, deps)).toMatchObject({
      code: 'unavailable',
    });
  });

  it("shows the stored input, the app's registered name and origins, and the signer", async () => {
    const r = await loadApproval(where, deps);
    expect(r).toMatchObject({
      ok: true,
      view: {
        operationId: OP_ID,
        appName: 'Argonauts',
        appOrigins: ['https://argonauts.example'],
        status: 'pending',
        input: INPUT,
        appAllowed: true,
        signer: 'privy-smart-wallet',
        walletUnavailable: false,
      },
    });
  });

  it('reads an expired operation as expired', async () => {
    store.selectOperationById.mockResolvedValue(
      op({ expiresAt: new Date(NOW.getTime() - 1) }),
    );
    const r = await loadApproval(where, deps);
    expect(r).toMatchObject({ ok: true, view: { status: 'expired' } });
  });
});

describe('approve', () => {
  const approve = () =>
    approveOperation({ ...where, signerProof: 'tok' }, deps);

  it('claims once and returns the server-built call', async () => {
    const r = await approve();
    expect(r).toMatchObject({ ok: true, signer: 'privy-smart-wallet' });
    if (!r.ok) throw new Error('refused');
    expect(r.call.to).toBe(SPACE_FACTORY_ADDRESS);
    expect(r.call.chainId).toBe(8453);
    expect(r.call.data.startsWith('0x')).toBe(true);
    expect(store.claimOperationForSigning).toHaveBeenCalledWith(
      { id: OP_ID, personId: 7 },
      { now: NOW, signingUntil: new Date(NOW.getTime() + 10 * 60_000) },
    );
    expect(deps.signerProof).toHaveBeenCalledWith('tok', SUB);
  });

  it('refuses a claim taken already (approved twice)', async () => {
    store.claimOperationForSigning.mockResolvedValue(false);
    expect(await approve()).toEqual({ ok: false, code: 'not_pending' });
    store.selectOperationById.mockResolvedValue(
      op({ status: 'signing', approvedAt: NOW }),
    );
    expect(await approve()).toEqual({ ok: false, code: 'not_pending' });
  });

  it('refuses a slug another Space took since the prepare, before the claim', async () => {
    store.isSpaceSlugTaken.mockResolvedValue(true);
    expect(await approve()).toEqual({ ok: false, code: 'slug_taken' });
    expect(store.isSpaceSlugTaken).toHaveBeenCalledWith(INPUT.slug);
    expect(store.claimOperationForSigning).not.toHaveBeenCalled();
  });

  it('refuses an expired operation', async () => {
    store.selectOperationById.mockResolvedValue(
      op({ expiresAt: new Date(NOW.getTime() - 1) }),
    );
    expect(await approve()).toEqual({ ok: false, code: 'not_pending' });
    expect(store.claimOperationForSigning).not.toHaveBeenCalled();
  });

  it('refuses a wallet session of another person, or none', async () => {
    deps.signerProof.mockResolvedValueOnce('mismatch');
    expect(await approve()).toEqual({ ok: false, code: 'signer_mismatch' });
    deps.signerProof.mockResolvedValueOnce('invalid');
    expect(await approve()).toEqual({ ok: false, code: 'signer_invalid' });
    expect(store.claimOperationForSigning).not.toHaveBeenCalled();
  });

  it('the live switch off: nothing new is approved, and what was approved is still recorded', async () => {
    deps.apiEnabled.mockResolvedValue(false);
    expect(await approve()).toEqual({ ok: false, code: 'unavailable' });
    expect(store.claimOperationForSigning).not.toHaveBeenCalled();
    store.selectOperationById.mockResolvedValue(
      op({ status: 'signing', approvedAt: NOW }),
    );
    expect(
      await reportUserOperation({ ...where, userOpHash: USER_OP }, deps),
    ).toEqual({ ok: true, status: 'submitted' });
  });

  it('refuses when the app grant is paused or no longer allows spaces:create', async () => {
    deps.channelAccess.mockResolvedValueOnce({
      ok: false,
      code: 'grant_inactive',
    });
    expect(await approve()).toEqual({ ok: false, code: 'app_not_allowed' });
    deps.channelAccess.mockResolvedValueOnce({
      ok: true,
      channelId: CHANNEL.id,
      slug: CHANNEL.slug,
      ceiling: ['spaces:read'],
      publishVotesOnChain: true,
    });
    expect(await approve()).toEqual({ ok: false, code: 'app_not_allowed' });
    deps.findClient.mockResolvedValueOnce({
      displayName: 'Argonauts',
      channelId: CHANNEL.id,
      status: 'suspended',
      allowedOrigins: [],
    });
    expect(await approve()).toEqual({ ok: false, code: 'app_not_allowed' });
  });

  it('claims with the time of the claim, not of the first check', async () => {
    const later = new Date(NOW.getTime() + 5_000);
    deps.signerProof.mockImplementationOnce(async () => {
      deps.now.mockReturnValue(later);
      return 'ok';
    });
    await approve();
    const [, at] = store.claimOperationForSigning.mock.calls[0]!;
    expect(at.now).toEqual(later);
    expect(at.signingUntil).toEqual(new Date(later.getTime() + 10 * 60_000));
  });

  it('refuses without a wallet, and when the wallet lookup is down', async () => {
    deps.wallet.mockResolvedValueOnce({ ok: true, wallet: null });
    expect(await approve()).toEqual({ ok: false, code: 'no_wallet' });
    deps.wallet.mockResolvedValueOnce({ ok: false });
    expect(await approve()).toEqual({ ok: false, code: 'unavailable' });
    expect(store.claimOperationForSigning).not.toHaveBeenCalled();
  });
});

describe('the view', () => {
  it('reads as expired when it expired during the lookups', async () => {
    store.selectOperationById.mockResolvedValue(
      op({ expiresAt: new Date(NOW.getTime() + 1_000) }),
    );
    deps.wallet.mockImplementationOnce(async () => {
      deps.now.mockReturnValue(new Date(NOW.getTime() + 2_000));
      return { ok: true, wallet: null };
    });
    expect(await loadApproval(where, deps)).toMatchObject({
      ok: true,
      view: { status: 'expired' },
    });
  });
});

describe('the steps after approve', () => {
  it('saves the user operation hash, and the same hash again changes nothing', async () => {
    store.selectOperationById.mockResolvedValue(
      op({ status: 'signing', approvedAt: NOW }),
    );
    expect(
      await reportUserOperation({ ...where, userOpHash: USER_OP }, deps),
    ).toEqual({ ok: true, status: 'submitted' });
    store.selectOperationById.mockResolvedValue(submitted());
    expect(
      await reportUserOperation({ ...where, userOpHash: USER_OP }, deps),
    ).toEqual({ ok: true, status: 'submitted' });
    expect(store.recordOperationUserOpHash).toHaveBeenCalledTimes(1);
  });

  it("refuses a malformed hash, another operation's hash, and a hash out of turn", async () => {
    expect(
      await reportUserOperation({ ...where, userOpHash: '0x12' }, deps),
    ).toEqual({ ok: false, code: 'invalid_hash' });
    store.recordOperationUserOpHash.mockResolvedValueOnce('hash_in_use');
    expect(
      await reportUserOperation({ ...where, userOpHash: USER_OP }, deps),
    ).toEqual({ ok: false, code: 'hash_in_use' });
    store.recordOperationUserOpHash.mockResolvedValueOnce('not_signing');
    expect(
      await reportUserOperation({ ...where, userOpHash: USER_OP }, deps),
    ).toEqual({ ok: false, code: 'not_signing' });
  });

  it('the same hash again is acknowledged after the operation ended, or when two reports race', async () => {
    store.selectOperationById.mockResolvedValue(
      submitted({ status: 'confirmed', txHash: TX }),
    );
    expect(
      await reportUserOperation({ ...where, userOpHash: USER_OP }, deps),
    ).toEqual({ ok: true, status: 'confirmed' });
    expect(store.recordOperationUserOpHash).not.toHaveBeenCalled();

    store.selectOperationById
      .mockResolvedValueOnce(op({ status: 'signing', approvedAt: NOW }))
      .mockResolvedValue(submitted());
    store.recordOperationUserOpHash.mockResolvedValueOnce('not_signing');
    expect(
      await reportUserOperation({ ...where, userOpHash: USER_OP }, deps),
    ).toEqual({ ok: true, status: 'submitted' });
  });

  it('a wallet error leaves it unknown, never retried', async () => {
    expect(await reportWalletError(where, deps)).toEqual({
      ok: true,
      status: 'unknown',
    });
    store.recordOperationWalletError.mockResolvedValueOnce(false);
    expect(await reportWalletError(where, deps)).toEqual({
      ok: false,
      code: 'not_signing',
    });
  });

  it('cancel works only while pending', async () => {
    expect(await cancelOperation(where, deps)).toEqual({
      ok: true,
      status: 'rejected',
    });
    store.rejectOperation.mockResolvedValueOnce(false);
    expect(await cancelOperation(where, deps)).toEqual({
      ok: false,
      code: 'not_pending',
    });
  });

  it('the reported transaction is passed to the checks as a hint only', async () => {
    store.selectOperationById.mockResolvedValue(submitted());
    verify.mockResolvedValue({ kind: 'pending' });
    const r = await reportTransaction({ ...where, txHash: TX }, deps);
    expect(r).toMatchObject({ ok: true, view: { status: 'submitted' } });
    expect(verify).toHaveBeenCalledWith(
      expect.objectContaining({
        userOpHash: USER_OP,
        reportedTxHash: TX,
        wallet: WALLET,
      }),
      deps.chain,
    );
  });
});

describe('confirm', () => {
  const at = { channelId: CHANNEL.id, sub: SUB };
  const verified = {
    kind: 'verified',
    txHash: TX,
    web3SpaceId: 42,
    executor: '0x3333333333333333333333333333333333333333',
  };

  it('writes the Space and confirmed when the chain checks pass', async () => {
    verify.mockResolvedValue(verified);
    store.confirmSpaceCreate.mockResolvedValue({
      kind: 'confirmed',
      result: { spaceId: 5, spaceSlug: 'tidepool', web3SpaceId: 42 },
    });
    store.selectOperationById.mockResolvedValue(
      submitted({ status: 'confirmed', txHash: TX }),
    );
    const r = await confirmOperation(submitted(), at, deps);
    expect(r.status).toBe('confirmed');
    expect(store.confirmSpaceCreate).toHaveBeenCalledWith(
      { id: OP_ID },
      expect.objectContaining({
        slug: 'tidepool',
        sandbox: true,
        web3SpaceId: 42,
        creator: WALLET,
        txHash: TX,
      }),
      { now: NOW },
    );
  });

  it('does nothing for an operation that is not submitted (idempotent)', async () => {
    const confirmed = submitted({ status: 'confirmed' });
    expect(await confirmOperation(confirmed, at, deps)).toBe(confirmed);
    expect(verify).not.toHaveBeenCalled();
    expect(deps.wallet).not.toHaveBeenCalled();
  });

  it('stays submitted while the chain has nothing yet or cannot be read', async () => {
    for (const kind of ['pending', 'unavailable']) {
      verify.mockResolvedValueOnce({ kind });
      const row = submitted();
      expect(await confirmOperation(row, at, deps)).toBe(row);
    }
    deps.wallet.mockResolvedValueOnce({ ok: false });
    const row = submitted();
    expect(await confirmOperation(row, at, deps)).toBe(row);
    expect(store.failOperation).not.toHaveBeenCalled();
    expect(store.confirmSpaceCreate).not.toHaveBeenCalled();
  });

  it('fails a refused check, keeping the on-chain id', async () => {
    verify.mockResolvedValue({
      kind: 'refused',
      reason: 'not_creator',
      txHash: TX,
      web3SpaceId: 42,
    });
    await confirmOperation(submitted(), at, deps);
    expect(store.failOperation).toHaveBeenCalledWith(OP_ID, {
      code: 'verification_failed',
      txHash: TX,
      web3SpaceId: 42,
      now: NOW,
    });
    verify.mockResolvedValue({
      kind: 'refused',
      reason: 'chain_failed',
      txHash: TX,
    });
    await confirmOperation(submitted(), at, deps);
    expect(store.failOperation).toHaveBeenLastCalledWith(
      OP_ID,
      expect.objectContaining({ code: 'chain_failed' }),
    );
  });

  it('a refusal that cannot be recorded leaves it submitted, and the read still answers', async () => {
    verify.mockResolvedValue({
      kind: 'refused',
      reason: 'not_creator',
      txHash: TX,
      web3SpaceId: 42,
    });
    store.failOperation.mockRejectedValueOnce(new Error('connection reset'));
    const row = submitted();
    expect(await confirmOperation(row, at, deps)).toBe(row);
  });

  it('a failed write leaves it submitted, and the next confirm writes it', async () => {
    verify.mockResolvedValue(verified);
    store.confirmSpaceCreate.mockRejectedValueOnce(
      new Error('connection reset'),
    );
    const row = submitted();
    expect(await confirmOperation(row, at, deps)).toBe(row);
    expect(store.failOperation).not.toHaveBeenCalled();
    store.confirmSpaceCreate.mockResolvedValueOnce({
      kind: 'confirmed',
      result: { spaceId: 5, spaceSlug: 'tidepool', web3SpaceId: 42 },
    });
    store.selectOperationById.mockResolvedValue(
      submitted({ status: 'confirmed' }),
    );
    expect((await confirmOperation(row, at, deps)).status).toBe('confirmed');
  });

  it('fails as slug_taken when the slug went to another Space meanwhile', async () => {
    verify.mockResolvedValue(verified);
    store.confirmSpaceCreate.mockResolvedValue({ kind: 'slug_taken' });
    await confirmOperation(submitted(), at, deps);
    expect(store.failOperation).toHaveBeenCalledWith(OP_ID, {
      code: 'slug_taken',
      txHash: TX,
      web3SpaceId: 42,
      now: NOW,
    });
  });

  it('goes on searching where the last read stopped, and survives a failed save', async () => {
    verify.mockResolvedValue({ kind: 'pending', nextBlock: 900 });
    const row = submitted({ searchBlock: 500 });
    expect(await confirmOperation(row, at, deps)).toBe(row);
    expect(verify).toHaveBeenLastCalledWith(
      expect.objectContaining({ searchBlock: 500 }),
      deps.chain,
    );
    expect(store.saveOperationSearchBlock).toHaveBeenCalledWith(OP_ID, 900);
    store.saveOperationSearchBlock.mockRejectedValueOnce(new Error('reset'));
    expect(await confirmOperation(row, at, deps)).toBe(row);
    expect(store.failOperation).not.toHaveBeenCalled();
  });

  it('a status read confirms at most every few seconds per operation', async () => {
    verify.mockResolvedValue({ kind: 'pending' });
    const row = submitted({ id: 'op_01jfz5k2m3n4p5q6r7s8t9v0zz' });
    await confirmOnRead(row, at, deps);
    await confirmOnRead(row, at, deps);
    expect(verify).toHaveBeenCalledTimes(1);
    deps.now.mockReturnValue(new Date(NOW.getTime() + 5_000));
    await confirmOnRead(row, at, deps);
    expect(verify).toHaveBeenCalledTimes(2);
  });
});

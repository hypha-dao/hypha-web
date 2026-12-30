import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
  saveOperationCheck: vi.fn(),
  noteOperationWriteFailure: vi.fn(),
  selectEarlierTries: vi.fn(),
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
  selectEarlierTries: (_r: unknown, ...a: unknown[]) =>
    store.selectEarlierTries(...a),
  noteOperationWriteFailure: (_r: unknown, ...a: unknown[]) =>
    store.noteOperationWriteFailure(...a),
  saveOperationCheck: (_r: unknown, ...a: unknown[]) =>
    store.saveOperationCheck(...a),
  confirmSpaceCreate: (_r: unknown, ...a: unknown[]) =>
    store.confirmSpaceCreate(...a),
}));
const index = {
  reserveSlug: vi.fn(),
  allowSlugRetry: vi.fn(),
  releaseSlug: vi.fn(),
  claimSpace: vi.fn(),
};
vi.mock('../../data-access/space-index', () => ({
  reserveSlug: (...a: unknown[]) => index.reserveSlug(...a),
  allowSlugRetry: (...a: unknown[]) => index.allowSlugRetry(...a),
  releaseSlug: (...a: unknown[]) => index.releaseSlug(...a),
  claimSpace: (...a: unknown[]) => index.claimSpace(...a),
}));
const verify = vi.fn();
vi.mock('../../app-operations/server/verify-space-create', () => ({
  verifySpaceCreate: (...a: unknown[]) => verify(...a),
}));

import {
  approveOperation,
  cancelOperation,
  checkApproval,
  loadApproval,
  reportTransaction,
  reportUserOperation,
  reportWalletError,
  type ApprovalDeps,
} from '../operation-approval';
import { checkOperation, confirmOperation } from '../confirm-operation';
import type { StoredOperation } from '../../app-operations/server/store';
import { operationEndsAt } from '../../app-operations/status';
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
  checkedAt: null,
  requestHash: 'h',
  ...over,
});

/** How a sent operation holds its slug: the same person again after 1 hour, anyone after 24. */
const heldFrom = (approvedAt: Date) => ({
  now: NOW,
  until: {
    retryFrom: new Date(approvedAt.getTime() + 60 * 60_000),
    expiresAt: new Date(approvedAt.getTime() + 24 * 60 * 60_000),
  },
  sent: true,
});

const submitted = (over: Partial<StoredOperation> = {}) =>
  op({
    status: 'submitted',
    approvedAt: new Date(NOW.getTime() - 30_000),
    expiresAt: operationEndsAt(new Date(NOW.getTime() - 30_000)),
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
  store.selectEarlierTries.mockResolvedValue([]);
  store.rejectOperation.mockResolvedValue(true);
  store.recordOperationUserOpHash.mockResolvedValue('recorded');
  store.recordOperationWalletError.mockResolvedValue(true);
  store.failOperation.mockResolvedValue(true);
  index.reserveSlug.mockResolvedValue(true);
  index.allowSlugRetry.mockResolvedValue(undefined);
  index.releaseSlug.mockResolvedValue(undefined);
  index.claimSpace.mockResolvedValue('claimed');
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

  describe('an earlier try of this person for the slug', () => {
    const first = submitted({ id: 'op_01jfz5k2m3n4p5q6r7s8t9v0first' });
    const afterCheck = (over: Partial<StoredOperation>) =>
      store.selectOperationById
        .mockResolvedValueOnce(op())
        .mockResolvedValue({ ...first, ...over });
    beforeEach(() => {
      store.selectEarlierTries.mockResolvedValue([first]);
    });

    it('is compared with the chain first; one that is not there does not stand in the way', async () => {
      verify.mockResolvedValue({
        kind: 'pending',
        nextBlock: 900,
        atHead: true,
      });
      afterCheck({ checkedAt: NOW });
      expect((await approve()).ok).toBe(true);
      expect(store.selectEarlierTries).toHaveBeenCalledWith({
        exceptId: OP_ID,
        personId: 7,
        slug: INPUT.slug,
      });
      expect(verify.mock.lastCall![0]).toMatchObject({ wide: true });
      expect(verify.mock.invocationCallOrder[0]!).toBeLessThan(
        store.isSpaceSlugTaken.mock.invocationCallOrder[0]!,
      );
    });

    it.each([
      ['the chain cannot be read', { kind: 'unavailable' }],
      ['the search did not get to the newest block', { kind: 'pending' }],
    ])('nothing is signed while %s', async (_name, answer) => {
      verify.mockResolvedValue(answer);
      afterCheck({ checkedAt: NOW });
      expect(await approve()).toEqual({ ok: false, code: 'unavailable' });
      expect(store.claimOperationForSigning).not.toHaveBeenCalled();
    });

    it('that made its Space: says so, now and when asked again', async () => {
      store.selectEarlierTries.mockResolvedValue([
        { ...first, status: 'confirmed' },
      ]);
      store.isSpaceSlugTaken.mockResolvedValue(true);
      expect(await approve()).toEqual({ ok: false, code: 'already_created' });
      expect(store.claimOperationForSigning).not.toHaveBeenCalled();
    });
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
    store.selectOperationById.mockResolvedValue(submitted({ checkedAt: NOW }));
    verify.mockResolvedValueOnce({ kind: 'pending' });
    expect(await confirmOperation(submitted(), at, deps)).toMatchObject({
      status: 'submitted',
      checkedAt: NOW,
    });
    // A chain that does not answer is no check.
    store.saveOperationCheck.mockClear();
    verify.mockResolvedValueOnce({ kind: 'unavailable' });
    const unread = submitted();
    expect(await confirmOperation(unread, at, deps)).toBe(unread);
    expect(store.saveOperationCheck).not.toHaveBeenCalled();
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
    store.selectOperationById.mockResolvedValue(submitted());
    expect((await confirmOperation(row, at, deps)).status).toBe('submitted');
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
    store.selectOperationById.mockResolvedValue(row);
    expect(await confirmOperation(row, at, deps)).toBe(row);
    expect(verify).toHaveBeenLastCalledWith(
      expect.objectContaining({ searchBlock: 500 }),
      deps.chain,
    );
    expect(store.saveOperationCheck).toHaveBeenCalledWith(OP_ID, {
      checkedAt: NOW,
      searchBlock: 900,
    });
    store.saveOperationCheck.mockRejectedValueOnce(new Error('reset'));
    expect(await confirmOperation(row, at, deps)).toBe(row);
    expect(store.failOperation).not.toHaveBeenCalled();
  });

  it('an app checks at most every few seconds per operation', async () => {
    verify.mockResolvedValue({ kind: 'pending' });
    const row = submitted({ id: 'op_01jfz5k2m3n4p5q6r7s8t9v0zz' });
    await checkOperation(row, at, deps);
    await checkOperation(row, at, deps);
    expect(verify).toHaveBeenCalledTimes(1);
    deps.now.mockReturnValue(new Date(NOW.getTime() + 5_000));
    await checkOperation(row, at, deps);
    expect(verify).toHaveBeenCalledTimes(2);
  });
});

describe('the slug across channels (#2784)', () => {
  const HOLDER = { channelId: CHANNEL.id, operationId: OP_ID, sub: SUB };
  const approve = () =>
    approveOperation({ ...where, signerProof: 'tok' }, deps);
  const verified = {
    kind: 'verified',
    txHash: TX,
    web3SpaceId: 1242,
    executor: '0x2222222222222222222222222222222222222222',
  };
  const confirm = () =>
    confirmOperation(submitted(), { channelId: CHANNEL.id, sub: SUB }, deps);
  const order = (fn: ReturnType<typeof vi.fn>) =>
    fn.mock.invocationCallOrder[0]!;

  it('approve reserves the slug before the operation is claimed', async () => {
    expect((await approve()).ok).toBe(true);
    expect(index.reserveSlug).toHaveBeenCalledWith('tidepool', HOLDER, {
      now: NOW,
      until: {
        retryFrom: new Date(NOW.getTime() + 10 * 60_000),
        expiresAt: new Date(NOW.getTime() + 24 * 60 * 60_000),
      },
    });
    expect(order(index.reserveSlug)).toBeLessThan(
      order(store.claimOperationForSigning),
    );
  });

  it('approve signs nothing when the slug is taken, or the index does not answer', async () => {
    index.reserveSlug.mockResolvedValueOnce(false);
    expect(await approve()).toEqual({ ok: false, code: 'slug_taken' });
    index.reserveSlug.mockRejectedValueOnce(new Error('down'));
    expect(await approve()).toEqual({ ok: false, code: 'unavailable' });
    expect(store.claimOperationForSigning).not.toHaveBeenCalled();
  });

  it('a refused claim gives the slug up only when the operation ended', async () => {
    store.claimOperationForSigning.mockResolvedValue(false);
    store.selectOperationById
      .mockResolvedValueOnce(op())
      .mockResolvedValueOnce(op({ status: 'signing' }));
    expect(await approve()).toEqual({ ok: false, code: 'not_pending' });
    expect(index.releaseSlug).not.toHaveBeenCalled();
    store.selectOperationById
      .mockResolvedValueOnce(op())
      .mockResolvedValueOnce(op({ status: 'rejected' }));
    expect(await approve()).toEqual({ ok: false, code: 'not_pending' });
    expect(index.releaseSlug).toHaveBeenCalledWith('tidepool', HOLDER);
  });

  it('the wallet hash holds the slug, and is recorded even when the index is down', async () => {
    store.selectOperationById.mockResolvedValue(
      op({ status: 'signing', approvedAt: NOW }),
    );
    index.reserveSlug.mockRejectedValueOnce(new Error('down'));
    const report = () =>
      reportUserOperation({ ...where, userOpHash: USER_OP }, deps);
    expect(await report()).toEqual({ ok: true, status: 'submitted' });
    expect(await report()).toEqual({ ok: true, status: 'submitted' });
    expect(index.reserveSlug).toHaveBeenLastCalledWith(
      'tidepool',
      HOLDER,
      heldFrom(NOW),
    );
  });

  it('a wallet error lets the same person try the slug again', async () => {
    store.selectOperationById.mockResolvedValue(op({ status: 'signing' }));
    expect(await reportWalletError(where, deps)).toMatchObject({ ok: true });
    expect(index.allowSlugRetry).toHaveBeenCalledWith('tidepool', HOLDER, {
      now: NOW,
    });
    expect(index.releaseSlug).not.toHaveBeenCalled();
  });

  it('confirm records the owner before the channel is written, and keeps it when that fails', async () => {
    verify.mockResolvedValue(verified);
    store.selectOperationById.mockResolvedValue(submitted());
    store.confirmSpaceCreate.mockRejectedValueOnce(new Error('down'));
    expect((await confirm()).status).toBe('submitted');
    expect(index.claimSpace).toHaveBeenCalledWith('tidepool', HOLDER, {
      web3SpaceId: 1242,
      now: NOW,
    });
    expect(order(index.claimSpace)).toBeLessThan(
      order(store.confirmSpaceCreate),
    );
    expect(index.releaseSlug).not.toHaveBeenCalled();
    expect(store.failOperation).not.toHaveBeenCalled();
  });

  it('confirm writes nothing in the channel while the index does not answer', async () => {
    verify.mockResolvedValue(verified);
    index.claimSpace.mockRejectedValueOnce(new Error('down'));
    expect((await confirm()).status).toBe('submitted');
    expect(store.confirmSpaceCreate).not.toHaveBeenCalled();
    expect(store.failOperation).not.toHaveBeenCalled();
  });

  it.each([
    ['slug_taken', 'slug_taken'],
    ['other_channel', 'space_exists'],
  ])('confirm fails on %s, keeping the on-chain id', async (claim, code) => {
    verify.mockResolvedValue(verified);
    index.claimSpace.mockResolvedValueOnce(claim);
    await confirm();
    expect(store.confirmSpaceCreate).not.toHaveBeenCalled();
    expect(store.failOperation).toHaveBeenCalledWith(
      OP_ID,
      expect.objectContaining({ code, web3SpaceId: 1242 }),
    );
  });

  it('a refusal on chain frees the slug', async () => {
    verify.mockResolvedValue({
      kind: 'refused',
      reason: 'chain_failed',
      txHash: TX,
    });
    await confirm();
    expect(index.releaseSlug).toHaveBeenCalledWith('tidepool', HOLDER);
    expect(store.failOperation).toHaveBeenCalled();
  });
});

describe('the slug hold after review (#2784)', () => {
  const HOLDER = { channelId: CHANNEL.id, operationId: OP_ID, sub: SUB };
  const held = heldFrom(new Date(NOW.getTime() - 30_000));
  const signing = () =>
    op({ status: 'signing', approvedAt: new Date(NOW.getTime() - 30_000) });

  it('approve checks the expiry with the time after the reservation, and ends signing when the retry starts', async () => {
    const later = new Date(NOW.getTime() + 2_000);
    deps
      .now!.mockReturnValueOnce(NOW)
      .mockReturnValueOnce(NOW)
      .mockReturnValue(later);
    expect(
      (await approveOperation({ ...where, signerProof: 't' }, deps)).ok,
    ).toBe(true);
    expect(store.claimOperationForSigning).toHaveBeenCalledWith(
      { id: OP_ID, personId: 7 },
      { now: later, signingUntil: new Date(NOW.getTime() + 10 * 60_000) },
    );
    expect(index.reserveSlug).toHaveBeenCalledWith('tidepool', HOLDER, {
      now: NOW,
      until: {
        retryFrom: new Date(NOW.getTime() + 10 * 60_000),
        expiresAt: new Date(NOW.getTime() + 24 * 60 * 60_000),
      },
    });
  });

  it('the same hash reported again holds the slug again while submitted, and not once it ended', async () => {
    store.selectOperationById.mockResolvedValue(submitted());
    await reportUserOperation({ ...where, userOpHash: USER_OP }, deps);
    expect(index.reserveSlug).toHaveBeenCalledWith('tidepool', HOLDER, held);
    index.reserveSlug.mockClear();
    store.selectOperationById.mockResolvedValue(
      submitted({ status: 'confirmed', txHash: TX }),
    );
    await reportUserOperation({ ...where, userOpHash: USER_OP }, deps);
    expect(index.reserveSlug).not.toHaveBeenCalled();
  });

  it('a hold written after the operation failed is given back', async () => {
    store.selectOperationById
      .mockResolvedValueOnce(signing())
      .mockResolvedValue(submitted({ status: 'failed' }));
    expect(
      await reportUserOperation({ ...where, userOpHash: USER_OP }, deps),
    ).toEqual({ ok: true, status: 'submitted' });
    expect(index.reserveSlug).toHaveBeenCalledWith('tidepool', HOLDER, held);
    expect(index.releaseSlug).toHaveBeenCalledWith('tidepool', HOLDER);
  });

  it('a hold written after the operation was confirmed gives back only the reservation', async () => {
    store.selectOperationById
      .mockResolvedValueOnce(signing())
      .mockResolvedValue(submitted({ status: 'confirmed', txHash: TX }));
    await reportUserOperation({ ...where, userOpHash: USER_OP }, deps);
    expect(index.reserveSlug).toHaveBeenCalledWith('tidepool', HOLDER, held);
    // Without an on-chain id, releaseSlug deletes a reservation only, never an owned slug.
    expect(index.releaseSlug).toHaveBeenCalledWith('tidepool', HOLDER);
  });

  it('a hold another operation has is logged, and fails nothing', async () => {
    store.selectOperationById
      .mockResolvedValueOnce(signing())
      .mockResolvedValue(submitted());
    index.reserveSlug.mockResolvedValueOnce(false);
    expect(
      await reportUserOperation({ ...where, userOpHash: USER_OP }, deps),
    ).toEqual({ ok: true, status: 'submitted' });
    expect(console.warn).toHaveBeenCalledWith(
      '[app-operations] slug not held',
      { operationId: OP_ID },
    );
    expect(index.releaseSlug).not.toHaveBeenCalled();
  });

  it('every confirm holds the slug again, so a lost hold comes back', async () => {
    store.selectOperationById.mockResolvedValue(submitted());
    verify.mockResolvedValue({ kind: 'pending' });
    await confirmOperation(
      submitted(),
      { channelId: CHANNEL.id, sub: SUB },
      deps,
    );
    expect(index.reserveSlug).toHaveBeenCalledWith('tidepool', HOLDER, held);
  });

  it('a Space that cannot be saved gives back only its own claim', async () => {
    store.selectOperationById.mockResolvedValue(submitted());
    verify.mockResolvedValue({
      kind: 'verified',
      txHash: TX,
      web3SpaceId: 1242,
      executor: '0x2222222222222222222222222222222222222222',
    });
    index.claimSpace.mockResolvedValueOnce('slug_taken');
    await confirmOperation(
      submitted(),
      { channelId: CHANNEL.id, sub: SUB },
      deps,
    );
    expect(index.releaseSlug).toHaveBeenCalledWith('tidepool', HOLDER, {
      web3SpaceId: 1242,
    });
  });
  it('a failed operation frees the slug again after the failure is saved, so a hold written between does not stay', async () => {
    store.selectOperationById.mockResolvedValue(submitted());
    verify.mockResolvedValue({
      kind: 'refused',
      reason: 'chain_failed',
      txHash: TX,
    });
    const warn = vi.spyOn(console, 'error').mockImplementation(() => {});
    index.releaseSlug
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('down'));
    await confirmOperation(
      submitted(),
      { channelId: CHANNEL.id, sub: SUB },
      deps,
    );
    const [first, second] = index.releaseSlug.mock.invocationCallOrder;
    const failed = store.failOperation.mock.invocationCallOrder[0]!;
    expect(first).toBeLessThan(failed);
    expect(second).toBeGreaterThan(failed);
    expect(warn).toHaveBeenCalledWith(
      '[app-operations] confirm: slug not freed after failure',
      expect.objectContaining({ operationId: OP_ID }),
    );
    warn.mockRestore();
  });

  it('a Space that cannot be saved frees its claim again after the failure is saved', async () => {
    store.selectOperationById.mockResolvedValue(submitted());
    verify.mockResolvedValue({
      kind: 'verified',
      txHash: TX,
      web3SpaceId: 1242,
      executor: '0x2222222222222222222222222222222222222222',
    });
    index.claimSpace.mockResolvedValueOnce('slug_taken');
    await confirmOperation(
      submitted(),
      { channelId: CHANNEL.id, sub: SUB },
      deps,
    );
    expect(index.releaseSlug).toHaveBeenCalledTimes(2);
    expect(index.releaseSlug.mock.invocationCallOrder[1]).toBeGreaterThan(
      store.failOperation.mock.invocationCallOrder[0]!,
    );
  });
});

describe('reading changes nothing', () => {
  it('opening the page shows a submitted operation as it is saved', async () => {
    store.selectOperationById.mockResolvedValue(submitted());
    expect(await loadApproval(where, deps)).toMatchObject({
      ok: true,
      view: { status: 'submitted' },
    });
    expect(verify).not.toHaveBeenCalled();
    for (const write of [
      ...Object.entries(store)
        .filter(([name]) => !/^(select|isSpace)/.test(name))
        .map(([, fn]) => fn),
      ...Object.values(index),
    ])
      expect(write).not.toHaveBeenCalled();
  });

  it('the page asking for the state compares it with the chain', async () => {
    store.selectOperationById.mockResolvedValue(submitted());
    verify.mockResolvedValue({ kind: 'pending' });
    expect(await checkApproval(where, deps)).toMatchObject({
      ok: true,
      view: { status: 'submitted' },
    });
    expect(verify).toHaveBeenCalledTimes(1);
    expect(store.saveOperationCheck).toHaveBeenCalled();
  });
});

describe('the end of a submitted operation', () => {
  const at = { channelId: CHANNEL.id, sub: SUB };
  const HOLDER = { channelId: CHANNEL.id, operationId: OP_ID, sub: SUB };
  const DAY = 24 * 60 * 60_000;
  const over = () => submitted({ approvedAt: new Date(NOW.getTime() - DAY) });
  const verified = {
    kind: 'verified',
    txHash: TX,
    web3SpaceId: 42,
    executor: '0x3333333333333333333333333333333333333333',
  };

  it('asks how far the search got only once the end is past', async () => {
    verify.mockResolvedValue({ kind: 'pending' });
    await confirmOperation(
      submitted({ approvedAt: new Date(NOW.getTime() - DAY + 1) }),
      at,
      deps,
    );
    expect(verify.mock.lastCall![0]).toMatchObject({ endedAt: null });
    await confirmOperation(over(), at, deps);
    expect(verify.mock.lastCall![0]).toMatchObject({ endedAt: NOW });
  });

  it('fails as timed_out when the whole time was searched, and frees the slug', async () => {
    verify.mockResolvedValue({ kind: 'pending', nextBlock: 900, ended: true });
    await confirmOperation(over(), at, deps);
    expect(store.failOperation).toHaveBeenCalledWith(OP_ID, {
      code: 'timed_out',
      txHash: null,
      now: NOW,
    });
    expect(index.releaseSlug).toHaveBeenCalledWith('tidepool', HOLDER);
    // Its hold is over: nothing holds the slug again.
    expect(index.reserveSlug).not.toHaveBeenCalled();
  });

  it('decides nothing while the search is not there yet, or the chain does not answer', async () => {
    for (const answer of [
      { kind: 'pending', nextBlock: 900, ended: false },
      { kind: 'unavailable' },
    ]) {
      verify.mockResolvedValueOnce(answer);
      await confirmOperation(over(), at, deps);
    }
    expect(store.failOperation).not.toHaveBeenCalled();
  });

  it('saves a Space found on chain, however late the check is', async () => {
    verify.mockResolvedValue(verified);
    store.confirmSpaceCreate.mockResolvedValue({ kind: 'confirmed' });
    await confirmOperation(
      submitted({ approvedAt: new Date(NOW.getTime() - 9 * DAY) }),
      at,
      deps,
    );
    expect(store.confirmSpaceCreate).toHaveBeenCalled();
    expect(store.failOperation).not.toHaveBeenCalled();
  });

  describe('when the Space cannot be saved', () => {
    const again = () => {
      const row = over();
      row.errorCode = 'write_failed';
      return row;
    };
    beforeEach(() => {
      verify.mockResolvedValue(verified);
      store.confirmSpaceCreate.mockRejectedValue(new Error('down'));
      store.selectOperationById.mockResolvedValue(over());
    });
    afterEach(() => {
      store.confirmSpaceCreate.mockReset();
    });

    it('the first failure is noted and ends nothing, also after the end', async () => {
      await confirmOperation(over(), at, deps);
      expect(store.noteOperationWriteFailure).toHaveBeenCalledWith(OP_ID, {
        txHash: TX,
        now: NOW,
      });
      expect(store.failOperation).not.toHaveBeenCalled();
      expect(index.releaseSlug).not.toHaveBeenCalled();
    });

    it('one verified before never times out, and never counts as absent', async () => {
      verify.mockResolvedValue({
        kind: 'pending',
        nextBlock: 900,
        ended: true,
        atHead: true,
      });
      const onAbsent = vi.fn();
      const row = again();
      row.txHash = TX;
      await confirmOperation(row, { ...at, onAbsent }, deps);
      expect(verify.mock.lastCall![0]).toMatchObject({ knownTxHash: TX });
      expect(onAbsent).not.toHaveBeenCalled();
      expect(store.failOperation).not.toHaveBeenCalled();
      expect(store.saveOperationCheck).toHaveBeenCalled();
    });

    it('a second one after the end ends it, and then gives its claim back', async () => {
      await confirmOperation(again(), at, deps);
      expect(store.failOperation).toHaveBeenCalledWith(OP_ID, {
        code: 'write_failed',
        txHash: TX,
        web3SpaceId: 42,
        now: NOW,
      });
      expect(index.releaseSlug).toHaveBeenCalledWith('tidepool', HOLDER, {
        web3SpaceId: 42,
      });
      expect(store.failOperation.mock.invocationCallOrder[0]!).toBeLessThan(
        index.releaseSlug.mock.invocationCallOrder[0]!,
      );
    });

    it('gives nothing back when another check saved the Space meanwhile', async () => {
      store.failOperation.mockResolvedValueOnce(false);
      await confirmOperation(again(), at, deps);
      expect(index.releaseSlug).not.toHaveBeenCalled();
    });

    it('decides nothing while the index does not answer, or the failure cannot be saved', async () => {
      index.claimSpace.mockRejectedValueOnce(new Error('down'));
      const row = again();
      expect(await confirmOperation(row, at, deps)).toBe(row);
      expect(store.failOperation).not.toHaveBeenCalled();
      store.failOperation.mockRejectedValueOnce(new Error('down'));
      expect(await confirmOperation(row, at, deps)).toBe(row);
      expect(index.releaseSlug).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['failed', 1],
    ['confirmed', 0],
  ] as const)(
    'a check that finds it %s by another one gives its own claim back %s time(s)',
    async (status, times) => {
      verify.mockResolvedValue(verified);
      store.confirmSpaceCreate.mockResolvedValueOnce({ kind: 'not_submitted' });
      store.selectOperationById.mockResolvedValue(submitted({ status }));
      expect((await confirmOperation(over(), at, deps)).status).toBe(status);
      expect(index.releaseSlug).toHaveBeenCalledTimes(times);
    },
  );

  it('ends also when the person has no wallet any more, but not when the lookup is down', async () => {
    verify.mockResolvedValue({ kind: 'pending', ended: true });
    deps.wallet.mockResolvedValueOnce({ ok: false });
    await confirmOperation(over(), at, deps);
    expect(verify).not.toHaveBeenCalled();
    deps.wallet.mockResolvedValue({ ok: true, wallet: null });
    await confirmOperation(submitted(), at, deps);
    expect(verify).not.toHaveBeenCalled();
    await confirmOperation(over(), at, deps);
    expect(verify.mock.lastCall![0].wallet).toBeNull();
    expect(store.failOperation).toHaveBeenCalledWith(
      OP_ID,
      expect.objectContaining({ code: 'timed_out' }),
    );
  });

  describe('a check of a failed operation', () => {
    const failed = (web3SpaceId: number | null) => {
      const row = over();
      row.status = 'failed';
      row.errorCode = 'write_failed';
      row.result = { spaceId: null, spaceSlug: null, web3SpaceId } as never;
      return row;
    };

    it('gives its claim back again, in case that failed, and looks for nothing', async () => {
      const row = failed(42);
      expect(await checkOperation(row, at, deps)).toBe(row);
      expect(index.releaseSlug).toHaveBeenCalledWith('tidepool', HOLDER, {
        web3SpaceId: 42,
      });
      expect(verify).not.toHaveBeenCalled();
      index.releaseSlug.mockRejectedValueOnce(new Error('down'));
      expect(await confirmOperation(row, at, deps)).toBe(row);
    });

    it('gives nothing back without an on-chain id, or while a Space here has the slug', async () => {
      await confirmOperation(failed(null), at, deps);
      store.isSpaceSlugTaken.mockResolvedValue(true);
      await confirmOperation(failed(42), at, deps);
      expect(index.releaseSlug).not.toHaveBeenCalled();
    });
  });

  it('is final: a failed operation is never looked for again', async () => {
    const failed = over();
    failed.status = 'failed';
    failed.errorCode = 'timed_out';
    expect(await confirmOperation(failed, at, deps)).toBe(failed);
    expect(verify).not.toHaveBeenCalled();
  });
});

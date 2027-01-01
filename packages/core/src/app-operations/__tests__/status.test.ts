import { describe, expect, it } from 'vitest';
import {
  approvalUrlOf,
  isFinal,
  isOpen,
  OPERATION_ERROR_MESSAGES,
  operationEndsAt,
  readOperationState,
  readOperationStatus,
  viewOperation,
  type OperationRow,
} from '../status';
import {
  parseSpaceCreateInput,
  spaceCreateChainSettings,
} from '../space-create';

const T0 = new Date('2026-12-16T12:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);

const row = (over: Partial<OperationRow> = {}): OperationRow => ({
  id: 'op_0123456789abcdefghjkmnpqrs',
  clientId: 'c',
  personId: 1,
  type: 'space.create',
  input: { title: 'T' },
  status: 'pending',
  expiresAt: at(600_000),
  approvedAt: null,
  userOpHash: null,
  txHash: null,
  result: null,
  errorCode: null,
  createdAt: T0,
  checkedAt: null,
  ...over,
});

describe('readOperationStatus (#3010)', () => {
  it('pending reads expired from its expiry on', () => {
    expect(readOperationStatus(row(), at(599_999))).toBe('pending');
    expect(readOperationStatus(row(), at(600_000))).toBe('expired');
  });

  it('signing with no hash past its window reads unknown, never expired', () => {
    const signing = row({ status: 'signing' });
    expect(readOperationStatus(signing, at(1))).toBe('signing');
    expect(readOperationStatus(signing, at(600_000))).toBe('unknown');
  });

  it('signing with no hash ends 24 hours after its approval', () => {
    const signing = row({ status: 'signing', approvedAt: T0 });
    const end = operationEndsAt(T0);
    expect(end).toEqual(at(24 * 60 * 60_000));
    const before = new Date(end.getTime() - 1);
    expect(readOperationState(signing, before)).toEqual({
      status: 'unknown',
      errorCode: 'unknown',
    });
    expect(readOperationState(signing, end)).toEqual({
      status: 'failed',
      errorCode: 'not_reported',
    });
  });

  it('submitted past its end reads unknown until a check settles it', () => {
    const sent = row({
      status: 'submitted',
      approvedAt: T0,
      userOpHash: '0xab',
      expiresAt: operationEndsAt(T0),
    });
    expect(readOperationStatus(sent, at(600_000))).toBe('submitted');
    // The end counts from the approval, also for a row that kept the end of its signing window.
    expect(
      viewOperation(
        { ...sent, expiresAt: at(600_000) },
        {
          now: at(700_000),
          approvalBase: 'https://auth.example.org',
          channelSlug: 'argonauts',
        },
      ),
    ).toMatchObject({
      status: 'submitted',
      expiresAt: operationEndsAt(T0).toISOString(),
    });
    expect(readOperationState(sent, operationEndsAt(T0))).toEqual({
      status: 'unknown',
      errorCode: 'not_checked',
    });
  });

  it('signing with a hash keeps reading signing', () => {
    expect(
      readOperationStatus(
        row({ status: 'signing', userOpHash: '0xab' }),
        at(9e9),
      ),
    ).toBe('signing');
  });

  it('final statuses stay as stored', () => {
    for (const status of ['confirmed', 'rejected', 'failed'] as const)
      expect(readOperationStatus(row({ status }), at(9e9))).toBe(status);
  });

  it('open and final', () => {
    expect(isOpen('pending')).toBe(true);
    expect(isOpen('signing')).toBe(true);
    expect(isOpen('submitted')).toBe(true);
    expect(isOpen('unknown')).toBe(false);
    expect(isFinal('expired')).toBe(true);
    expect(isFinal('unknown')).toBe(false);
    expect(isFinal('submitted')).toBe(false);
  });
});

describe('viewOperation', () => {
  const opts = (now: Date) => ({
    now,
    approvalBase: 'https://auth.example.org',
    channelSlug: 'argonauts',
  });

  it('shows the result only once confirmed, never the person or the request hash', () => {
    const confirmed = viewOperation(
      row({
        status: 'confirmed',
        txHash: '0xtx',
        result: { spaceId: 4, spaceSlug: 'tide', web3SpaceId: 99 },
      }),
      opts(at(1)),
    );
    expect(confirmed).toMatchObject({
      status: 'confirmed',
      txHash: '0xtx',
      result: { spaceSlug: 'tide', web3SpaceId: 99 },
      expiresAt: null,
      error: null,
    });
    expect(confirmed.result).not.toHaveProperty('spaceId');
    expect(confirmed).not.toHaveProperty('personId');
    expect(confirmed).not.toHaveProperty('clientId');
  });

  it('failed carries its code and plain words; unknown tells the person to check', () => {
    expect(
      viewOperation(
        row({ status: 'failed', errorCode: 'slug_taken' }),
        opts(at(1)),
      ).error,
    ).toMatchObject({ code: 'slug_taken' });
    expect(
      viewOperation(row({ status: 'signing' }), opts(at(600_000))).error
        ?.message,
    ).toMatch(/Check your wallet/);
  });

  it('offers a check only while the chain can still change the answer', () => {
    const sent = {
      status: 'submitted',
      approvedAt: T0,
      userOpHash: '0xab',
      expiresAt: operationEndsAt(T0),
      checkedAt: at(5_000),
    } as const;
    const check = [
      {
        name: 'check',
        method: 'POST',
        href: '/api/v2/operations/op_0123456789abcdefghjkmnpqrs/check',
      },
    ];
    expect(viewOperation(row(sent), opts(at(6_000)))).toMatchObject({
      status: 'submitted',
      checkedAt: at(5_000).toISOString(),
      actions: check,
    });
    // Past its end and not settled: still worth a check.
    expect(viewOperation(row(sent), opts(at(9e9)))).toMatchObject({
      status: 'unknown',
      error: { code: 'not_checked' },
      actions: check,
    });
    for (const over of [
      { status: 'pending' },
      { status: 'signing', approvedAt: T0 },
      { status: 'confirmed' },
      { status: 'rejected' },
      { status: 'failed', errorCode: 'timed_out' },
    ] as const)
      expect(viewOperation(row(over), opts(at(1)))).toMatchObject({
        checkedAt: null,
        actions: [],
      });
  });

  it('the approval link is on the auth host, with channel and id', () => {
    expect(
      approvalUrlOf('https://auth.example.org/', 'argonauts', 'op_x'),
    ).toBe('https://auth.example.org/auth/approve/argonauts/op_x');
  });
});

describe('parseSpaceCreateInput', () => {
  it('trims, fixes the create form settings, and keeps a sent slug', () => {
    const r = parseSpaceCreateInput({
      title: '  Tide  ',
      description: ' d ',
      slug: 'my-tide',
      joinMethod: 0,
      access: 1,
    });
    expect(r).toEqual({
      ok: true,
      input: {
        title: 'Tide',
        description: 'd',
        slug: 'my-tide',
        sandbox: false,
        unity: 80,
        quorum: 50,
        votingPowerSource: 2,
        exitMethod: 1,
        joinMethod: 0,
        access: 1,
        discoverability: 0,
      },
    });
    if (r.ok)
      expect(spaceCreateChainSettings(r.input)).toEqual({
        unity: 80,
        quorum: 50,
        votingPowerSource: 2,
        exitMethod: 1,
        joinMethod: 0,
        access: 1,
        discoverability: 0,
      });
  });

  it('refuses unknown fields by name', () => {
    expect(
      parseSpaceCreateInput({ title: 'T', description: 'd', logoUrl: 'x' }),
    ).toEqual({
      ok: false,
      field: 'input',
      message: 'Unknown field: logoUrl.',
    });
  });
});

describe('what an app is told about an ending (#3010)', () => {
  it('is plain words, with no technical ones', () => {
    for (const [code, message] of Object.entries(OPERATION_ERROR_MESSAGES))
      expect(message, code).not.toMatch(
        /\b(on[- ]chain|chain|hash|user operation|slug|role)\b/i,
      );
  });
});

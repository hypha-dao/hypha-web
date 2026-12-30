import { describe, expect, it } from 'vitest';
import { addDuration, frequencyFromCompensationPeriod } from '../constants';
import {
  schemaCoreContributorRole,
  schemaCreateCoreContributorRole,
} from '../validation';

const valid = {
  recipient: '0x1111111111111111111111111111111111111111',
  roleTitle: 'Community steward',
  durationValue: 6,
  durationUnit: 'months' as const,
  timeCommitmentPercent: 50,
  frequency: 'monthly' as const,
  compensationPeriod: 'month' as const,
  payouts: [
    { amount: '500', token: '0x2222222222222222222222222222222222222222' },
  ],
  responsibilities: [
    { text: 'Host weekly calls' },
    { text: 'Onboard members' },
  ],
};

describe('schemaCoreContributorRole', () => {
  it('accepts a complete role with multiple tokens and responsibilities', () => {
    const parsed = schemaCoreContributorRole.parse({
      ...valid,
      payouts: [
        { amount: '500', token: '0x2222222222222222222222222222222222222222' },
        { amount: '10', token: '0x3333333333333333333333333333333333333333' },
      ],
    });
    expect(parsed.payouts).toHaveLength(2);
    expect(parsed.responsibilities).toHaveLength(2);
    expect(parsed.roleTitle).toBe('Community steward');
  });

  it('accepts a role without how-often frequency', () => {
    const { frequency: _ignored, ...withoutFrequency } = valid;
    const parsed = schemaCoreContributorRole.parse(withoutFrequency);
    expect(parsed.compensationPeriod).toBe('month');
    expect(parsed.frequency).toBeUndefined();
  });

  it('rejects an empty role title', () => {
    const result = schemaCoreContributorRole.safeParse({
      ...valid,
      roleTitle: '   ',
    });
    expect(result.success).toBe(false);
  });

  it('rejects a missing token payout', () => {
    const result = schemaCoreContributorRole.safeParse({
      ...valid,
      payouts: [],
    });
    expect(result.success).toBe(false);
  });

  it('rejects empty responsibilities', () => {
    const result = schemaCoreContributorRole.safeParse({
      ...valid,
      responsibilities: [],
    });
    expect(result.success).toBe(false);
  });

  it('rejects non-finite or scientific-notation payout amounts', () => {
    for (const amount of [
      'Infinity',
      '-Infinity',
      'NaN',
      '1e2',
      '1e+2',
      '-1',
      '0',
    ]) {
      const result = schemaCoreContributorRole.safeParse({
        ...valid,
        payouts: [{ amount, token: valid.payouts[0].token }],
      });
      expect(result.success).toBe(false);
    }
  });

  it('accepts a decimal amount and trims the token', () => {
    const parsed = schemaCoreContributorRole.parse({
      ...valid,
      payouts: [
        {
          amount: '1.50',
          token: '  0x2222222222222222222222222222222222222222  ',
        },
      ],
    });
    expect(parsed.payouts).toEqual([
      {
        amount: '1.50',
        token: '0x2222222222222222222222222222222222222222',
      },
    ]);
  });
});

describe('schemaCoreContributorRole time commitment', () => {
  function messageFor(timeCommitmentPercent: unknown): string | undefined {
    const result = schemaCoreContributorRole.safeParse({
      ...valid,
      timeCommitmentPercent,
    });
    if (result.success) return undefined;
    const issues = result.error.issues.filter(
      (issue) => issue.path.join('.') === 'timeCommitmentPercent',
    );
    // Every rejection here is about this field and nothing else.
    expect(issues).toHaveLength(result.error.issues.length);
    return issues[0]?.message;
  }

  it.each([1, 50, 100])('accepts the whole percent %s', (value) => {
    const parsed = schemaCoreContributorRole.parse({
      ...valid,
      timeCommitmentPercent: value,
    });
    expect(parsed.timeCommitmentPercent).toBe(value);
  });

  it.each([
    ['1', 1],
    ['100', 100],
    [' 75 ', 75],
  ])('reads the form text %j as the number %s', (text, value) => {
    const parsed = schemaCoreContributorRole.parse({
      ...valid,
      timeCommitmentPercent: text,
    });
    expect(parsed.timeCommitmentPercent).toBe(value);
  });

  it.each([0, -1, -50, '0', '-5'])('rejects %j as below 1%%', (value) => {
    expect(messageFor(value)).toBe('Time commitment must be at least 1%.');
  });

  it.each([101, 1000, '101'])('rejects %j as above 100%%', (value) => {
    expect(messageFor(value)).toBe('Time commitment must be 100% or less.');
  });

  it.each([0.5, 50.5, 99.9, '50.5', '1.5', Number.POSITIVE_INFINITY])(
    'rejects the fraction %j',
    (value) => {
      expect(messageFor(value)).toBe('Time commitment must be a whole number.');
    },
  );

  it.each(['abc', '50%', 'fifty', '1e2', '0x10', '5 0', Number.NaN, true, {}])(
    'rejects the non-numeric input %j',
    (value) => {
      expect(messageFor(value)).toBe('Time commitment must be a number.');
    },
  );

  it.each([undefined, null, '', '   '])(
    'asks for a value when it is %j',
    (value) => {
      expect(messageFor(value)).toBe('Please enter a time commitment.');
    },
  );

  it('is required when the key is left out', () => {
    const { timeCommitmentPercent: _left, ...without } = valid;
    const result = schemaCoreContributorRole.safeParse(without);
    expect(result.success).toBe(false);
  });

  it('is required and bounded on the server schema too', () => {
    const base = { ...valid, spaceId: 8, documentId: 10 };
    expect(schemaCreateCoreContributorRole.safeParse(base).success).toBe(true);
    for (const timeCommitmentPercent of [0, 101, 50.5, 'abc', undefined]) {
      expect(
        schemaCreateCoreContributorRole.safeParse({
          ...base,
          timeCommitmentPercent,
        }).success,
      ).toBe(false);
    }
    for (const timeCommitmentPercent of [1, 100]) {
      expect(
        schemaCreateCoreContributorRole.safeParse({
          ...base,
          timeCommitmentPercent,
        }).success,
      ).toBe(true);
    }
  });
});

describe('frequencyFromCompensationPeriod', () => {
  it('maps compensation period onto a stored frequency', () => {
    expect(frequencyFromCompensationPeriod('month')).toBe('monthly');
    expect(frequencyFromCompensationPeriod('week')).toBe('weekly');
    expect(frequencyFromCompensationPeriod('one_time')).toBe('one_time');
  });
});

describe('addDuration', () => {
  it('adds months without depending on local timezone', () => {
    const start = new Date('2026-01-15T00:00:00.000Z');
    expect(addDuration(start, 6, 'months').toISOString()).toBe(
      '2026-07-15T00:00:00.000Z',
    );
  });

  it('adds weeks as 7-day steps', () => {
    const start = new Date('2026-01-01T00:00:00.000Z');
    expect(addDuration(start, 2, 'weeks').toISOString()).toBe(
      '2026-01-15T00:00:00.000Z',
    );
  });
});

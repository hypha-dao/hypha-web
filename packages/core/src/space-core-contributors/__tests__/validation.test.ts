import { describe, expect, it } from 'vitest';
import { addDuration, frequencyFromCompensationPeriod } from '../constants';
import { schemaCoreContributorRole } from '../validation';

const valid = {
  recipient: '0x1111111111111111111111111111111111111111',
  roleTitle: 'Community steward',
  durationValue: 6,
  durationUnit: 'months' as const,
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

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

/** A copy of `value` without the named keys: the fields left out of a form. */
function without(value: Record<string, unknown>, ...keys: string[]) {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !keys.includes(key)),
  );
}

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

  it('accepts a role with neither a compensation period nor expected compensation', () => {
    const parsed = schemaCoreContributorRole.parse(
      without(valid, 'compensationPeriod', 'payouts', 'frequency'),
    );
    expect(parsed.compensationPeriod).toBeUndefined();
    expect(parsed.payouts).toEqual([]);
    expect(parsed.roleTitle).toBe('Community steward');
  });

  it('accepts expected compensation without a period, and a period without compensation', () => {
    const onlyPayouts = schemaCoreContributorRole.parse(
      without(valid, 'compensationPeriod'),
    );
    expect(onlyPayouts.compensationPeriod).toBeUndefined();
    expect(onlyPayouts.payouts).toEqual(valid.payouts);

    const onlyPeriod = schemaCoreContributorRole.parse(
      without(valid, 'payouts'),
    );
    expect(onlyPeriod.compensationPeriod).toBe('month');
    expect(onlyPeriod.payouts).toEqual([]);
  });

  it.each([[[]], [[{ amount: '', token: '' }]], [[{}]], [undefined]])(
    'reads the payouts %j as no expected compensation',
    (payouts) => {
      const parsed = schemaCoreContributorRole.parse({ ...valid, payouts });
      expect(parsed.payouts).toEqual([]);
    },
  );

  it.each([[''], [null], [undefined]])(
    'reads the compensation period %j as not given',
    (compensationPeriod) => {
      const parsed = schemaCoreContributorRole.parse({
        ...valid,
        compensationPeriod,
      });
      expect(parsed.compensationPeriod).toBeUndefined();
    },
  );

  it('still rejects a compensation period that is not one of the periods', () => {
    const result = schemaCoreContributorRole.safeParse({
      ...valid,
      compensationPeriod: 'fortnight',
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['compensationPeriod']);
      expect(result.error.issues[0]?.message).toBe(
        'Please choose the period this compensation covers.',
      );
    }
  });

  it('drops a blank row but still rejects a half-filled one, at its own row', () => {
    const token = '0x2222222222222222222222222222222222222222';
    const missingToken = schemaCoreContributorRole.safeParse({
      ...valid,
      payouts: [
        { amount: '', token: '' },
        { amount: '5', token: '' },
      ],
    });
    expect(missingToken.success).toBe(false);
    if (!missingToken.success) {
      expect(missingToken.error.issues.map((issue) => issue.path)).toEqual([
        ['payouts', 1, 'token'],
      ]);
    }

    const missingAmount = schemaCoreContributorRole.safeParse({
      ...valid,
      payouts: [{ amount: '', token }],
    });
    expect(missingAmount.success).toBe(false);
    if (!missingAmount.success) {
      expect(missingAmount.error.issues[0]?.path).toEqual([
        'payouts',
        0,
        'amount',
      ]);
    }

    const kept = schemaCoreContributorRole.parse({
      ...valid,
      payouts: [
        { amount: '', token: '' },
        { amount: '5', token },
      ],
    });
    expect(kept.payouts).toEqual([{ amount: '5', token }]);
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
    expect(frequencyFromCompensationPeriod('quarter')).toBe('quarterly');
    expect(frequencyFromCompensationPeriod('year')).toBe('annually');
    expect(frequencyFromCompensationPeriod('one_time')).toBe('one_time');
  });

  it('stores the default frequency for a role with no compensation period', () => {
    expect(frequencyFromCompensationPeriod(undefined)).toBe('monthly');
    expect(frequencyFromCompensationPeriod(null)).toBe('monthly');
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

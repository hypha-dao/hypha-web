import { describe, expect, it } from 'vitest';
import { TOKENS } from '../../common/web3/tokens';
import {
  coreContributorFormFromRecord,
  displayCoreContributorToken,
  parseCoreContributorPayouts,
  parseCoreContributorTimeCommitmentPercent,
  normalizeCoreContributorResponsibilities,
} from '../form';
import type { CoreContributorRecord } from '../types';

describe('displayCoreContributorToken', () => {
  it('resolves space-catalogue addresses to symbols', () => {
    expect(
      displayCoreContributorToken(
        '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
        TOKENS,
      ),
    ).toBe('USDC');
    expect(
      displayCoreContributorToken(
        '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42',
        TOKENS,
      ),
    ).toBe('EURC');
  });

  it('keeps a readable fallback when the symbol cannot be resolved', () => {
    expect(
      displayCoreContributorToken(
        '0x1111111111111111111111111111111111111111',
        TOKENS,
      ),
    ).toBe('0x1111…1111');
    expect(displayCoreContributorToken('USDC', TOKENS)).toBe('USDC');
  });
});

describe('parseCoreContributorPayouts', () => {
  it('parses a JSON array string', () => {
    expect(
      parseCoreContributorPayouts(
        JSON.stringify([
          {
            amount: '500',
            token: '0x2222222222222222222222222222222222222222',
          },
        ]),
      ),
    ).toEqual([
      {
        amount: '500',
        token: '0x2222222222222222222222222222222222222222',
      },
    ]);
  });

  it('rejects a string that is not a JSON array', () => {
    expect(parseCoreContributorPayouts('not-json')).toBeUndefined();
    expect(parseCoreContributorPayouts('{"amount":"1"}')).toBeUndefined();
  });
});

describe('normalizeCoreContributorResponsibilities', () => {
  it('maps a list of strings into text rows', () => {
    expect(
      normalizeCoreContributorResponsibilities(['Host calls', 'Onboard']),
    ).toEqual([{ text: 'Host calls' }, { text: 'Onboard' }]);
  });
});

describe('coreContributorFormFromRecord', () => {
  it('restores the create-form fields from a saved role', () => {
    const role = {
      roleTitle: 'Community steward',
      durationValue: 6,
      durationUnit: 'months',
      frequency: 'monthly',
      compensationPeriod: 'month',
      payouts: [
        {
          amount: '500',
          token: '0x2222222222222222222222222222222222222222',
        },
      ],
      responsibilities: ['Host weekly calls'],
      person: { address: '0x1111111111111111111111111111111111111111' },
    } as CoreContributorRecord;

    expect(coreContributorFormFromRecord(role)).toEqual({
      recipient: '0x1111111111111111111111111111111111111111',
      roleTitle: 'Community steward',
      durationValue: 6,
      durationUnit: 'months',
      compensationPeriod: 'month',
      payouts: [
        {
          amount: '500',
          token: '0x2222222222222222222222222222222222222222',
        },
      ],
      responsibilities: [{ text: 'Host weekly calls' }],
    });
  });

  const saved = {
    roleTitle: 'Community steward',
    durationValue: 6,
    durationUnit: 'months',
    frequency: 'monthly',
    compensationPeriod: 'month',
    payouts: [],
    responsibilities: [],
    person: { address: '0x1111111111111111111111111111111111111111' },
  };

  it('leaves out the compensation period and expected compensation a role does not state', () => {
    const form = coreContributorFormFromRecord({
      ...saved,
      compensationPeriod: null,
    } as unknown as CoreContributorRecord);
    expect(Object.keys(form)).not.toContain('compensationPeriod');
    expect(Object.keys(form)).not.toContain('payouts');
    expect(form.roleTitle).toBe('Community steward');
  });

  it.each([1, 40, 100])(
    'restores the saved time commitment of %s%%',
    (timeCommitmentPercent) => {
      const form = coreContributorFormFromRecord({
        ...saved,
        timeCommitmentPercent,
      } as unknown as CoreContributorRecord);
      expect(form.timeCommitmentPercent).toBe(timeCommitmentPercent);
    },
  );

  it.each([[undefined], [null], [0], [101], [50.5]])(
    'leaves the time commitment out for a role that holds %j',
    (timeCommitmentPercent) => {
      const form = coreContributorFormFromRecord({
        ...saved,
        timeCommitmentPercent,
      } as unknown as CoreContributorRecord);
      // Left out, not null or 0: a resubmit keeps that form field empty.
      expect(Object.keys(form)).not.toContain('timeCommitmentPercent');
    },
  );
});

describe('parseCoreContributorTimeCommitmentPercent', () => {
  it.each([
    [1, 1],
    [100, 100],
    ['1', 1],
    ['100', 100],
    [' 60 ', 60],
  ])('reads %j as %s', (value, expected) => {
    expect(parseCoreContributorTimeCommitmentPercent(value)).toBe(expected);
  });

  it.each([
    0,
    101,
    -1,
    50.5,
    '0',
    '101',
    '50.5',
    '50%',
    'abc',
    '',
    null,
    undefined,
    Number.NaN,
    true,
  ])('drops %j', (value) => {
    expect(parseCoreContributorTimeCommitmentPercent(value)).toBeUndefined();
  });
});

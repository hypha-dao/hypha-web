import { describe, expect, it } from 'vitest';
import {
  coreContributorFormFromRecord,
  parseCoreContributorPayouts,
  normalizeCoreContributorResponsibilities,
} from '../form';
import type { CoreContributorRecord } from '../types';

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
      frequency: 'monthly',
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
});

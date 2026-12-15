import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { buildCustomerValidations } from '../providers/bridge/banking-provider-state';

describe('buildCustomerValidations — customer fields, not the old kyc_link record', () => {
  it('treats status `active` (not `approved`) as KYC complete, shown as approved', () => {
    const { kyc } = buildCustomerValidations({
      status: 'active',
      has_accepted_terms_of_service: true,
    });
    expect(kyc.isComplete).toBe(true);
    expect(kyc.status).toBe('approved');
    expect(kyc.action).toBeUndefined();
    expect(kyc.linkDisabled).toBe(true);
  });

  it('does not treat a literal `approved` customer status as complete', () => {
    const { kyc } = buildCustomerValidations({
      status: 'approved',
      has_accepted_terms_of_service: true,
    });
    expect(kyc.isComplete).toBe(false);
  });

  it('takes the terms from has_accepted_terms_of_service', () => {
    expect(
      buildCustomerValidations({ status: 'not_started' }).tos,
    ).toMatchObject({
      isComplete: false,
      status: 'pending',
      action: { type: 'request', kind: 'tos' },
    });
    expect(
      buildCustomerValidations({
        status: 'not_started',
        has_accepted_terms_of_service: true,
      }).tos,
    ).toMatchObject({ isComplete: true, status: 'approved' });
  });

  it('asks for a kyc link on click once the terms are accepted', () => {
    const { kyc } = buildCustomerValidations({
      status: 'not_started',
      has_accepted_terms_of_service: true,
    });
    expect(kyc.action).toEqual({ type: 'request', kind: 'kyc' });
    expect(kyc.linkDisabled).toBe(false);
  });

  it('offers no kyc form before the terms are accepted', () => {
    const { kyc } = buildCustomerValidations({ status: 'not_started' });
    expect(kyc.action).toBeUndefined();
    expect(kyc.linkDisabled).toBe(true);
  });

  it.each(['under_review', 'awaiting_ubo', 'awaiting_questionnaire', 'paused'])(
    'does not reopen the form while Bridge works on it (%s)',
    (status) => {
      const { kyc } = buildCustomerValidations({
        status,
        has_accepted_terms_of_service: true,
      });
      expect(kyc.linkDisabled).toBe(true);
      expect(kyc.action).toBeUndefined();
      expect(kyc.isComplete).toBe(false);
    },
  );

  it.each(['rejected', 'offboarded', 'deposits_restricted', 'something_new'])(
    'treats %s as not complete and offers no form it cannot use',
    (status) => {
      const { kyc } = buildCustomerValidations({
        status,
        has_accepted_terms_of_service: true,
      });
      expect(kyc.isComplete).toBe(false);
      if (status !== 'something_new') {
        expect(kyc.action).toBeUndefined();
      }
    },
  );
});

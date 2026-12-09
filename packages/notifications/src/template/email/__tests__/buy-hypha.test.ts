import { describe, expect, it } from 'vitest';
import {
  emailInvestorTransferReceived,
  emailInvestorTransferSubmitted,
  emailMembersInvestmentReceived,
} from '../buy-hypha';

describe('buy HYPHA emails', () => {
  it('records the investor submit with the transfer reference', () => {
    const email = emailInvestorTransferSubmitted({
      transferReference: 'HYPHA-K7M2Q9NX',
    });
    expect(email.subject).toBe('We recorded your HYPHA transfer');
    expect(email.body).toContain('HYPHA-K7M2Q9NX');
    expect(email.body).not.toContain('[unsubscribe_url]');
  });

  it('thanks the investor when the transfer is received', () => {
    const email = emailInvestorTransferReceived({
      amountLabel: '€15,000.00',
    });
    expect(email.subject).toBe('Your HYPHA transfer was received');
    expect(email.body).toContain('Thank you');
    expect(email.body).toContain('€15,000.00');
  });

  it('tells members a new investment arrived, without extra PII', () => {
    const email = emailMembersInvestmentReceived({
      amountLabel: '€15,000.00',
      intendedLabel: '€15,000.00',
      hyphaLabel: '40000.00 HYPHA',
      walletLabel: '0xA11C…0B0B',
      needsManualMatch: false,
    });
    expect(email.subject).toBe('New investment received');
    expect(email.body).toContain('€15,000.00');
    expect(email.body).toContain('40000.00 HYPHA');
    expect(email.body).toContain('0xA11C…0B0B');
    expect(email.body).not.toContain('invoice-sentinel-absent');
  });

  it('marks unmatched deposits for a manual match', () => {
    const email = emailMembersInvestmentReceived({
      amountLabel: '$1,000.00',
      needsManualMatch: true,
    });
    expect(email.preheader).toContain('manual match');
    expect(email.body).toContain('needs a manual match');
  });
});

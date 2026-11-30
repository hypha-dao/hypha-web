import { describe, expect, it } from 'vitest';

import { bindSignupWallet } from '../signup-wallet';

const LINKED = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01' as const;
const OTHER = '0x1111111111111111111111111111111111111111';

describe('bindSignupWallet', () => {
  it('stores the linked wallet when the browser sends nothing', () => {
    expect(bindSignupWallet({ submitted: undefined, linked: LINKED })).toEqual({
      ok: true,
      address: LINKED,
    });
  });

  it('accepts the linked wallet in any letter case, storing the linked form', () => {
    expect(
      bindSignupWallet({
        submitted: ` ${LINKED.toLowerCase()} `,
        linked: LINKED,
      }),
    ).toEqual({ ok: true, address: LINKED });
  });

  it('accepts the linked wallet without its 0x prefix, storing the linked form', () => {
    expect(
      bindSignupWallet({ submitted: LINKED.slice(2), linked: LINKED }),
    ).toEqual({ ok: true, address: LINKED });
  });

  it('refuses an address that is not the linked wallet', () => {
    expect(bindSignupWallet({ submitted: OTHER, linked: LINKED })).toEqual({
      ok: false,
      error: 'wallet_mismatch',
    });
  });

  it('refuses when the account has no linked wallet yet', () => {
    expect(bindSignupWallet({ submitted: OTHER, linked: null })).toEqual({
      ok: false,
      error: 'wallet_not_ready',
    });
    expect(bindSignupWallet({ submitted: '', linked: null })).toEqual({
      ok: false,
      error: 'wallet_not_ready',
    });
  });
});

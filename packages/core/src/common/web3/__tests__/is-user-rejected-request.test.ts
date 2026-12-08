import { describe, expect, it } from 'vitest';

import { isUserRejectedRequest } from '../is-user-rejected-request';

describe('isUserRejectedRequest', () => {
  it('detects EIP-1193 and wagmi rejection codes', () => {
    expect(isUserRejectedRequest({ code: 4001 })).toBe(true);
    expect(isUserRejectedRequest({ code: 'ACTION_REJECTED' })).toBe(true);
    expect(isUserRejectedRequest({ name: 'UserRejectedRequestError' })).toBe(
      true,
    );
  });

  it('detects common wallet cancellation messages', () => {
    expect(isUserRejectedRequest(new Error('User rejected the request.'))).toBe(
      true,
    );
    expect(
      isUserRejectedRequest({
        shortMessage: 'User denied transaction signature',
      }),
    ).toBe(true);
  });

  it('walks nested causes from Privy / viem wrappers', () => {
    expect(
      isUserRejectedRequest({
        message: 'Failed to send transaction',
        cause: { code: 4001, message: 'User rejected the request.' },
      }),
    ).toBe(true);
  });

  it('does not treat chain reverts as cancellations', () => {
    expect(
      isUserRejectedRequest(
        new Error('Execution reverted with reason: NotMember()'),
      ),
    ).toBe(false);
    expect(isUserRejectedRequest(null)).toBe(false);
    expect(isUserRejectedRequest({ code: -32000 })).toBe(false);
  });
});

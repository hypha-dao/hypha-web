import { beforeEach, describe, expect, it, type Mock } from 'vitest';

import { SignedInPersonRequiredError } from '../require-signed-in-person';

export type SessionGuardCase = {
  /** The action under test, as it appears in the report. */
  name: string;
  /** Calls the action with the given token and a valid payload. */
  call: (authToken: string | undefined) => Promise<unknown>;
  /** The mutation the action performs for a signed-in person. */
  write: Mock;
  /** Optional check of the arguments the mutation received. */
  expectWrite?: (write: Mock) => void;
};

export type SessionGuardDeps = {
  verifyPrivyAuthToken: Mock;
  findPersonBySub: Mock;
  /** Every mutation and query mock of the module: none may run on a rejection. */
  dataAccess: Mock[];
  reset: () => void;
};

export const SIGNED_IN_PERSON = { id: 7, slug: 'ada', sub: 'did:privy:ada' };

/**
 * The same four cases for every write action: no token, a token that fails verification and
 * a verified session without a profile are all rejected before any read or write; a
 * signed-in person reaches the mutation.
 */
export function describeSessionGuard(
  deps: SessionGuardDeps,
  cases: SessionGuardCase[],
) {
  const expectNothingRan = () => {
    for (const mock of deps.dataAccess) {
      expect(mock).not.toHaveBeenCalled();
    }
  };

  describe.each(cases)('$name', ({ call, write, expectWrite }) => {
    beforeEach(() => {
      deps.reset();
    });

    it('rejects a caller without a session token and writes nothing', async () => {
      await expect(call(undefined)).rejects.toBeInstanceOf(
        SignedInPersonRequiredError,
      );
      expect(deps.verifyPrivyAuthToken).not.toHaveBeenCalled();
      expectNothingRan();
    });

    it('rejects a token that fails verification and writes nothing', async () => {
      deps.verifyPrivyAuthToken.mockResolvedValue({
        ok: false,
        reason: 'invalid',
      });
      await expect(call('token')).rejects.toBeInstanceOf(
        SignedInPersonRequiredError,
      );
      expect(deps.findPersonBySub).not.toHaveBeenCalled();
      expectNothingRan();
    });

    it('rejects a verified session without a profile and writes nothing', async () => {
      deps.verifyPrivyAuthToken.mockResolvedValue({
        ok: true,
        userId: SIGNED_IN_PERSON.sub,
      });
      deps.findPersonBySub.mockResolvedValue(null);
      await expect(call('token')).rejects.toBeInstanceOf(
        SignedInPersonRequiredError,
      );
      expectNothingRan();
    });

    it('writes for a signed-in person', async () => {
      deps.verifyPrivyAuthToken.mockResolvedValue({
        ok: true,
        userId: SIGNED_IN_PERSON.sub,
      });
      deps.findPersonBySub.mockResolvedValue(SIGNED_IN_PERSON);
      await call('token');
      expect(deps.verifyPrivyAuthToken).toHaveBeenCalledWith('token');
      expect(write).toHaveBeenCalledTimes(1);
      expectWrite?.(write);
    });
  });
}

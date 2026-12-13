import 'server-only';

import type { BankCustomer } from '@hypha-platform/storage-postgres';

import { bridgeGetCustomerKycLink } from '../../common/server/bridge-client';
import type { BankKycLinkPurpose } from '../types';
import { mergeRequestedRails } from '../constants';
import type { DatabaseInstance } from '../../common/server/types';
import { BankOnboardingError } from './errors';
import { mapBridgeApiError } from './map-bridge-api-error';
import { parseBridgeEndorsements } from './providers/bridge/endorsements';
import { updateBankCustomer } from './mutations';

export type RequestBridgeEndorsementKycLinkResult = {
  customer: BankCustomer;
  /** Used exactly as returned by Bridge. Empty string: nothing outstanding (dedicated links). */
  kycLinkUrl: string;
};

export async function requestBridgeEndorsementKycLink(
  customer: BankCustomer,
  endorsement: string,
  {
    db,
    redirectUri,
    purpose = 'endorsement',
  }: {
    db: DatabaseInstance;
    /** Banking return URL. Bridge keeps the first one per customer, so always send it. */
    redirectUri: string;
    purpose?: BankKycLinkPurpose;
  },
): Promise<RequestBridgeEndorsementKycLinkResult> {
  // Throws BankOnboardingError(400) for an endorsement Bridge does not support.
  const [parsedEndorsement] = parseBridgeEndorsements([endorsement]);
  if (!parsedEndorsement) {
    throw new BankOnboardingError('Unsupported endorsement', 400);
  }

  const providerCustomerId = customer.providerCustomerId;

  if (!providerCustomerId) {
    throw new BankOnboardingError(
      'Bridge customer is not ready yet. Complete base verification first.',
      422,
    );
  }

  const requestedRails = mergeRequestedRails(
    customer.requestedRails ?? [],
    parsedEndorsement,
  );

  try {
    const kycLink = await bridgeGetCustomerKycLink(providerCustomerId, {
      endorsement: parsedEndorsement,
      dedicated: purpose === 'source_of_funds',
      redirectUri,
    });

    // Source of funds is not a new rail and the link is never stored: leave the row untouched.
    if (purpose === 'source_of_funds') {
      return { customer, kycLinkUrl: kycLink.url };
    }

    const updated = await updateBankCustomer(
      { id: customer.id, requestedRails },
      { db },
    );

    return { customer: updated, kycLinkUrl: kycLink.url };
  } catch (error) {
    const mapped = mapBridgeApiError(error, 'GET /customers/{id}/kyc_link');
    if (mapped) {
      throw mapped;
    }
    throw error;
  }
}

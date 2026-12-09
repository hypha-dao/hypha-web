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
import { resolveBridgeCustomerEmail } from './resolve-bridge-customer-email';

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
    purpose = 'endorsement',
  }: { db: DatabaseInstance; purpose?: BankKycLinkPurpose },
): Promise<RequestBridgeEndorsementKycLinkResult> {
  const parsedEndorsement = parseBridgeEndorsements([endorsement])[0];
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

  const bridgeEmail = await resolveBridgeCustomerEmail(customer);

  const requestedRails = mergeRequestedRails(
    customer.requestedRails ?? [],
    parsedEndorsement,
  );

  try {
    const kycLink = await bridgeGetCustomerKycLink(
      providerCustomerId,
      {
        endorsement: parsedEndorsement,
        email: bridgeEmail,
        dedicated: purpose === 'source_of_funds',
      },
      { existingKycLinkId: customer.providerKycLinkId ?? providerCustomerId },
    );

    // Source of funds is not a new rail and the link is never stored: leave the row untouched.
    if (purpose === 'source_of_funds') {
      return { customer, kycLinkUrl: kycLink.kyc_link };
    }

    const shouldUpdateKycLinkId =
      kycLink.id !== customer.providerKycLinkId &&
      kycLink.id !== providerCustomerId;

    const updated = await updateBankCustomer(
      {
        id: customer.id,
        providerCustomerId: kycLink.customer_id ?? providerCustomerId,
        requestedRails,
        ...(shouldUpdateKycLinkId ? { providerKycLinkId: kycLink.id } : {}),
      },
      { db },
    );

    return {
      customer: updated,
      kycLinkUrl: kycLink.kyc_link,
    };
  } catch (error) {
    const mapped = mapBridgeApiError(error, 'GET /customers/{id}/kyc_link');
    if (mapped) {
      throw mapped;
    }
    throw error;
  }
}

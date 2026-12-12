import 'server-only';

import type { BankCustomer } from '@hypha-platform/storage-postgres';

import {
  bridgeGetCustomerKycLink,
  bridgeGetCustomerTosAcceptanceLink,
} from '../../common/server/bridge-client';
import type { BankVerificationLinkKind } from '../types';
import { BankOnboardingError } from './errors';
import { mapBridgeApiError } from './map-bridge-api-error';

/**
 * Requests a fresh Bridge hosted link for an existing customer, on click. The URL is used exactly as
 * Bridge returned it and is never stored: links can be single use.
 *
 * - `tos`: `GET /customers/{id}/tos_acceptance_link` (a customer that has not accepted the terms).
 * - `kyc`: `GET /customers/{id}/kyc_link` with the banking return URL. Bridge keeps the first
 *   `redirect_uri` it sees for a customer, so it is sent on every request.
 */
export async function requestBridgeVerificationLink(
  customer: Pick<BankCustomer, 'providerCustomerId'>,
  kind: BankVerificationLinkKind,
  { redirectUri }: { redirectUri: string },
): Promise<{ url: string }> {
  const customerId = customer.providerCustomerId;
  if (!customerId) {
    throw new BankOnboardingError(
      'Bridge customer is not ready yet. Confirm the email and accept the terms first.',
      422,
    );
  }

  try {
    return kind === 'tos'
      ? await bridgeGetCustomerTosAcceptanceLink(customerId, { redirectUri })
      : await bridgeGetCustomerKycLink(customerId, { redirectUri });
  } catch (error) {
    const mapped = mapBridgeApiError(
      error,
      kind === 'tos'
        ? 'GET /customers/{id}/tos_acceptance_link'
        : 'GET /customers/{id}/kyc_link',
    );
    if (mapped) {
      throw mapped;
    }
    throw error;
  }
}

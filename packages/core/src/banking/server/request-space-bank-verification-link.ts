import type { DatabaseInstance } from '../../common/server/types';
import { DEFAULT_BANK_PROVIDER } from '../constants';
import type { RequestVerificationLinkInput } from '../types';
import { findSpaceShellBySlug } from '../../space/server/queries';
import { BankOnboardingError } from './errors';
import { authorizeSpaceBankOnboarding } from './authorize-space-bank-onboarding';
import { findBankCustomerBySpaceAndProvider } from './queries';
import {
  buildBankingKycRedirectUri,
  sanitizeBankingLang,
} from './build-banking-redirect-uri';
import { requestBridgeVerificationLink } from './request-bridge-verification-link';

export async function requestSpaceBankVerificationLink(
  input: RequestVerificationLinkInput & { spaceSlug: string },
  { db }: { db: DatabaseInstance },
): Promise<{ url: string }> {
  const space = await findSpaceShellBySlug({ slug: input.spaceSlug }, { db });
  if (!space) {
    throw new BankOnboardingError('Space not found', 404);
  }

  const auth = await authorizeSpaceBankOnboarding({
    space,
    authToken: input.authToken,
  });
  if (!auth.authorized) {
    throw new BankOnboardingError(auth.message, auth.httpStatus);
  }

  const customer = await findBankCustomerBySpaceAndProvider(
    { spaceId: space.id, provider: DEFAULT_BANK_PROVIDER },
    { db },
  );
  if (!customer) {
    throw new BankOnboardingError('Bank customer not found', 404);
  }

  return requestBridgeVerificationLink(customer, input.kind, {
    redirectUri: buildBankingKycRedirectUri(
      sanitizeBankingLang(input.lang),
      space.slug,
    ),
  });
}

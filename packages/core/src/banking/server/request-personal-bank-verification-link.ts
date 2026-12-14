import type { DatabaseInstance } from '../../common/server/types';
import { DEFAULT_BANK_PROVIDER } from '../constants';
import type { RequestVerificationLinkInput } from '../types';
import { findPersonBySlug } from '../../people/server/queries';
import { BankOnboardingError } from './errors';
import { authorizePersonalBankOnboarding } from './authorize-personal-bank-onboarding';
import { findBankCustomerByPersonAndProvider } from './queries';
import {
  buildPersonalBankingKycRedirectUri,
  sanitizeBankingLang,
} from './build-banking-redirect-uri';
import { requestBridgeVerificationLink } from './request-bridge-verification-link';

export async function requestPersonalBankVerificationLink(
  input: RequestVerificationLinkInput & { personSlug: string },
  { db }: { db: DatabaseInstance },
): Promise<{ url: string }> {
  const person = await findPersonBySlug({ slug: input.personSlug }, { db });
  if (!person) {
    throw new BankOnboardingError('Person not found', 404);
  }

  const auth = await authorizePersonalBankOnboarding({
    person: { id: person.id },
    authToken: input.authToken,
  });
  if (!auth.authorized) {
    throw new BankOnboardingError(auth.message, auth.httpStatus);
  }

  const customer = await findBankCustomerByPersonAndProvider(
    { personId: person.id, provider: DEFAULT_BANK_PROVIDER },
    { db },
  );
  if (!customer) {
    throw new BankOnboardingError('Bank customer not found', 404);
  }

  return requestBridgeVerificationLink(customer, input.kind, {
    redirectUri: buildPersonalBankingKycRedirectUri(
      sanitizeBankingLang(input.lang),
    ),
  });
}

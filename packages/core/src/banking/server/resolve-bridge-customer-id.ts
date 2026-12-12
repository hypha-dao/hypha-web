import type { BankCustomer } from '@hypha-platform/storage-postgres';
import { BankOnboardingError } from './errors';

/** The Bridge customer id of a row. A row without one has not finished onboarding (email and terms). */
export async function resolveBridgeCustomerId(
  customer: BankCustomer,
): Promise<{ customerId: string; customer: BankCustomer }> {
  if (!customer.providerCustomerId) {
    throw new BankOnboardingError(
      'Bridge customer is not available yet. Confirm the email and accept the terms first.',
      422,
    );
  }

  return { customerId: customer.providerCustomerId, customer };
}

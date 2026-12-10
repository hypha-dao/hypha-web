import { checkSpaceSlugExists } from '../../space/server/queries';
import { findBankCustomerBySpaceAndProvider } from '../../banking/server/queries';
import { DEFAULT_BANK_PROVIDER } from '../../banking/constants';
import type { DatabaseInstance } from '../../common/server/types';
import { HYPHA_PLATFORM_SLUGS } from '../platform';

export type PlatformBankCustomer = {
  spaceSlug: string;
  spaceId: number;
  providerCustomerId: string;
};

export async function resolveHyphaPlatformBankCustomer({
  db,
}: {
  db: DatabaseInstance;
}): Promise<PlatformBankCustomer | null> {
  for (const slug of HYPHA_PLATFORM_SLUGS) {
    const found = await checkSpaceSlugExists({ slug }, { db });
    if (!found.exists || found.spaceId == null) continue;
    const customer = await findBankCustomerBySpaceAndProvider(
      { spaceId: found.spaceId, provider: DEFAULT_BANK_PROVIDER },
      { db },
    );
    if (!customer?.providerCustomerId) continue;
    return {
      spaceSlug: slug,
      spaceId: found.spaceId,
      providerCustomerId: customer.providerCustomerId,
    };
  }
  return null;
}

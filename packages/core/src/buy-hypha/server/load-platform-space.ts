import type { DatabaseInstance } from '../../common/server/types';
import { DEFAULT_BANK_PROVIDER } from '../../banking/constants';
import { findBankCustomerBySpaceAndProvider } from '../../banking/server/queries';
import {
  checkSpaceSlugExists,
  findSpaceShellBySlug,
} from '../../space/server/queries';
import { HYPHA_PLATFORM_SLUGS } from '../platform';

export type InvestorPortalSpaceSnapshot = {
  title: string;
  description: string | null;
  leadImage: string | null;
  logoUrl: string | null;
};

export type InvestorPortalContext = {
  spaceSlug: string | null;
  space: InvestorPortalSpaceSnapshot | null;
};

export async function loadInvestorPortalContext({
  db,
}: {
  db: DatabaseInstance;
}): Promise<InvestorPortalContext> {
  let spaceSlug: string | null = null;
  let space: InvestorPortalSpaceSnapshot | null = null;

  for (const slug of HYPHA_PLATFORM_SLUGS) {
    const found = await checkSpaceSlugExists({ slug }, { db });
    if (!found.exists || found.spaceId == null) continue;

    if (!space) {
      const record = await findSpaceShellBySlug({ slug }, { db });
      if (record) {
        space = {
          title: record.title,
          description: record.description,
          leadImage: record.leadImage ?? null,
          logoUrl: record.logoUrl ?? null,
        };
      }
    }

    const customer = await findBankCustomerBySpaceAndProvider(
      { spaceId: found.spaceId, provider: DEFAULT_BANK_PROVIDER },
      { db },
    );
    if (!customer?.providerCustomerId) continue;
    spaceSlug = slug;
    break;
  }

  return { spaceSlug, space };
}

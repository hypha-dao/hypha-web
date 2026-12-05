import {
  checkSpaceSlugExists,
  connectionFor,
  DEFAULT_BANK_PROVIDER,
  findBankCustomerBySpaceAndProvider,
} from '@hypha-platform/core/server';
import { BuyHyphaToken } from '@hypha-platform/epics';
import { getTranslations } from 'next-intl/server';

/**
 * The Hypha platform org already has the Bridge customer Fund a Space uses.
 * Platform first, then the Hypha space. No new customer is created.
 */
const HYPHA_PLATFORM_SLUGS = ['hypha-platform', 'hypha'] as const;

export async function generateMetadata() {
  const t = await getTranslations('BuyHypha');
  return {
    title: t('title'),
    description: t('description'),
  };
}

export default async function BuyHyphaPage() {
  let spaceSlug: string | null = null;

  try {
    const db = connectionFor({ actor: { kind: 'service', name: 'buy-hypha' } });
    for (const slug of HYPHA_PLATFORM_SLUGS) {
      const found = await checkSpaceSlugExists({ slug }, { db });
      if (!found.exists || found.spaceId == null) continue;
      const customer = await findBankCustomerBySpaceAndProvider(
        { spaceId: found.spaceId, provider: DEFAULT_BANK_PROVIDER },
        { db },
      );
      if (!customer?.providerCustomerId) continue;
      spaceSlug = slug;
      break;
    }
  } catch (error) {
    console.error(
      'Buy Hypha: could not load the Hypha account',
      error instanceof Error ? error.message : error,
    );
  }

  return <BuyHyphaToken spaceSlug={spaceSlug} />;
}

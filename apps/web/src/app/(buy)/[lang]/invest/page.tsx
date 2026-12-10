import {
  connectionFor,
  loadInvestorPortalContext,
} from '@hypha-platform/core/server';
import { BuyHyphaToken } from '@hypha-platform/epics';
import { getTranslations } from 'next-intl/server';

export async function generateMetadata() {
  const t = await getTranslations('BuyHypha');
  return {
    title: t('title'),
    description: t('description'),
  };
}

export default async function InvestorPortalPage() {
  let spaceSlug: string | null = null;
  let space: {
    title: string;
    description: string | null;
    leadImage: string | null;
    logoUrl: string | null;
  } | null = null;

  try {
    const db = connectionFor({ actor: { kind: 'service', name: 'buy-hypha' } });
    const loaded = await loadInvestorPortalContext({ db });
    spaceSlug = loaded.spaceSlug;
    space = loaded.space;
  } catch (error) {
    console.error(
      'Investor Portal: could not load the Hypha account',
      error instanceof Error ? error.message : error,
    );
  }

  return <BuyHyphaToken spaceSlug={spaceSlug} space={space} />;
}

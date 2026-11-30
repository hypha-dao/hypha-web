import { connectionFor, findSpaceBySlug } from '@hypha-platform/core/server';
import { BuyHyphaToken } from '@hypha-platform/epics';
import { getTranslations } from 'next-intl/server';

/** Same slugs Fund a Space uses for the Hypha platform org. */
const HYPHA_PLATFORM_SLUGS = ['hypha', 'hypha-platform'] as const;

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
      const space = await findSpaceBySlug({ slug }, { db });
      const resolved = space?.slug?.trim();
      if (resolved) {
        spaceSlug = resolved;
        break;
      }
    }
  } catch (error) {
    console.error(
      'Buy Hypha: could not load the Hypha account',
      error instanceof Error ? error.message : error,
    );
  }

  return <BuyHyphaToken spaceSlug={spaceSlug} />;
}

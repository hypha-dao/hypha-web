import {
  findSpaceByAddress,
  mapDbSpaceToSpace,
} from '@hypha-platform/core/server';
import { BuyHyphaToken } from '@hypha-platform/epics';
import { db } from '@hypha-platform/storage-postgres';
import { getTranslations } from 'next-intl/server';

/** Same treasury the existing Hypha purchase pays USDC to. */
const HYPHA_USDC_RECIPIENT = '0x3dEf11d005F8C85c93e3374B28fcC69B25a650Af';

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
    const row = await findSpaceByAddress(
      { address: HYPHA_USDC_RECIPIENT },
      { db },
    );
    const slug = row ? mapDbSpaceToSpace(row).slug : null;
    spaceSlug = slug?.trim() || null;
  } catch (error) {
    console.error(
      'Buy Hypha: could not load the Hypha account',
      error instanceof Error ? error.message : error,
    );
  }

  return <BuyHyphaToken spaceSlug={spaceSlug} />;
}

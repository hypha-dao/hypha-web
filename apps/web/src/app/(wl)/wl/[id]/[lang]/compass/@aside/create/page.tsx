import { notFound } from 'next/navigation';

import { getWhiteLabelSpace } from '@web/app/(wl)/_lib/space';
import { requireCreateAction } from '@web/lib/white-label/require-create-action';
import { CreateContextRatifyOverlay } from './create-context-ratify-overlay';

type PageProps = { params: Promise<{ id: string; lang: string }> };

/**
 * Ratify proposal over Compass (the chosen sections as one agreement).
 * Served on a host with login whose client enabled `compass`; otherwise the
 * white-label 404. Membership is checked in the client (on chain, fail
 * closed), by the on-chain proposal, and by `POST context/propose`.
 */
export default async function Page({ params }: PageProps) {
  const { id } = await params;
  await requireCreateAction('compass');
  const space = await getWhiteLabelSpace(id);
  // The proposal is on chain: a Space without an on-chain id cannot take one.
  if (space.web3SpaceId == null) notFound();
  return (
    <CreateContextRatifyOverlay
      spaceSlug={id}
      spaceId={space.id}
      web3SpaceId={space.web3SpaceId}
    />
  );
}

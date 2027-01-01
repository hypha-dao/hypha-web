import { getSpaceShell } from '@web/lib/space-shell';
import { ProposalOverlay } from './proposal-overlay';
import type { ProposalOverlaySpace } from './proposal-overlay-space';

type PageProps = {
  params: Promise<{ id: string }>;
};

/**
 * Server entry for the client overlay. It hands over the space row the layout
 * has already read for this request, so the overlay does not wait for its own
 * space request before it can ask the chain about the space.
 */
export default async function ProposalAsidePage({ params }: PageProps) {
  const { id } = await params;
  return <ProposalOverlay space={await readSpace(id)} />;
}

async function readSpace(slug: string): Promise<ProposalOverlaySpace | null> {
  try {
    const space = await getSpaceShell(slug);
    if (!space) return null;
    return {
      slug: space.slug,
      web3SpaceId: space.web3SpaceId ?? null,
      leadImage: space.leadImage ?? null,
    };
  } catch (error) {
    // The overlay still resolves the space on the client.
    console.error('Failed to read the space for the proposal overlay:', error);
    return null;
  }
}

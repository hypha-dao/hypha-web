'use client';

import { ProposalDetail, ProposalOverlayShell } from '@hypha-platform/epics';
import { useDocumentBySlug } from '@web/hooks/use-document-by-slug';
import { useDocumentSlug } from '@web/hooks/use-document-slug';

export default function Loading() {
  // Ask for the document while the route itself is still on its way, so the
  // overlay that replaces this skeleton finds it in the cache (or in flight).
  useDocumentBySlug(useDocumentSlug());

  return (
    <ProposalOverlayShell>
      <ProposalDetail
        closeUrl={''}
        isCheckingExpiration={false}
        content={''}
        creator={{
          avatar: '',
          name: '',
          surname: '',
        }}
        title={''}
        status={''}
        isLoading={true}
        spaceSlug={''}
        label={''}
        documentSlug={''}
        dbTokens={[]}
      />
    </ProposalOverlayShell>
  );
}

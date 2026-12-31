import { ProposalDraftGate } from '@hypha-platform/epics';

/** Opens a create form on the person's saved draft when the address names one (`?draft=`). */
export default function CreateProposalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <ProposalDraftGate>{children}</ProposalDraftGate>;
}

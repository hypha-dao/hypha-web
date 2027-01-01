/**
 * What the proposal overlay reads from the space row. The server page has it
 * before the first byte; the client's own space request is the fallback.
 */
export type ProposalOverlaySpace = {
  slug: string;
  web3SpaceId?: number | null;
  leadImage?: string | null;
};

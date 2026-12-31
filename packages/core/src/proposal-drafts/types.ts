/**
 * Proposal drafts: an unfinished create-proposal form, saved for the person who started it.
 * This file has no server imports, so the app's forms and the server share it.
 */

/**
 * Every proposal type that has a create form. A key is the form's URL segment after
 * `/agreements/create/`; the collective agreement, whose form is at `/agreements/create`
 * itself, is `collective-agreement`.
 */
export const PROPOSAL_DRAFT_TYPE_KEYS = [
  'collective-agreement',
  'propose-contribution',
  'core-contributor',
  'pay-for-expenses',
  'deploy-funds',
  'accept-investment',
  'exchange-stakes-and-tokens',
  'airdrop',
  'redeem-tokens',
  'ratify-context',
  'change-voting-method',
  'change-entry-method',
  'space-settings-transparency',
  'membership-exit',
  'space-to-space-membership',
  'change-space-delegate',
  'activate-spaces',
  'buy-hypha-tokens',
  'issue-new-token',
  'update-issued-token',
  'mint-tokens-to-space-treasury',
  'token-burning',
  'token-backing-vault',
  'space-token-purchase',
  'enable-energy-community',
  'energy-sharing',
  'register-energy-source',
  'add-energy-member',
  'change-energy-optimization',
  'whitelist-energy-settlement',
] as const;

export type ProposalDraftTypeKey = (typeof PROPOSAL_DRAFT_TYPE_KEYS)[number];

/** Where the app offers the type: the Create proposal menu, Space settings, or Hypha Energy. */
export type ProposalDraftTypeGroup = 'proposal' | 'space-settings' | 'energy';

export type ProposalDraftTypeDefinition = {
  key: ProposalDraftTypeKey;
  /** URL segment after `/agreements/create`; empty for the collective agreement. */
  segment: string;
  /** The label stored on the published document (English, as the forms send it). */
  label: string;
  /** Key under the `AgreementFlow` messages for the localized label. */
  labelKey: string;
  /** One sentence on what the proposal does (the app's own menu copy, English). */
  description: string;
  group: ProposalDraftTypeGroup;
};

/** What a list shows of a draft: never its payload. */
export type ProposalDraftListItem = {
  id: number;
  spaceId: number;
  spaceSlug: string;
  spaceTitle: string;
  proposalType: ProposalDraftTypeKey;
  title: string;
  createdAt: string;
  updatedAt: string;
};

export type ProposalDraftRecord = ProposalDraftListItem & {
  /** The create form's values. */
  payload: Record<string, unknown>;
};

/** One entry of the combined list of a person's drafts (quests and proposals). */
export type MyDraftItem = {
  /** Unique across kinds: `quest:<id>` or `proposal:<id>`. */
  key: string;
  /** The id in the kind's own table. */
  id: number;
  kind: 'quest' | 'proposal';
  title: string;
  /** Set for a proposal draft; null for a quest draft. */
  proposalType: ProposalDraftTypeKey | null;
  /** The proposal type's English label; null for a quest draft. */
  proposalTypeLabel: string | null;
  spaceId: number;
  spaceSlug: string;
  spaceName: string;
  /** Path that opens the create form on this draft, with the locale prefix. */
  resumeUrl: string;
  /** ISO 8601. */
  updatedAt: string;
  /** ISO 8601. */
  createdAt: string;
};

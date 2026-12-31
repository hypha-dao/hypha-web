import {
  PROPOSAL_DRAFT_TYPE_KEYS,
  type ProposalDraftTypeDefinition,
  type ProposalDraftTypeKey,
} from './types';

/**
 * The proposal types a draft can be of: one entry per create form in the app. A new create form
 * needs a key in `PROPOSAL_DRAFT_TYPE_KEYS`, an entry here and its schema in
 * `governance/proposal-form-schemas.ts`; the registry test fails until all three agree.
 */
export const PROPOSAL_DRAFT_TYPES: Readonly<
  Record<ProposalDraftTypeKey, ProposalDraftTypeDefinition>
> = {
  'collective-agreement': {
    key: 'collective-agreement',
    segment: '',
    label: 'Collective Agreement',
    labelKey: 'labels.collectiveAgreement',
    description:
      'Define and formalise a mutual understanding, policy, or decision among members of the space.',
    group: 'proposal',
  },
  'propose-contribution': {
    key: 'propose-contribution',
    segment: 'propose-contribution',
    label: 'Contribution',
    labelKey: 'labels.contribution',
    description:
      'Propose a new contribution, such as work, knowledge, capital, or resources, for the space to consider.',
    group: 'proposal',
  },
  'core-contributor': {
    key: 'core-contributor',
    segment: 'core-contributor',
    label: 'Core Contributor',
    labelKey: 'labels.coreContributor',
    description:
      'Propose a named core contributor role for a space member, including duration, expected compensation, and responsibilities.',
    group: 'proposal',
  },
  'pay-for-expenses': {
    key: 'pay-for-expenses',
    segment: 'pay-for-expenses',
    label: 'Expenses',
    labelKey: 'labels.expenses',
    description:
      'Make payments for products and services by transferring funds from your space treasury to another space, entity, or individual wallet.',
    group: 'proposal',
  },
  'deploy-funds': {
    key: 'deploy-funds',
    segment: 'deploy-funds',
    label: 'Funding',
    labelKey: 'labels.funding',
    description:
      'Allocate treasury funds for investments in other spaces in the network or for distributing resources across spaces within your organisation.',
    group: 'proposal',
  },
  'accept-investment': {
    key: 'accept-investment',
    segment: 'accept-investment',
    label: 'Investment',
    labelKey: 'labels.investment',
    description:
      'Receive capital from investors, members, or aligned spaces in exchange for native space tokens, settled via escrow.',
    group: 'proposal',
  },
  'exchange-stakes-and-tokens': {
    key: 'exchange-stakes-and-tokens',
    segment: 'exchange-stakes-and-tokens',
    label: 'Exchange',
    labelKey: 'labels.exchange',
    description:
      'Swap tokens between members and spaces, settled via escrow when both sides have funded.',
    group: 'proposal',
  },
  airdrop: {
    key: 'airdrop',
    segment: 'airdrop',
    label: 'Airdrop',
    labelKey: 'labels.airdrop',
    description:
      'Distribute tokens to one or more recipients by transferring them from your space treasury or minting tokens created by your space.',
    group: 'proposal',
  },
  'redeem-tokens': {
    key: 'redeem-tokens',
    segment: 'redeem-tokens',
    label: 'Redeem Tokens',
    labelKey: 'documentBadges.redeemTokens',
    description:
      'Convert tokens in the treasury into their equivalent fiat value held in the Space Token Issuer vault.',
    group: 'proposal',
  },
  'ratify-context': {
    key: 'ratify-context',
    segment: 'ratify-context',
    label: 'Space Context',
    labelKey: 'labels.spaceContext',
    description:
      'Ratify drafted Compass sections through the usual Agreements vote.',
    group: 'proposal',
  },
  'change-voting-method': {
    key: 'change-voting-method',
    segment: 'change-voting-method',
    label: 'Voting Method',
    labelKey: 'labels.votingMethod',
    description:
      'Select and configure the voting method for decision-making within your space.',
    group: 'space-settings',
  },
  'change-entry-method': {
    key: 'change-entry-method',
    segment: 'change-entry-method',
    label: 'Entry Method',
    labelKey: 'labels.entryMethod',
    description:
      'Select and configure the process by which new members join your space.',
    group: 'space-settings',
  },
  'space-settings-transparency': {
    key: 'space-settings-transparency',
    segment: 'space-settings-transparency',
    label: 'Space Transparency',
    labelKey: 'labels.spaceTransparency',
    description:
      'Define the level of transparency you collectively want to apply to your space.',
    group: 'space-settings',
  },
  'membership-exit': {
    key: 'membership-exit',
    segment: 'membership-exit',
    label: 'Membership Exit',
    labelKey: 'labels.membershipExit',
    description:
      'Remove a member from your space if they infringe upon agreed rules and policies.',
    group: 'space-settings',
  },
  'space-to-space-membership': {
    key: 'space-to-space-membership',
    segment: 'space-to-space-membership',
    label: 'Space To Space',
    labelKey: 'labels.spaceToSpace',
    description:
      'Allow your space to join another space as a member, gaining the ability to participate in governance and vote on proposals.',
    group: 'space-settings',
  },
  'change-space-delegate': {
    key: 'change-space-delegate',
    segment: 'change-space-delegate',
    label: 'Change Delegate',
    labelKey: 'labels.changeDelegate',
    description:
      'Update the member who votes on behalf of your space in a space you have already joined.',
    group: 'space-settings',
  },
  'activate-spaces': {
    key: 'activate-spaces',
    segment: 'activate-spaces',
    label: 'Activate Spaces',
    labelKey: 'labels.activateSpaces',
    description:
      'Contribute HYPHA or USDC to activate your space(s) and support the Hypha Network.',
    group: 'space-settings',
  },
  'buy-hypha-tokens': {
    key: 'buy-hypha-tokens',
    segment: 'buy-hypha-tokens',
    label: 'Buy Hypha Tokens',
    labelKey: 'documentBadges.buyHyphaTokens',
    description:
      'Purchase Hypha tokens to participate in the network and earn rewards.',
    group: 'space-settings',
  },
  'issue-new-token': {
    key: 'issue-new-token',
    segment: 'issue-new-token',
    label: 'Issue New Token',
    labelKey: 'labels.issueNewToken',
    description:
      'Create a new token for utility, ownership, impact, cash credits, voice, or community currency within your space.',
    group: 'space-settings',
  },
  'update-issued-token': {
    key: 'update-issued-token',
    segment: 'update-issued-token',
    label: 'Update Token',
    labelKey: 'documentBadges.updateToken',
    description:
      'Update advanced token settings, including the token name, symbol and icon, total supply, auto-minting options, transfer controls, voice decay parameters, and the token value displayed in the treasury.',
    group: 'space-settings',
  },
  'mint-tokens-to-space-treasury': {
    key: 'mint-tokens-to-space-treasury',
    segment: 'mint-tokens-to-space-treasury',
    label: 'Treasury Minting',
    labelKey: 'labels.treasuryMinting',
    description:
      'Mint tokens into your space treasury to fund operations, distribute rewards, or provide liquidity.',
    group: 'space-settings',
  },
  'token-burning': {
    key: 'token-burning',
    segment: 'token-burning',
    label: 'Token Burning',
    labelKey: 'labels.tokenBurning',
    description:
      'Remove (burn) tokens from chosen spaces or wallet addresses. This action reduces the total token supply and can be used to manage circulation or correct allocations.',
    group: 'space-settings',
  },
  'token-backing-vault': {
    key: 'token-backing-vault',
    segment: 'token-backing-vault',
    label: 'Backing Vault',
    labelKey: 'labels.backingVault',
    description:
      'Create a token backing vault, define redemption rules and restrictions, set the start date and redemption price, and authorise the addition or withdrawal of collateral to the vault.',
    group: 'space-settings',
  },
  'space-token-purchase': {
    key: 'space-token-purchase',
    segment: 'space-token-purchase',
    label: 'Token Purchase',
    labelKey: 'labels.spaceTokenPurchase',
    description: "Allow your members to purchase your space's native tokens.",
    group: 'space-settings',
  },
  'enable-energy-community': {
    key: 'enable-energy-community',
    segment: 'enable-energy-community',
    label: 'Enable Energy Community',
    labelKey: 'labels.enableEnergyCommunity',
    description:
      'Set up energy sharing for this space so members can produce, consume, and settle energy together.',
    group: 'energy',
  },
  'energy-sharing': {
    key: 'energy-sharing',
    segment: 'energy-sharing',
    label: 'Energy Sharing',
    labelKey: 'labels.energySharing',
    description:
      'Set the payment conditions for settling energy balances in this community.',
    group: 'energy',
  },
  'register-energy-source': {
    key: 'register-energy-source',
    segment: 'register-energy-source',
    label: 'Register Energy Source',
    labelKey: 'labels.registerEnergySource',
    description:
      'Add a new energy source (solar, battery, etc.) to the community.',
    group: 'energy',
  },
  'add-energy-member': {
    key: 'add-energy-member',
    segment: 'add-energy-member',
    label: 'Add Energy Member',
    labelKey: 'labels.addEnergyMember',
    description: 'Add a member and their smart meters for energy accounting.',
    group: 'energy',
  },
  'change-energy-optimization': {
    key: 'change-energy-optimization',
    segment: 'change-energy-optimization',
    label: 'Change Energy Optimization',
    labelKey: 'labels.changeEnergyOptimization',
    description:
      'Update how the community prioritises self-consumption, CO₂, and price, and adjust social donations.',
    group: 'energy',
  },
  'whitelist-energy-settlement': {
    key: 'whitelist-energy-settlement',
    segment: 'whitelist-energy-settlement',
    label: 'Whitelist Energy Settlement',
    labelKey: 'labels.whitelistEnergySettlement',
    description:
      'Allow a wallet to submit energy settlement data for this community.',
    group: 'energy',
  },
};

/** Every type, in the order the app's menus list them. */
export const PROPOSAL_DRAFT_TYPE_LIST: readonly ProposalDraftTypeDefinition[] =
  PROPOSAL_DRAFT_TYPE_KEYS.map((key) => PROPOSAL_DRAFT_TYPES[key]);

export function isProposalDraftTypeKey(
  value: unknown,
): value is ProposalDraftTypeKey {
  return (
    typeof value === 'string' &&
    (PROPOSAL_DRAFT_TYPE_KEYS as readonly string[]).includes(value)
  );
}

export function getProposalDraftType(
  key: ProposalDraftTypeKey,
): ProposalDraftTypeDefinition {
  return PROPOSAL_DRAFT_TYPES[key];
}

/** The type whose create form is at this URL segment (`''` is the collective agreement). */
export function proposalDraftTypeForSegment(
  segment: string,
): ProposalDraftTypeKey | null {
  const found = PROPOSAL_DRAFT_TYPE_LIST.find(
    (type) => type.segment === segment,
  );
  return found ? found.key : null;
}

import type { CatalogDiscoveryField, ProposalCatalogEntry } from './types';

const titleField: CatalogDiscoveryField = {
  key: 'title',
  label: 'Proposal title',
  required: true,
  description: `What short title should appear on this proposal (max 50 characters)? Propose a draft from context that fits; ask the user to confirm or edit.`,
  fieldType: 'string',
  formSection: 'basics',
};

const descriptionField: CatalogDiscoveryField = {
  key: 'description',
  label: 'Proposal description',
  required: true,
  description:
    'Propose a plain-language rationale and key details from space context; ask the user to confirm or edit.',
  fieldType: 'string',
  formSection: 'basics',
};

const governancePluginFields: CatalogDiscoveryField[] = [
  {
    key: 'auto_execution',
    label: 'Auto-execution',
    required: false,
    description: 'Execute automatically when voting ends.',
    fieldType: 'boolean',
    formSection: 'voting',
  },
  {
    key: 'voting_duration_seconds',
    label: 'Voting duration (seconds)',
    required: false,
    description: 'Required when auto_execution is false.',
    fieldType: 'number',
    formSection: 'voting',
  },
];

function entry(
  partial: Omit<
    ProposalCatalogEntry,
    'requiredFields' | 'optionalFields' | 'doNotUse'
  > & {
    requiredFields?: CatalogDiscoveryField[];
    optionalFields?: CatalogDiscoveryField[];
    doNotUse?: string[];
  },
): ProposalCatalogEntry {
  return {
    requiredFields: [titleField, descriptionField],
    optionalFields: [],
    doNotUse: [],
    ...partial,
  };
}

/** All on-chain governance proposals (Create proposal + Space settings). Excludes space configuration. */
export const PROPOSAL_CATALOG: Record<string, ProposalCatalogEntry> = {
  collective_agreement: entry({
    key: 'collective_agreement',
    documentLabel: 'Collective Agreement',
    templateSegment: '',
    createPath: 'agreements/create',
    summary: 'Record a general policy or collective decision.',
    source: 'create_proposal',
    prepareStrategy: 'create_space_setup_proposal',
    onChain: true,
    discoveryIntro:
      'Confirm title and description. No extra typed fields — not for voting/entry/transparency changes.',
    doNotUse: [
      'Using for voting method, entry method, or transparency changes',
    ],
  }),

  space_context: entry({
    key: 'space_context',
    documentLabel: 'Space Context',
    templateSegment: 'ratify-context',
    createPath: 'agreements/create/ratify-context',
    summary:
      'Ratify Space Context section drafts through the usual Agreements vote.',
    source: 'create_proposal',
    prepareStrategy: 'navigation_only',
    onChain: true,
    requiredFields: [],
    optionalFields: [],
    discoveryIntro:
      'Open the Context ratification form. Members pick drafted sections; the proposal body is pre-filled from those Markdown drafts.',
    doNotUse: ['Inventing a separate voting system outside Agreements'],
  }),

  change_voting_method: entry({
    key: 'change_voting_method',
    documentLabel: 'Voting Method',
    templateSegment: 'change-voting-method',
    createPath: 'agreements/create/change-voting-method',
    summary: 'Change how decisions are voted on.',
    source: 'both',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro:
      'List all three voting models, recommend one, open form with chain defaults for quorum/unity/voting period.',
    requiredFields: [
      titleField,
      descriptionField,
      {
        key: 'voting_method',
        label: 'Voting method',
        required: true,
        description:
          'List all three options (one member one vote; one voice token one vote; one token one vote) before recommending. Never say "voting method" or read codes aloud.',
        fieldType: 'enum',
        enumValues: ['1m1v', '1v1v', '1t1v'],
        formSection: 'voting_method',
      },
    ],
    optionalFields: [
      {
        key: 'quorum_percent',
        label: 'Quorum (%)',
        required: false,
        description:
          'Propose minimum participation (e.g. 30%) from space context — ask if that fits. Never say "quorum" aloud in voice.',
        fieldType: 'percent',
        formSection: 'quorum_unity',
      },
      {
        key: 'unity_percent',
        label: 'Unity (%)',
        required: false,
        description:
          'Propose minimum alignment (e.g. 80%) from space context — ask if that fits. Never say "unity" aloud in voice.',
        fieldType: 'percent',
        formSection: 'quorum_unity',
      },
      {
        key: 'auto_execution',
        label: 'Auto-execution',
        required: false,
        description:
          'When quorum is 20%+, propose whether proposals should auto-execute when conditions are met (yes/no). If no, a minimum voting duration is required.',
        fieldType: 'boolean',
        formSection: 'voting',
      },
      {
        key: 'voting_duration_seconds',
        label: 'Minimum voting duration',
        required: false,
        description:
          'When auto_execution is false, propose a duration in plain language (1 day, 3 days, 7 days) — never seconds in chat. Set voting_duration_seconds to a dropdown option when calling prepare.',
        fieldType: 'number',
        formSection: 'voting',
      },
    ],
    doNotUse: ['create_space_setup_proposal with collective_agreement'],
  }),

  change_entry_method: entry({
    key: 'change_entry_method',
    documentLabel: 'Entry Method',
    templateSegment: 'change-entry-method',
    createPath: 'agreements/create/change-entry-method',
    summary: 'Change how people join the space.',
    source: 'both',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro:
      'List all three join options (Open Access, Invite Request, Token Based), recommend one, open form immediately on acceptance.',
    requiredFields: [
      titleField,
      descriptionField,
      {
        key: 'entry_method',
        label: 'Entry method',
        required: true,
        description:
          'List all three options (Open Access, Invite Request, Token Based) before recommending. Never say "entry method".',
        fieldType: 'enum',
        enumValues: ['open_access', 'invite_only', 'token_based'],
        formSection: 'entry_method',
      },
    ],
    optionalFields: [
      {
        key: 'token_address',
        label: 'Membership token address',
        required: false,
        description: 'Required for token_based when a token exists.',
        fieldType: 'address',
        formSection: 'entry_method',
      },
      ...governancePluginFields,
    ],
    doNotUse: ['create_space_setup_proposal with collective_agreement'],
  }),

  space_transparency: entry({
    key: 'space_transparency',
    documentLabel: 'Space Transparency',
    templateSegment: 'space-settings-transparency',
    createPath: 'agreements/create/space-settings-transparency',
    summary: 'Change discoverability and activity access on-chain.',
    source: 'both',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro:
      'Ask discoverability and activity access separately (0 public … 3 space-only).',
    requiredFields: [
      titleField,
      descriptionField,
      {
        key: 'space_discoverability',
        label: 'Discoverability level',
        required: true,
        description: 'Integer 0–3.',
        fieldType: 'number',
        formSection: 'transparency',
      },
      {
        key: 'space_activity_access',
        label: 'Activity access level',
        required: true,
        description: 'Integer 0–3.',
        fieldType: 'number',
        formSection: 'transparency',
      },
    ],
    doNotUse: ['update_space_settings'],
  }),

  contribution: entry({
    key: 'contribution',
    documentLabel: 'Contribution',
    templateSegment: 'propose-contribution',
    createPath: 'agreements/create/propose-contribution',
    summary: 'Pay a member for a contribution.',
    source: 'create_proposal',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro:
      'Collect recipient, token payout(s), and work description before opening the form.',
    optionalFields: [
      {
        key: 'recipient',
        label: 'Recipient address',
        required: false,
        description: 'Member wallet to pay.',
        fieldType: 'address',
        formSection: 'payouts',
      },
      {
        key: 'propose_contribution_form',
        label: 'Payout details',
        required: false,
        description: 'Nested recipient/payouts object for the form.',
        fieldType: 'string',
        formSection: 'payouts',
      },
      ...governancePluginFields,
    ],
  }),

  core_contributor: entry({
    key: 'core_contributor',
    documentLabel: 'Core Contributor',
    templateSegment: 'core-contributor',
    createPath: 'agreements/create/core-contributor',
    summary: 'Propose a named core contributor role for a space member.',
    source: 'create_proposal',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro:
      'Collect the member, role title, duration, time commitment (percent of full time, 1 to 100), and responsibilities. Expected compensation (tokens and period) is optional: either part can be left out.',
    optionalFields: [
      {
        key: 'recipient',
        label: 'Member wallet',
        required: false,
        description: 'Space member who will hold the role.',
        fieldType: 'address',
        formSection: 'payouts',
      },
      {
        key: 'role_title',
        label: 'Role title',
        required: false,
        description: 'Name of the core contributor role.',
        fieldType: 'string',
        formSection: 'basics',
      },
      {
        key: 'duration_value',
        label: 'Duration value',
        required: false,
        description: 'How long the role lasts (whole number).',
        fieldType: 'number',
        formSection: 'basics',
      },
      {
        key: 'duration_unit',
        label: 'Duration unit',
        required: false,
        description: 'days, weeks, months, or years.',
        fieldType: 'string',
        formSection: 'basics',
      },
      {
        key: 'time_commitment_percent',
        label: 'Time commitment',
        required: false,
        description:
          'Share of full time the role takes: a whole number from 1 to 100 (percent). The form requires it before Publish.',
        fieldType: 'percent',
        formSection: 'basics',
      },
      {
        key: 'compensation_period',
        label: 'Compensation period',
        required: false,
        description: 'Optional. week, month, quarter, year, or one_time.',
        fieldType: 'string',
        formSection: 'payouts',
      },
      {
        key: 'payouts',
        label: 'Expected compensation tokens',
        required: false,
        description:
          'Optional. Array of { amount, token } objects (token amounts the member expects). A JSON string of that array is also accepted.',
        fieldType: 'string',
        formSection: 'payouts',
      },
      {
        key: 'responsibilities',
        label: 'Responsibilities',
        required: false,
        description: 'List of responsibilities for the role.',
        fieldType: 'string',
        formSection: 'basics',
      },
      ...governancePluginFields,
    ],
  }),

  pay_expenses: entry({
    key: 'pay_expenses',
    documentLabel: 'Expenses',
    templateSegment: 'pay-for-expenses',
    createPath: 'agreements/create/pay-for-expenses',
    summary: 'Pay an expense from treasury.',
    source: 'create_proposal',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro: 'Collect recipient, amount, token, and expense purpose.',
    optionalFields: [
      {
        key: 'pay_for_expenses_form',
        label: 'Expense payout details',
        required: false,
        description: 'Nested recipient/payouts for the form.',
        fieldType: 'string',
        formSection: 'payouts',
      },
      ...governancePluginFields,
    ],
  }),

  deploy_funds: entry({
    key: 'deploy_funds',
    documentLabel: 'Funding',
    templateSegment: 'deploy-funds',
    createPath: 'agreements/create/deploy-funds',
    summary: 'Deploy or allocate treasury funds.',
    source: 'create_proposal',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro: 'Collect recipient, allocation amounts, and purpose.',
    optionalFields: [
      {
        key: 'deploy_funds_form',
        label: 'Funding allocation details',
        required: false,
        description: 'Nested recipient/payouts for the form.',
        fieldType: 'string',
        formSection: 'payouts',
      },
      ...governancePluginFields,
    ],
  }),

  accept_investment: entry({
    key: 'accept_investment',
    documentLabel: 'Investment',
    templateSegment: 'accept-investment',
    createPath: 'agreements/create/accept-investment',
    summary: 'Accept an investment on defined terms.',
    source: 'create_proposal',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro: 'Collect investor, terms, and payment legs.',
    optionalFields: [
      {
        key: 'recipient',
        label: 'Investor recipient',
        required: false,
        fieldType: 'address',
        formSection: 'investment',
      },
      {
        key: 'investor_send_legs',
        label: 'Investor send legs',
        required: false,
        fieldType: 'string',
        formSection: 'investment',
      },
      {
        key: 'space_receive_legs',
        label: 'Space receive legs',
        required: false,
        fieldType: 'string',
        formSection: 'investment',
      },
      ...governancePluginFields,
    ],
  }),

  exchange: entry({
    key: 'exchange',
    documentLabel: 'Exchange',
    templateSegment: 'exchange-stakes-and-tokens',
    createPath: 'agreements/create/exchange-stakes-and-tokens',
    summary: 'Exchange stakes and tokens between parties.',
    source: 'create_proposal',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro: 'Collect both sides of the exchange.',
    optionalFields: [
      {
        key: 'recipient',
        label: 'Counterparty',
        required: false,
        fieldType: 'address',
        formSection: 'exchange',
      },
      {
        key: 'investor_send_legs',
        label: 'Send legs',
        required: false,
        fieldType: 'string',
        formSection: 'exchange',
      },
      {
        key: 'space_receive_legs',
        label: 'Receive legs',
        required: false,
        fieldType: 'string',
        formSection: 'exchange',
      },
      ...governancePluginFields,
    ],
  }),

  airdrop: entry({
    key: 'airdrop',
    documentLabel: 'Airdrop',
    templateSegment: 'airdrop',
    createPath: 'agreements/create/airdrop',
    summary: 'Distribute tokens to multiple recipients.',
    source: 'create_proposal',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro: 'Collect token, recipients, and amounts.',
    optionalFields: [
      {
        key: 'members',
        label: 'Recipients',
        required: false,
        description: 'Array of { member, number } allocations.',
        fieldType: 'string',
        formSection: 'airdrop',
      },
      ...governancePluginFields,
    ],
  }),

  redeem_tokens: entry({
    key: 'redeem_tokens',
    documentLabel: 'Redeem Tokens',
    templateSegment: 'redeem-tokens',
    createPath: 'agreements/create/redeem-tokens',
    summary: 'Redeem tokens for backing collateral.',
    source: 'space_settings',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro: 'Collect token, amount, and redemption path.',
    optionalFields: [
      {
        key: 'redeem_resubmit',
        label: 'Redemption details',
        required: false,
        fieldType: 'string',
        formSection: 'redeem',
      },
      ...governancePluginFields,
    ],
  }),

  issue_new_token: entry({
    key: 'issue_new_token',
    documentLabel: 'Issue New Token',
    templateSegment: 'issue-new-token',
    createPath: 'agreements/create/issue-new-token',
    summary: 'Issue a new token for the space.',
    source: 'space_settings',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro:
      'Follow the form top-to-bottom: title, description, token type, name, symbol, then icon. Call prepare after each step so fields fill live.',
    requiredFields: [
      titleField,
      descriptionField,
      {
        key: 'token_type',
        label: 'Token type',
        required: true,
        description:
          'List ALL types before recommending: utility; credits; ownership; voice; impact; community currency.',
        fieldType: 'enum',
        enumValues: [
          'utility',
          'credits',
          'ownership',
          'voice',
          'impact',
          'community_currency',
        ],
        formSection: 'general',
      },
      {
        key: 'token_name',
        label: 'Token name',
        required: true,
        description:
          'Propose a short token name from context — ask if it fits.',
        fieldType: 'string',
        formSection: 'general',
      },
      {
        key: 'token_symbol',
        label: 'Token symbol',
        required: true,
        description:
          'Propose an uppercase symbol (2–10 letters) from the name — ask if it fits.',
        fieldType: 'string',
        formSection: 'general',
      },
    ],
    optionalFields: [
      {
        key: 'token_icon_url',
        label: 'Token icon URL',
        required: false,
        description:
          'Optional HTTPS icon URL — if omitted, member uploads on the form.',
        fieldType: 'string',
        formSection: 'general',
      },
      {
        key: 'max_supply',
        label: 'Max supply',
        required: false,
        description:
          'Advanced form only (Limited supply toggle). Never ask in chat — prepare uses 0 (unlimited) unless the member sets it on screen.',
        fieldType: 'number',
        formSection: 'supply',
      },
      ...governancePluginFields,
    ],
  }),

  update_issued_token: entry({
    key: 'update_issued_token',
    documentLabel: 'Update Token',
    templateSegment: 'update-issued-token',
    createPath: 'agreements/create/update-issued-token',
    summary: 'Update an existing issued token.',
    source: 'space_settings',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro: 'Identify token and fields to update.',
    optionalFields: [
      {
        key: 'update_issued_token_resubmit_payload',
        label: 'Token update payload',
        required: false,
        fieldType: 'string',
        formSection: 'token_config',
      },
      ...governancePluginFields,
    ],
  }),

  mint_tokens_to_space_treasury: entry({
    key: 'mint_tokens_to_space_treasury',
    documentLabel: 'Treasury Minting',
    templateSegment: 'mint-tokens-to-space-treasury',
    createPath: 'agreements/create/mint-tokens-to-space-treasury',
    summary: 'Mint tokens to the space treasury.',
    source: 'space_settings',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro: 'Collect token and amount to mint.',
    optionalFields: [
      {
        key: 'mint',
        label: 'Mint details',
        required: false,
        description: '{ amount, token }',
        fieldType: 'string',
        formSection: 'mint',
      },
      ...governancePluginFields,
    ],
  }),

  token_burning: entry({
    key: 'token_burning',
    documentLabel: 'Token Burning',
    templateSegment: 'token-burning',
    createPath: 'agreements/create/token-burning',
    summary: 'Burn space tokens.',
    source: 'space_settings',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro: 'Collect token and burn amounts.',
    optionalFields: [
      {
        key: 'token_burning',
        label: 'Burn details',
        required: false,
        fieldType: 'string',
        formSection: 'burn',
      },
      ...governancePluginFields,
    ],
  }),

  membership_exit: entry({
    key: 'membership_exit',
    documentLabel: 'Membership Exit',
    templateSegment: 'membership-exit',
    createPath: 'agreements/create/membership-exit',
    summary: 'Configure membership exit rules.',
    source: 'space_settings',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro: 'Collect exit method and affected members.',
    optionalFields: [...governancePluginFields],
  }),

  space_to_space_membership: entry({
    key: 'space_to_space_membership',
    documentLabel: 'Space To Space',
    templateSegment: 'space-to-space-membership',
    createPath: 'agreements/create/space-to-space-membership',
    summary: 'Link membership between spaces.',
    source: 'space_settings',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro: 'Collect target space and member addresses.',
    optionalFields: [
      {
        key: 'space_to_space_target_address',
        label: 'Target space address',
        required: false,
        fieldType: 'address',
        formSection: 'space_link',
      },
      {
        key: 'space_to_space_member_address',
        label: 'Member address',
        required: false,
        fieldType: 'address',
        formSection: 'space_link',
      },
      ...governancePluginFields,
    ],
  }),

  change_space_delegate: entry({
    key: 'change_space_delegate',
    documentLabel: 'Change Delegate',
    templateSegment: 'change-space-delegate',
    createPath: 'agreements/create/change-space-delegate',
    summary: 'Change who may delegate for the space.',
    source: 'space_settings',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro: 'Collect delegate target and member.',
    optionalFields: [
      {
        key: 'change_delegate_target_address',
        label: 'Delegate target',
        required: false,
        fieldType: 'address',
        formSection: 'delegate',
      },
      {
        key: 'change_delegate_member_address',
        label: 'Member address',
        required: false,
        fieldType: 'address',
        formSection: 'delegate',
      },
      ...governancePluginFields,
    ],
  }),

  token_backing_vault: entry({
    key: 'token_backing_vault',
    documentLabel: 'Backing Vault',
    templateSegment: 'token-backing-vault',
    createPath: 'agreements/create/token-backing-vault',
    summary: 'Configure token backing vault.',
    source: 'space_settings',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro: 'Collect vault token and backing parameters.',
    optionalFields: [
      {
        key: 'token_backing_vault',
        label: 'Vault configuration',
        required: false,
        fieldType: 'string',
        formSection: 'vault',
      },
      ...governancePluginFields,
    ],
  }),

  space_token_purchase: entry({
    key: 'space_token_purchase',
    documentLabel: 'Token Purchase',
    templateSegment: 'space-token-purchase',
    createPath: 'agreements/create/space-token-purchase',
    summary: 'Enable token purchase for the space.',
    source: 'space_settings',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro: 'Collect token, price, currency, and availability.',
    optionalFields: [
      {
        key: 'space_token_purchase_form',
        label: 'Purchase configuration',
        required: false,
        fieldType: 'string',
        formSection: 'purchase',
      },
      ...governancePluginFields,
    ],
  }),

  buy_hypha_tokens: entry({
    key: 'buy_hypha_tokens',
    documentLabel: 'Buy Hypha Tokens',
    templateSegment: 'buy-hypha-tokens',
    createPath: 'agreements/create/buy-hypha-tokens',
    summary: 'Buy Hypha tokens with treasury funds.',
    source: 'space_settings',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro: 'Collect amount and payment token.',
    optionalFields: [
      {
        key: 'buy_hypha_tokens_form',
        label: 'Purchase details',
        required: false,
        fieldType: 'string',
        formSection: 'purchase',
      },
      ...governancePluginFields,
    ],
  }),

  activate_spaces: entry({
    key: 'activate_spaces',
    documentLabel: 'Activate Spaces',
    templateSegment: 'activate-spaces',
    createPath: 'agreements/create/activate-spaces',
    summary: 'Activate child spaces in the ecosystem.',
    source: 'space_settings',
    prepareStrategy: 'prepare_governance_proposal',
    onChain: true,
    discoveryIntro: 'Collect which spaces to activate.',
    optionalFields: [...governancePluginFields],
  }),
};

export const PROPOSAL_CATALOG_KEYS = Object.keys(
  PROPOSAL_CATALOG,
) as (keyof typeof PROPOSAL_CATALOG)[];

export const PREPARE_GOVERNANCE_PROPOSAL_TYPES = PROPOSAL_CATALOG_KEYS.filter(
  (key) =>
    PROPOSAL_CATALOG[key]!.prepareStrategy === 'prepare_governance_proposal',
);

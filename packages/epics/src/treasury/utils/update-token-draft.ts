/**
 * How a draft of the Update issued token form is kept.
 *
 * That form shows the token as it is now and sends, when published, only the settings the
 * person changed (the ones the form marks as changed). So a draft keeps exactly those: a
 * setting in a draft is a change the person made, whether they made it in the form or an AI
 * app wrote it. When the draft is opened again the token's current state is read as on any
 * open, and the draft's settings are put back over it as the person's changes.
 */

/** The token's settings the form reads from the token and lets the person change. */
export const UPDATE_TOKEN_SETTING_FIELDS: readonly string[] = [
  'name',
  'symbol',
  'iconUrl',
  'capital',
  'enableLimitedSupply',
  'maxSupply',
  'maxSupplyType',
  'transferable',
  'decaySettings',
  'enableProposalAutoMinting',
  'enableTokenPrice',
  'tokenPrice',
  'referenceCurrency',
  'enableAdvancedTransferControls',
  'transferWhitelist',
  'archiveToken',
  'enableMutualCredit',
  'defaultCreditLimit',
  'creditWhitelistedSpaceIds',
];

/**
 * What the form reads from the token each time it opens and the person cannot change here:
 * what kind of token it is, and its state before the proposal, which publishing compares
 * the changes with. Never part of a draft.
 */
export const UPDATE_TOKEN_READ_ONLY_FIELDS: readonly string[] = [
  'type',
  'isVotingToken',
  'initialIconUrl',
  'whitelistBaselineFrom',
  'whitelistBaselineTo',
  'whitelistBaselineFromMembers',
  'whitelistBaselineToMembers',
  'whitelistBaselineFromSpaceIds',
  'whitelistBaselineToSpaceIds',
  'creditBaselineDefaultLimit',
  'creditBaselineWhitelistedSpaceIds',
];

/**
 * The fields of a resumed draft that are not the form's starting values: the read-only ones
 * come from the token, and the settings are put back as changes once the form is open (a
 * starting value is never a change).
 */
export const UPDATE_TOKEN_DRAFT_HELD_BACK: readonly string[] = [
  ...UPDATE_TOKEN_SETTING_FIELDS,
  ...UPDATE_TOKEN_READ_ONLY_FIELDS,
];

/**
 * The form values a draft leaves out, given the settings the person changed: every setting
 * they did not change, and what is read from the token.
 */
export function updateTokenDraftLeftOut(
  changedSettings: readonly string[],
): string[] {
  return [
    ...UPDATE_TOKEN_SETTING_FIELDS.filter(
      (name) => !changedSettings.includes(name),
    ),
    ...UPDATE_TOKEN_READ_ONLY_FIELDS,
  ];
}

/** The settings a draft holds: the changes to put back over the token's current state. */
export function updateTokenDraftChanges(
  payload: Record<string, unknown> | null | undefined,
): Map<string, unknown> {
  const changes = new Map<string, unknown>();
  if (!payload) return changes;
  for (const name of UPDATE_TOKEN_SETTING_FIELDS) {
    const value = payload[name];
    if (value !== undefined && value !== null) changes.set(name, value);
  }
  return changes;
}

/** The settings that sit under Advanced Token Settings. */
const ADVANCED_SETTING_FIELDS: readonly string[] = [
  'enableLimitedSupply',
  'maxSupply',
  'maxSupplyType',
  'transferable',
  'enableProposalAutoMinting',
  'enableTokenPrice',
  'tokenPrice',
  'referenceCurrency',
  'enableAdvancedTransferControls',
  'transferWhitelist',
  'enableMutualCredit',
  'defaultCreditLimit',
  'creditWhitelistedSpaceIds',
];

function hasItems(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0;
}

/**
 * The collapsible sections a resumed draft opens: the ones that hold a change, so every
 * change is seen. `minters` are the minter lists, which a draft keeps as they are.
 */
export function updateTokenDraftOpens(
  changes: ReadonlyMap<string, unknown>,
  minters: { authorizedMinters?: unknown; authorizedMintersToRevoke?: unknown },
): { advanced: boolean; decay: boolean } {
  return {
    advanced:
      ADVANCED_SETTING_FIELDS.some((name) => changes.has(name)) ||
      hasItems(minters.authorizedMinters) ||
      hasItems(minters.authorizedMintersToRevoke),
    decay: changes.has('decaySettings'),
  };
}

/**
 * What a token form's values say about its two collapsible sections, for a form that opens
 * already holding values (a resumed draft): a section whose settings are in use opens with
 * them, so they are seen and not cleared as if the section had been switched off.
 */

type TokenSettingsValues = {
  type?: unknown;
  enableLimitedSupply?: unknown;
  enableProposalAutoMinting?: unknown;
  transferable?: unknown;
  enableAdvancedTransferControls?: unknown;
  enableTokenPrice?: unknown;
  enableMutualCredit?: unknown;
  authorizedMinters?: unknown;
  authorizedMintersToRevoke?: unknown;
  decaySettings?: unknown;
};

const DEFAULT_DECAY_INTERVAL = 2592000;
const DEFAULT_DECAY_PERCENTAGE = 1;

function hasItems(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0;
}

/** Whether these values use anything that sits under Advanced Token Settings. */
export function usesAdvancedTokenSettings(
  values: TokenSettingsValues,
): boolean {
  // A voice token is not transferable unless set so; every other type is.
  const transferableByDefault = values.type !== 'voice';
  return (
    values.enableLimitedSupply === true ||
    values.enableProposalAutoMinting === false ||
    (typeof values.transferable === 'boolean' &&
      values.transferable !== transferableByDefault) ||
    values.enableAdvancedTransferControls === true ||
    values.enableTokenPrice === true ||
    values.enableMutualCredit === true ||
    hasItems(values.authorizedMinters) ||
    hasItems(values.authorizedMintersToRevoke)
  );
}

/** Whether these values are a voice token's with its own decay, not the standard one. */
export function usesCustomVoiceDecay(values: TokenSettingsValues): boolean {
  if (values.type !== 'voice') return false;
  const decay = values.decaySettings;
  if (!decay || typeof decay !== 'object') return false;
  const { decayInterval, decayPercentage } = decay as {
    decayInterval?: unknown;
    decayPercentage?: unknown;
  };
  return (
    (decayInterval !== undefined && decayInterval !== DEFAULT_DECAY_INTERVAL) ||
    (decayPercentage !== undefined &&
      decayPercentage !== DEFAULT_DECAY_PERCENTAGE)
  );
}

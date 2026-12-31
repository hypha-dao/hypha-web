import { describe, expect, it } from 'vitest';
import {
  usesAdvancedTokenSettings,
  usesCustomVoiceDecay,
} from '../token-settings-in-use';

/** A new form's values. */
const DEFAULTS = {
  type: undefined,
  enableLimitedSupply: false,
  enableProposalAutoMinting: true,
  transferable: true,
  enableAdvancedTransferControls: false,
  enableTokenPrice: false,
  enableMutualCredit: false,
  authorizedMinters: [],
  decaySettings: { decayInterval: 2592000, decayPercentage: 1 },
};

describe('usesAdvancedTokenSettings', () => {
  it('is false for a new form, of any token type', () => {
    expect(usesAdvancedTokenSettings(DEFAULTS)).toBe(false);
    expect(usesAdvancedTokenSettings({ ...DEFAULTS, type: 'utility' })).toBe(
      false,
    );
    // A voice token is not transferable unless set so.
    expect(
      usesAdvancedTokenSettings({
        ...DEFAULTS,
        type: 'voice',
        transferable: false,
      }),
    ).toBe(false);
  });

  it.each([
    ['a supply limit', { enableLimitedSupply: true }],
    ['auto-minting off', { enableProposalAutoMinting: false }],
    ['not transferable', { transferable: false }],
    ['transfer controls', { enableAdvancedTransferControls: true }],
    ['a price', { enableTokenPrice: true }],
    ['mutual credit', { enableMutualCredit: true }],
    ['a minter', { authorizedMinters: ['0x1'] }],
    ['a minter to remove', { authorizedMintersToRevoke: ['0x1'] }],
  ])('is true for %s', (_label, values) => {
    expect(
      usesAdvancedTokenSettings({ ...DEFAULTS, type: 'utility', ...values }),
    ).toBe(true);
  });

  it('is true for a voice token made transferable', () => {
    expect(
      usesAdvancedTokenSettings({
        ...DEFAULTS,
        type: 'voice',
        transferable: true,
      }),
    ).toBe(true);
  });
});

describe('usesCustomVoiceDecay', () => {
  it('is true for a voice token whose decay is not the standard one', () => {
    expect(
      usesCustomVoiceDecay({
        type: 'voice',
        decaySettings: { decayInterval: 604800, decayPercentage: 1 },
      }),
    ).toBe(true);
    expect(
      usesCustomVoiceDecay({
        type: 'voice',
        decaySettings: { decayInterval: 2592000, decayPercentage: 5 },
      }),
    ).toBe(true);
  });

  it('is false for the standard decay, and for any other token type', () => {
    expect(usesCustomVoiceDecay({ ...DEFAULTS, type: 'voice' })).toBe(false);
    expect(
      usesCustomVoiceDecay({
        type: 'utility',
        decaySettings: { decayInterval: 604800, decayPercentage: 5 },
      }),
    ).toBe(false);
    expect(usesCustomVoiceDecay({ type: 'voice' })).toBe(false);
  });
});

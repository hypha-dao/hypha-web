import { describe, expect, it } from 'vitest';
import {
  UPDATE_TOKEN_DRAFT_HELD_BACK,
  UPDATE_TOKEN_READ_ONLY_FIELDS,
  UPDATE_TOKEN_SETTING_FIELDS,
  updateTokenDraftChanges,
  updateTokenDraftLeftOut,
  updateTokenDraftOpens,
} from '../update-token-draft';

describe('updateTokenDraftLeftOut', () => {
  it('leaves out every setting the person did not change, and what is read from the token', () => {
    const leftOut = updateTokenDraftLeftOut(['name', 'maxSupply']);
    expect(leftOut).not.toContain('name');
    expect(leftOut).not.toContain('maxSupply');
    expect(leftOut).toContain('symbol');
    expect(leftOut).toContain('enableTokenPrice');
    for (const name of UPDATE_TOKEN_READ_ONLY_FIELDS) {
      expect(leftOut).toContain(name);
    }
  });

  it('with nothing changed, leaves out every setting', () => {
    expect(updateTokenDraftLeftOut([]).sort()).toEqual(
      [...UPDATE_TOKEN_DRAFT_HELD_BACK].sort(),
    );
  });

  it('never leaves out what the person wrote besides the settings', () => {
    const leftOut = updateTokenDraftLeftOut([]);
    for (const name of [
      'title',
      'description',
      'attachments',
      'leadImage',
      'tokenAddress',
      // Publishing sends the minter lists as they are, changed or not.
      'authorizedMinters',
      'authorizedMintersToRevoke',
    ]) {
      expect(leftOut).not.toContain(name);
    }
  });

  it('a field is either a setting or read from the token, never both', () => {
    for (const name of UPDATE_TOKEN_SETTING_FIELDS) {
      expect(UPDATE_TOKEN_READ_ONLY_FIELDS).not.toContain(name);
    }
  });
});

describe('updateTokenDraftChanges', () => {
  it('takes the settings a draft holds, and nothing else', () => {
    const changes = updateTokenDraftChanges({
      title: 'Update the token',
      tokenAddress: '0x1',
      name: 'Renamed',
      maxSupply: 0,
      enableProposalAutoMinting: false,
      type: 'voice',
      initialIconUrl: 'https://files.example/old.png',
      authorizedMinters: ['0x2'],
    });
    expect([...changes.entries()]).toEqual([
      ['name', 'Renamed'],
      ['maxSupply', 0],
      ['enableProposalAutoMinting', false],
    ]);
  });

  it('has none without a draft, and skips a setting stored as nothing', () => {
    expect(updateTokenDraftChanges(null).size).toBe(0);
    expect(updateTokenDraftChanges({ name: null }).size).toBe(0);
  });
});

describe('updateTokenDraftOpens', () => {
  const none = { authorizedMinters: [], authorizedMintersToRevoke: [] };

  it('opens the advanced section for a change that sits in it', () => {
    for (const name of [
      'enableLimitedSupply',
      'maxSupply',
      'enableProposalAutoMinting',
      'transferable',
      'transferWhitelist',
      'tokenPrice',
      'defaultCreditLimit',
    ]) {
      expect(updateTokenDraftOpens(new Map([[name, 1]]), none)).toEqual({
        advanced: true,
        decay: false,
      });
    }
  });

  it('opens it for minters to add or to remove', () => {
    expect(
      updateTokenDraftOpens(new Map(), { authorizedMinters: ['0x2'] }).advanced,
    ).toBe(true);
    expect(
      updateTokenDraftOpens(new Map(), { authorizedMintersToRevoke: ['0x2'] })
        .advanced,
    ).toBe(true);
  });

  it('opens neither for a change to the general fields', () => {
    expect(
      updateTokenDraftOpens(
        new Map<string, unknown>([
          ['name', 'Renamed'],
          ['archiveToken', true],
        ]),
        none,
      ),
    ).toEqual({ advanced: false, decay: false });
  });

  it('opens the decay settings for a changed decay', () => {
    expect(
      updateTokenDraftOpens(
        new Map([['decaySettings', { decayInterval: 604800 }]]),
        none,
      ),
    ).toEqual({ advanced: false, decay: true });
  });
});

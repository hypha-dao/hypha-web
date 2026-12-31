import { describe, expect, it } from 'vitest';
import {
  draftPayloadFromFormValues,
  hrefWithProposalDraft,
  proposalDraftIdFromSearch,
  serializeDraftPayload,
} from '../draft-payload';

describe('draftPayloadFromFormValues', () => {
  it('keeps plain values, nested objects and arrays as they are', () => {
    expect(
      draftPayloadFromFormValues({
        title: 'Fund the garden',
        description: '',
        amount: 0,
        active: false,
        note: null,
        payouts: [{ amount: '5', token: '0xabc' }],
        schedule: { type: 'Immediately' },
      }),
    ).toEqual({
      title: 'Fund the garden',
      description: '',
      amount: 0,
      active: false,
      note: null,
      payouts: [{ amount: '5', token: '0xabc' }],
      schedule: { type: 'Immediately' },
    });
  });

  it('writes a date as an ISO string and drops one that is not a date', () => {
    const payload = draftPayloadFromFormValues({
      when: new Date('2027-01-02T03:04:05.000Z'),
      broken: new Date('nope'),
      nested: { range: [new Date('2027-02-01T00:00:00.000Z')] },
    });
    expect(payload).toEqual({
      when: '2027-01-02T03:04:05.000Z',
      nested: { range: ['2027-02-01T00:00:00.000Z'] },
    });
  });

  it('drops files that are not uploaded, functions, undefined and numbers that are not numbers', () => {
    const payload = draftPayloadFromFormValues({
      leadImage: new File(['x'], 'photo.png'),
      attachments: [new File(['x'], 'a.pdf'), 'https://files.example/b.pdf'],
      blob: new Blob(['x']),
      onChange: () => undefined,
      missing: undefined,
      ratio: Number.NaN,
      limit: Number.POSITIVE_INFINITY,
      big: BigInt(12),
    });
    expect(payload).toEqual({
      attachments: ['https://files.example/b.pdf'],
      big: '12',
    });
  });

  it('never keeps the ids the server sets', () => {
    const payload = draftPayloadFromFormValues({
      title: 'x',
      spaceId: 9,
      creatorId: 4,
      web3SpaceId: 77,
    });
    expect(payload).not.toHaveProperty('spaceId');
    expect(payload).not.toHaveProperty('creatorId');
    expect(payload.title).toBe('x');
  });

  it('keeps files that are already uploaded and drops the ones that are not', () => {
    const payload = draftPayloadFromFormValues({
      recipient: '0x1111111111111111111111111111111111111111',
      leadImage: 'https://files.example/lead.png',
      attachments: [
        new File(['x'], 'picked.png', { type: 'image/png' }),
        'https://files.example/photo.png',
        new File(['x'], 'picked.pdf', { type: 'application/pdf' }),
        { name: 'Invoice', url: 'https://files.example/invoice.pdf' },
      ],
    });
    expect(payload).toEqual({
      recipient: '0x1111111111111111111111111111111111111111',
      leadImage: 'https://files.example/lead.png',
      attachments: [
        'https://files.example/photo.png',
        { name: 'Invoice', url: 'https://files.example/invoice.pdf' },
      ],
    });
  });

  it('leaves out the list of spaces the token forms put into the form themselves', () => {
    // Every space of the network, copied in by the page when the form opens.
    const spaces = Array.from({ length: 600 }, (_, index) => ({
      id: index,
      slug: `space-${index}`,
      title: `Space number ${index}`,
      description: 'What this space is for, at some length. '.repeat(12),
      address: `0x${index.toString(16).padStart(40, '0')}`,
      web3SpaceId: index,
    }));
    expect(JSON.stringify(spaces).length).toBeGreaterThan(200_000);

    const payload = draftPayloadFromFormValues({
      title: 'Garden token',
      description: 'A token for the garden.',
      name: 'Garden',
      symbol: 'GRDN',
      iconUrl: new File(['x'], 'icon.png', { type: 'image/png' }),
      spacesForWhitelistResolution: spaces,
    });
    expect(payload).toEqual({
      title: 'Garden token',
      description: 'A token for the garden.',
      name: 'Garden',
      symbol: 'GRDN',
    });
    expect(serializeDraftPayload(payload).length).toBeLessThan(1_000);
  });

  it('keeps every advanced token setting, and an icon that is an uploaded address', () => {
    const advanced = {
      enableLimitedSupply: true,
      maxSupply: 1000,
      maxSupplyType: { label: 'Updatable Over Time', value: 'updatable' },
      enableProposalAutoMinting: false,
      transferable: true,
      enableAdvancedTransferControls: true,
      transferWhitelist: {
        from: [{ type: 'member', address: '0x' + 'a'.repeat(40) }],
        to: [{ type: 'space', address: '0x' + 'b'.repeat(40) }],
      },
      enableTokenPrice: true,
      referenceCurrency: 'EUR',
      tokenPrice: 2,
      enableMutualCredit: true,
      defaultCreditLimit: 50,
      creditWhitelistedSpaceIds: [12],
      authorizedMinters: ['0x' + 'c'.repeat(40)],
    };
    expect(
      draftPayloadFromFormValues({
        name: 'Garden',
        iconUrl: 'https://files.example/icon.png',
        ...advanced,
      }),
    ).toEqual({
      name: 'Garden',
      iconUrl: 'https://files.example/icon.png',
      ...advanced,
    });
    // A picked file is not uploaded yet: only that is dropped.
    expect(
      draftPayloadFromFormValues({
        name: 'Garden',
        iconUrl: new File(['x'], 'icon.png', { type: 'image/png' }),
        ...advanced,
      }),
    ).toEqual({ name: 'Garden', ...advanced });
  });

  it.each([null, undefined, 'text', 3, ['a']])(
    'gives an empty draft for values that are not an object: %o',
    (values) => {
      expect(draftPayloadFromFormValues(values)).toEqual({});
    },
  );
});

describe('serializeDraftPayload', () => {
  it('is the same for the same content whatever the key order', () => {
    expect(
      serializeDraftPayload({ a: 1, b: { d: [1, { y: 1, x: 2 }], c: 2 } }),
    ).toBe(
      serializeDraftPayload({ b: { c: 2, d: [1, { x: 2, y: 1 }] }, a: 1 }),
    );
  });

  it('differs when a value differs, and keeps the order of a list', () => {
    expect(serializeDraftPayload({ a: [1, 2] })).not.toBe(
      serializeDraftPayload({ a: [2, 1] }),
    );
    expect(serializeDraftPayload({ a: '' })).not.toBe(
      serializeDraftPayload({ a: null }),
    );
  });
});

describe('proposalDraftIdFromSearch', () => {
  it('reads a draft id from a query', () => {
    expect(proposalDraftIdFromSearch('?draft=12')).toBe(12);
    expect(proposalDraftIdFromSearch('a=1&draft=7')).toBe(7);
    expect(proposalDraftIdFromSearch(new URLSearchParams({ draft: '3' }))).toBe(
      3,
    );
  });

  it.each([
    '',
    '?draft=',
    '?draft=0',
    '?draft=-1',
    '?draft=1.5',
    '?draft=12abc',
    '?draft=1e3',
    '?draft=99999999999999999999',
    '?other=12',
  ])('gives null for %s', (search) => {
    expect(proposalDraftIdFromSearch(search)).toBeNull();
  });

  it('gives null for no query at all', () => {
    expect(proposalDraftIdFromSearch(null)).toBeNull();
    expect(proposalDraftIdFromSearch(undefined)).toBeNull();
  });
});

describe('hrefWithProposalDraft', () => {
  it('adds the draft to an address, keeping what is there', () => {
    expect(
      hrefWithProposalDraft('/en/dho/a/agreements/create/airdrop', 5),
    ).toBe('/en/dho/a/agreements/create/airdrop?draft=5');
    expect(hrefWithProposalDraft('/en/dho/a/create?x=1#top', 5)).toBe(
      '/en/dho/a/create?x=1&draft=5#top',
    );
  });

  it('replaces a draft that is already there, and removes it for null', () => {
    expect(hrefWithProposalDraft('/p?draft=1', 2)).toBe('/p?draft=2');
    expect(hrefWithProposalDraft('/p?draft=1&x=1', null)).toBe('/p?x=1');
    expect(hrefWithProposalDraft('/p', null)).toBe('/p');
  });

  it('gives a path, not an address of another site', () => {
    expect(hrefWithProposalDraft('https://app.example/p?x=1', 4)).toBe(
      '/p?x=1&draft=4',
    );
  });
});

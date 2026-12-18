import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  schemaCreateSpaceWeb2,
  schemaUpdateSpace,
  schemaUpdateSpaceBySlug,
} from '../validation';

const fixed = {
  web3SpaceId: 12,
  address: '0x0000000000000000000000000000000000000001',
};

describe('space update schemas', () => {
  it('strip the on-chain id and address', () => {
    const parsed = schemaUpdateSpace.parse({ title: 'Orchard', ...fixed });
    expect(parsed).toEqual({ title: 'Orchard' });
  });

  it('strip them after the id is merged in, as the record and configuration routes do', () => {
    const schema = schemaUpdateSpace.and(z.object({ id: z.number() }));
    expect(schema.parse({ id: 3, title: 'Orchard', ...fixed })).toEqual({
      id: 3,
      title: 'Orchard',
    });
  });

  it('leave only the slug and chat room id for the update by slug', () => {
    expect(
      schemaUpdateSpaceBySlug.parse({
        slug: 'garden',
        chatRoomId: '!room:example.org',
        parentId: 4,
        flags: ['archived'],
        title: 'Orchard',
        ...fixed,
      }),
    ).toEqual({ slug: 'garden', chatRoomId: '!room:example.org' });
  });

  it('strip them for the update by slug and require the slug', () => {
    expect(schemaUpdateSpaceBySlug.parse({ slug: 'garden', ...fixed })).toEqual(
      { slug: 'garden' },
    );
    expect(() => schemaUpdateSpaceBySlug.parse({ title: 'Orchard' })).toThrow();
    expect(() => schemaUpdateSpaceBySlug.parse({ slug: '  ' })).toThrow();
  });

  it('accept a stored slug in an older format for the update by slug', () => {
    expect(schemaUpdateSpaceBySlug.parse({ slug: 'hypha-dao-2.0' })).toEqual({
      slug: 'hypha-dao-2.0',
    });
  });

  it('keep the on-chain id and address in the create schema', () => {
    const parsed = schemaCreateSpaceWeb2.parse({
      title: 'Orchard',
      description: 'A place to grow',
      parentId: null,
      ...fixed,
    });
    expect(parsed).toMatchObject(fixed);
  });

  it('accept the settings form payload that still carries both fields', () => {
    const parsed = schemaUpdateSpace.parse({
      title: 'Orchard',
      description: 'A place to grow',
      slug: 'orchard',
      parentId: null,
      categories: [],
      links: [],
      flags: [],
      web3SpaceId: undefined,
      address: '',
    });
    expect(parsed).not.toHaveProperty('web3SpaceId');
    expect(parsed).not.toHaveProperty('address');
    expect(parsed.title).toBe('Orchard');
  });

  it('accepts a 12-key legacy overview payload and a full current payload', () => {
    const legacyTwelve = [
      'people',
      'around',
      'ask',
      'needs',
      'signals',
      'quarter',
      'activity',
      'calendar',
      'governance',
      'ecosystem',
      'treasury',
      'token-holdings',
    ] as const;
    const fullCurrent = [
      ...legacyTwelve.filter((key) => key !== 'calendar'),
      'mission',
      'stats',
      'upcoming-calls',
      'quests',
      'top-signals',
      'liquid-treasury',
    ] as const;
    expect(
      schemaUpdateSpace.parse({
        screenLayout: {
          overview: { order: [...legacyTwelve], hidden: ['calendar'] },
        },
      }).screenLayout?.overview?.order,
    ).toEqual(legacyTwelve.filter((key) => key !== 'calendar'));
    expect(
      schemaUpdateSpace.parse({
        screenLayout: {
          overview: {
            order: ['people', 'calendar', 'treasury'],
            hidden: ['calendar'],
            rail: ['calendar'],
            labels: { calendar: { en: 'Agenda' } },
          },
        },
      }).screenLayout?.overview,
    ).toEqual({
      order: ['people', 'treasury'],
      hidden: [],
      rail: [],
      labels: {},
    });
    expect(
      schemaUpdateSpace.parse({
        screenLayout: {
          overview: { order: [...fullCurrent], hidden: [] },
        },
      }).screenLayout?.overview?.order,
    ).toEqual([...fullCurrent]);
    const savedWithRetiredCalendar = [
      ...legacyTwelve,
      'mission',
      'upcoming-calls',
      'quests',
      'top-signals',
      'liquid-treasury',
    ] as const;
    expect(
      schemaUpdateSpace.parse({
        screenLayout: {
          overview: { order: [...savedWithRetiredCalendar], hidden: [] },
        },
      }).screenLayout?.overview?.order,
    ).toEqual(savedWithRetiredCalendar.filter((key) => key !== 'calendar'));
  });

  it('rejects unknown overview section keys', () => {
    expect(() =>
      schemaUpdateSpace.parse({
        screenLayout: {
          overview: { order: ['people', 'not-a-widget'] },
        },
      }),
    ).toThrow();
  });
});

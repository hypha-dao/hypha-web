import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ headers: new Headers() }));

vi.mock('next/headers', () => ({ headers: async () => state.headers }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));

import {
  WL_AUTH_HEADER,
  WL_CREATE_ACTIONS_HEADER,
  WL_MODE_HEADER,
  classifyLink,
  parseCreateActions,
  parseWhiteLabelHostConfig,
  type CreateAction,
  type WhiteLabelLinkContext,
} from '..';
import { requireCreateAction } from '../require-create-action';
import { isQuestHelperOn } from '../quest-helper';
import { questCreateHrefs } from '../quest';
import { sectionHref } from '../link';

const AUTH = JSON.stringify({
  privyClientId: 'client-1',
  cookieDomain: 'login.example',
});
const set = (entries: Record<string, string>) => {
  state.headers = new Headers(entries);
};

describe('`quest` in createActions', () => {
  it('parses; unknown values are dropped as before', () => {
    expect(
      parseCreateActions(['quest', 'signal', 'Quest', 'quests', 'x']),
    ).toEqual({ createActions: ['quest', 'signal'] });
    const hosts = parseWhiteLabelHostConfig(
      '[{"id":"c1","createActions":["quest"],"hosts":[{"host":"a.example","space":"s1"}]}]',
    );
    expect(hosts[0]?.createActions).toEqual(['quest']);
  });

  it('is off by default', () => {
    expect(parseCreateActions(undefined)).toEqual({});
    expect(parseCreateActions([])).toEqual({ createActions: [] });
  });
});

describe('the quests/new page gate', () => {
  beforeEach(() => set({}));

  it('serves a login host whose client lists `quest`', async () => {
    set({
      [WL_MODE_HEADER]: 'host',
      [WL_AUTH_HEADER]: AUTH,
      [WL_CREATE_ACTIONS_HEADER]: 'quest',
    });
    await expect(requireCreateAction('quest')).resolves.toBeUndefined();
  });

  it('404s on a login host without `quest` (other values do not serve it)', async () => {
    set({
      [WL_MODE_HEADER]: 'host',
      [WL_AUTH_HEADER]: AUTH,
      [WL_CREATE_ACTIONS_HEADER]: 'signal,agreement,contribution',
    });
    await expect(requireCreateAction('quest')).rejects.toThrow('NOT_FOUND');
  });

  it('404s without login and in the frame, even with `quest`', async () => {
    set({ [WL_MODE_HEADER]: 'host', [WL_CREATE_ACTIONS_HEADER]: 'quest' });
    await expect(requireCreateAction('quest')).rejects.toThrow('NOT_FOUND');
    set({
      [WL_MODE_HEADER]: 'embed',
      [WL_AUTH_HEADER]: AUTH,
      [WL_CREATE_ACTIONS_HEADER]: 'quest',
    });
    await expect(requireCreateAction('quest')).rejects.toThrow('NOT_FOUND');
  });
});

describe('link guard for quests/new', () => {
  const locales = ['en', 'pt'];
  const host = (createActions?: CreateAction[]): WhiteLabelLinkContext => ({
    mode: 'host',
    spaceSlug: 's1',
    lang: 'en',
    fullAppOrigin: 'https://app.example',
    ...(createActions ? { createActions } : {}),
  });
  const link = (href: string, ctx: WhiteLabelLinkContext) =>
    classifyLink(href, ctx, 'https://space.partner.example', locales);

  it('is served with `quest`, in both URL shapes, with its query', () => {
    expect(link('/pt/dho/s1/quests/new?fresh=1', host(['quest']))).toEqual({
      kind: 'internal',
      href: '/pt/quests/new?fresh=1',
    });
    expect(link('/en/quests/new?draft=7', host(['quest']))).toEqual({
      kind: 'internal',
      href: '/en/quests/new?draft=7',
    });
  });

  it('stays blocked without `quest`, also for the encoded form', () => {
    for (const without of [
      undefined,
      [],
      ['signal', 'agreement'] as CreateAction[],
    ]) {
      expect(link('/pt/dho/s1/quests/new', host(without))).toEqual({
        kind: 'blocked',
      });
      expect(link('/en/quests/%6Eew', host(without))).toEqual({
        kind: 'blocked',
      });
    }
  });

  it('a quest named like a marker is still a detail page', () => {
    expect(
      link('/pt/dho/s1/quests/quest/select-create-action', host(['quest']))
        ?.kind,
    ).not.toBe('blocked');
  });
});

describe('the helper switch', () => {
  it('is off unless set to `on`', () => {
    expect(isQuestHelperOn({})).toBe(false);
    expect(isQuestHelperOn({ WHITE_LABEL_QUEST_HELPER: '' })).toBe(false);
    expect(isQuestHelperOn({ WHITE_LABEL_QUEST_HELPER: 'off' })).toBe(false);
    expect(isQuestHelperOn({ WHITE_LABEL_QUEST_HELPER: 'true' })).toBe(false);
    expect(isQuestHelperOn({ WHITE_LABEL_QUEST_HELPER: 'on' })).toBe(true);
    expect(isQuestHelperOn({ WHITE_LABEL_QUEST_HELPER: ' ON ' })).toBe(true);
  });
});

describe('quest create destinations in the tree', () => {
  const hostCtx: WhiteLabelLinkContext = {
    mode: 'host',
    spaceSlug: 's1',
    lang: 'en',
    fullAppOrigin: 'https://app.example',
    createActions: ['quest'],
  };
  const embedCtx: WhiteLabelLinkContext = {
    mode: 'embed',
    spaceSlug: 's1',
    lang: 'en',
  };

  it('host: list, quest and proposal are host URLs, never the main-app shape', () => {
    const hrefs = questCreateHrefs((section) => sectionHref(hostCtx, section));
    expect(hrefs.list).toBe('/en/quests');
    expect(hrefs.quest('my quest')).toBe('/en/quests/quest/my%20quest');
    expect(hrefs.proposal('abc', 'q')).toBe('/en/agreements/proposal/abc');
    for (const href of [
      hrefs.list,
      hrefs.quest('q'),
      hrefs.proposal('p', 'q'),
    ]) {
      expect(href).not.toContain('/dho/');
    }
  });

  it('every destination is a served page there (the link guard keeps it in the tree)', () => {
    const hrefs = questCreateHrefs((section) => sectionHref(hostCtx, section));
    for (const href of [
      hrefs.list,
      hrefs.quest('q'),
      hrefs.proposal('p', 'q'),
    ]) {
      expect(
        classifyLink(href, hostCtx, 'https://space.partner.example', ['en'])
          ?.kind,
        href,
      ).toBe('internal');
    }
  });

  it('Agreements not shown (client tabs or the Space): the proposal falls back to the quest', () => {
    const hidden = questCreateHrefs(
      (section) => sectionHref(hostCtx, section),
      {
        tabs: ['overview', 'quests'],
      },
    );
    expect(hidden.proposal('abc', 'my-quest')).toBe(
      '/en/quests/quest/my-quest',
    );
    const shown = questCreateHrefs((section) => sectionHref(hostCtx, section), {
      tabs: ['quests', 'agreements'],
    });
    expect(shown.proposal('abc', 'my-quest')).toBe(
      '/en/agreements/proposal/abc',
    );
  });

  it('detailView full-app: every destination is the list (no in-tree detail)', () => {
    const hrefs = questCreateHrefs((section) => sectionHref(hostCtx, section), {
      detailView: 'full-app',
    });
    expect(hrefs.quest('q')).toBe('/en/quests');
    expect(hrefs.proposal('p', 'q')).toBe('/en/quests');
    expect(hrefs.list).toBe('/en/quests');
  });

  it('frame: the same pages under the embed prefix', () => {
    const hrefs = questCreateHrefs((section) => sectionHref(embedCtx, section));
    expect(hrefs.list).toBe('/embed/s1/en/quests');
  });
});

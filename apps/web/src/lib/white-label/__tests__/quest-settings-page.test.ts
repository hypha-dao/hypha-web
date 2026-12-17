import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The page uses the automatic JSX runtime; this suite compiles it classic.
vi.stubGlobal('React', React);

const state = vi.hoisted(() => ({ headers: new Headers() }));

vi.mock('next/headers', () => ({ headers: async () => state.headers }));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND');
  },
}));
vi.mock('@hypha-platform/epics', () => ({
  SpaceTabAccessWrapper: () => null,
}));
vi.mock('../../../app/(wl)/wl/[id]/[lang]/quests/quest-detail-client', () => ({
  WhiteLabelQuestDetail: () => null,
}));

import {
  WL_AUTH_HEADER,
  WL_CREATE_ACTIONS_HEADER,
  WL_DETAIL_VIEW_HEADER,
  WL_MODE_HEADER,
} from '..';
import WhiteLabelQuestTabPage from '../../../app/(wl)/wl/[id]/[lang]/quests/quest/[questSlug]/[questTab]/page';

const AUTH = JSON.stringify({
  privyClientId: 'client-1',
  cookieDomain: 'login.example',
});
const set = (entries: Record<string, string>) => {
  state.headers = new Headers(entries);
};
const page = (questTab: string, questSlug = 'q1') =>
  WhiteLabelQuestTabPage({
    params: Promise.resolve({ id: 's1', lang: 'en', questSlug, questTab }),
  });

describe('the quest Settings page gate (server side)', () => {
  beforeEach(() => set({}));

  it('is served on a login host whose client lists `quest`', async () => {
    set({
      [WL_MODE_HEADER]: 'host',
      [WL_AUTH_HEADER]: AUTH,
      [WL_CREATE_ACTIONS_HEADER]: 'quest',
      [WL_DETAIL_VIEW_HEADER]: 'embedded',
    });
    await expect(page('settings')).resolves.toBeTruthy();
    // Encoded, as the link guard reads it.
    await expect(page('%73ettings')).resolves.toBeTruthy();
  });

  it('404s when the client does not serve details embedded', async () => {
    for (const detail of ['full-app', 'x', undefined]) {
      set({
        [WL_MODE_HEADER]: 'host',
        [WL_AUTH_HEADER]: AUTH,
        [WL_CREATE_ACTIONS_HEADER]: 'quest',
        ...(detail ? { [WL_DETAIL_VIEW_HEADER]: detail } : {}),
      });
      await expect(page('settings'), String(detail)).rejects.toThrow(
        'NOT_FOUND',
      );
    }
  });

  it('404s without `quest`, without login, on a read-only host and in the frame', async () => {
    const cases: Record<string, string>[] = [
      {
        [WL_MODE_HEADER]: 'host',
        [WL_AUTH_HEADER]: AUTH,
        [WL_CREATE_ACTIONS_HEADER]: 'signal,compass',
      },
      { [WL_MODE_HEADER]: 'host', [WL_AUTH_HEADER]: AUTH },
      { [WL_MODE_HEADER]: 'host', [WL_CREATE_ACTIONS_HEADER]: 'quest' },
      {
        [WL_MODE_HEADER]: 'embed',
        [WL_AUTH_HEADER]: AUTH,
        [WL_CREATE_ACTIONS_HEADER]: 'quest',
      },
      {},
    ];
    for (const entries of cases) {
      // Details embedded in every case, so only the login and capability
      // gate (the page's `requireCreateAction`) can reject it.
      set({ ...entries, [WL_DETAIL_VIEW_HEADER]: 'embedded' });
      await expect(page('settings'), JSON.stringify(entries)).rejects.toThrow(
        'NOT_FOUND',
      );
    }
  });

  it('Updates stays served for everyone; other tabs and reserved slugs 404', async () => {
    set({ [WL_MODE_HEADER]: 'host' });
    await expect(page('updates')).resolves.toBeTruthy();
    for (const tab of ['overview', 'members', 'Settings', '']) {
      await expect(page(tab), tab).rejects.toThrow('NOT_FOUND');
    }
    set({
      [WL_MODE_HEADER]: 'host',
      [WL_AUTH_HEADER]: AUTH,
      [WL_CREATE_ACTIONS_HEADER]: 'quest',
      [WL_DETAIL_VIEW_HEADER]: 'embedded',
    });
    await expect(page('settings', 'new')).rejects.toThrow('NOT_FOUND');
    await expect(page('settings', 'drafts')).rejects.toThrow('NOT_FOUND');
  });
});

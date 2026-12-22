// @vitest-environment jsdom
import { existsSync } from 'node:fs';
import path from 'node:path';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SelectSettingsAction } from '../select-settings-action';

const menu = vi.hoisted(() => ({
  hrefs: [] as string[],
  isEnergyCommunity: false,
}));

vi.mock('@hypha-platform/epics', () => ({
  SelectAction: ({ actions }: { actions: { href: string }[] }) => {
    menu.hrefs = actions.map((action) => action.href);
    return null;
  },
  useActionGating: () => ({}),
  useCanMutateInSpace: () => ({ canMutate: true, isLoading: false }),
  useSpaceEnergy: () => ({ data: { enabled: menu.isEnergyCommunity } }),
}));
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

const asideTabDir = path.resolve(__dirname, '../../@aside/[tab]');

afterEach(cleanup);

describe('SelectSettingsAction', () => {
  it.each([false, true])(
    'only keeps the current tab for pages that exist on every tab (energy community: %s)',
    (isEnergyCommunity) => {
      menu.isEnergyCommunity = isEnergyCommunity;
      render(
        <SelectSettingsAction
          daoSlug="my-space"
          activeTab="current-tab"
          lang="en"
        />,
      );

      const prefix = '/en/dho/my-space/current-tab/';
      const routes = menu.hrefs
        .filter((href) => href.startsWith(prefix))
        .map((href) => href.slice(prefix.length));

      expect(routes).not.toEqual([]);
      expect(
        routes.filter(
          (route) => !existsSync(path.join(asideTabDir, route, 'page.tsx')),
        ),
      ).toEqual([]);
    },
  );
});

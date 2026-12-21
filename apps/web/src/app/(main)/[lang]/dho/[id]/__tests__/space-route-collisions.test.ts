import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { QUEST_LEGACY_REDIRECT_EXCLUDED_SLUGS } from '@web/lib/space-quest-legacy-redirect';
import {
  findFirstLevelDynamicCollisions,
  findParallelSlotDynamicCollisions,
  hasUrlRoutePage,
  isDynamicRouteSegment,
  listRouteSegmentDirs,
  listSharedAsideActionSegments,
  listUrlRouteSegments,
} from './space-route-tree';

const DHO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
);
const APP_ROOT = path.resolve(DHO_ROOT, '../../../..');

describe('space route collisions', () => {
  it('recognises App Router dynamic segment folders', () => {
    expect(isDynamicRouteSegment('[questSlug]')).toBe(true);
    expect(isDynamicRouteSegment('[...rest]')).toBe(true);
    expect(isDynamicRouteSegment('[[...rest]]')).toBe(true);
    expect(isDynamicRouteSegment('quest')).toBe(false);
    expect(isDynamicRouteSegment('select-settings-action')).toBe(false);
  });

  it('flags a first-level [param] the way the old quests tree did', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'space-route-'));
    try {
      fs.mkdirSync(path.join(root, '@tab', 'quests', '[questSlug]'), {
        recursive: true,
      });
      fs.mkdirSync(
        path.join(root, '@tab', 'agreements', 'proposal', '[documentSlug]'),
        { recursive: true },
      );
      fs.mkdirSync(
        path.join(root, '@aside', '[tab]', 'select-settings-action'),
        { recursive: true },
      );
      fs.mkdirSync(path.join(root, '@aside', 'quests', '[questSlug]'), {
        recursive: true,
      });
      expect(findFirstLevelDynamicCollisions(root)).toEqual([
        { slot: '@tab', tab: 'quests', segment: '[questSlug]' },
        { slot: '@aside', tab: 'quests', segment: '[questSlug]' },
      ]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('ignores a namespaced detail and trees without @aside/[tab]', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'space-route-'));
    try {
      fs.mkdirSync(path.join(root, 'dho', '@aside', '[tab]', 'chat'), {
        recursive: true,
      });
      fs.mkdirSync(
        path.join(root, 'dho', '@tab', 'quests', 'quest', '[questSlug]'),
        { recursive: true },
      );
      fs.mkdirSync(
        path.join(root, 'wl', 'agreements', '@aside', 'proposal', '[slug]'),
        { recursive: true },
      );
      expect(findFirstLevelDynamicCollisions(path.join(root, 'dho'))).toEqual(
        [],
      );
      expect(findParallelSlotDynamicCollisions(root)).toEqual([]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('does not let a first-level dynamic segment shadow @aside/[tab] drawers', () => {
    expect(findFirstLevelDynamicCollisions(DHO_ROOT)).toEqual([]);
  });

  it('keeps quest details behind a static namespace', () => {
    expect(listRouteSegmentDirs(path.join(DHO_ROOT, '@tab', 'quests'))).toEqual(
      ['new', 'quest'].sort(),
    );
    expect(
      listRouteSegmentDirs(path.join(DHO_ROOT, '@aside', 'quests')),
    ).toEqual(['quest']);
    expect(
      fs.existsSync(
        path.join(
          DHO_ROOT,
          '@tab',
          'quests',
          'quest',
          '[questSlug]',
          'page.tsx',
        ),
      ),
    ).toBe(true);
  });

  it('excludes every shared aside action from legacy quest redirects', () => {
    const actions = listSharedAsideActionSegments(DHO_ROOT);
    expect(actions.length).toBeGreaterThan(0);
    expect(actions).toEqual(
      expect.arrayContaining([
        'select-settings-action',
        'select-create-action',
        'select-activate-action',
        'select-navigation-action',
        'space-configuration',
        'notification-centre',
        'chat',
        'create',
      ]),
    );
    for (const action of actions) {
      expect(QUEST_LEGACY_REDIRECT_EXCLUDED_SLUGS).toContain(action);
    }
  });

  it('finds no first-level dynamic collisions in any @tab/@aside tree', () => {
    expect(findParallelSlotDynamicCollisions(APP_ROOT)).toEqual([]);
  });

  it('gives every space tab an aside page that clears overlays', () => {
    const tabs = listUrlRouteSegments(path.join(DHO_ROOT, '@tab'));
    expect(tabs.length).toBeGreaterThan(0);
    expect(
      fs.existsSync(path.join(DHO_ROOT, '@aside', '[tab]', 'page.tsx')),
    ).toBe(true);

    for (const tab of tabs) {
      expect(
        hasUrlRoutePage(path.join(DHO_ROOT, '@aside'), tab),
        `${tab} needs an @aside page so a soft navigation can clear overlays`,
      ).toBe(true);
    }
  });

  it('lists a tab that lives inside a route group', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'space-route-group-'));
    try {
      fs.mkdirSync(path.join(root, '@tab', '(group)', 'profile'), {
        recursive: true,
      });
      fs.writeFileSync(
        path.join(root, '@tab', '(group)', 'profile', 'page.tsx'),
        'export default function Page() { return null; }\n',
      );
      expect(listRouteSegmentDirs(path.join(root, '@tab'))).toEqual([]);
      expect(listUrlRouteSegments(path.join(root, '@tab'))).toEqual([
        'profile',
      ]);
      expect(hasUrlRoutePage(path.join(root, '@aside'), 'profile')).toBe(false);

      fs.mkdirSync(path.join(root, '@aside', '(group)', 'profile'), {
        recursive: true,
      });
      fs.writeFileSync(
        path.join(root, '@aside', '(group)', 'profile', 'page.tsx'),
        'export default function Page() { return null; }\n',
      );
      expect(hasUrlRoutePage(path.join(root, '@aside'), 'profile')).toBe(true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

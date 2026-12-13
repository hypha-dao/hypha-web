import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { defaultMessages } from '@hypha-platform/i18n/messages';
import { describeScope } from '@hypha-platform/auth-server/client';
import { appKeys, groupBySubstrate, onOtherSubstrates } from '../substrates';
import { ConnectedAppsList, type AppView } from '../apps-list';

// The page frame's shared logo is compiled with the classic JSX runtime in this test setup.
(globalThis as { React?: typeof React }).React = React;

const entry = (
  id: string,
  appKey: string,
  channelId: string,
  channelName: string,
) => ({ id, appKey, channelId, channelName });

describe('groupBySubstrate (#2981: one tab per substrate)', () => {
  it('groups by substrate, in the order its first app appears, apps in list order', () => {
    const groups = groupBySubstrate([
      entry('c1', 'a1', 'ch-b', 'Beta'),
      entry('c2', 'a2', 'ch-a', 'Alpha'),
      entry('c3', 'a1', 'ch-a', 'Alpha'),
      entry('c4', 'a3', 'ch-b', 'Beta'),
    ]);
    expect(groups.map((g) => [g.channelId, g.name])).toEqual([
      ['ch-b', 'Beta'],
      ['ch-a', 'Alpha'],
    ]);
    expect(groups[0]!.apps.map((a) => a.id)).toEqual(['c1', 'c4']);
    expect(groups[1]!.apps.map((a) => a.id)).toEqual(['c2', 'c3']);
  });

  it('no apps: no groups', () => {
    expect(groupBySubstrate([])).toEqual([]);
  });

  it('tells whether an app is also on another substrate', () => {
    const apps = [
      entry('c1', 'a1', 'ch-b', 'Beta'),
      entry('c2', 'a2', 'ch-a', 'Alpha'),
      entry('c3', 'a1', 'ch-a', 'Alpha'),
    ];
    expect(onOtherSubstrates(apps, apps[0]!)).toBe(true);
    expect(onOtherSubstrates(apps, apps[2]!)).toBe(true);
    expect(onOtherSubstrates(apps, apps[1]!)).toBe(false);
  });

  it('opaque app keys: one per client, never the client id', () => {
    const keys = appKeys([
      'https://x.example/cimd.json',
      'dcr-123',
      'https://x.example/cimd.json',
    ]);
    expect(keys).toEqual(['a1', 'a2', 'a1']);
  });
});

const view = (over: Partial<AppView>): AppView => ({
  id: 'c1',
  appKey: 'a1',
  name: 'Claude',
  kind: 'cimd',
  host: 'claude.ai',
  iconPath: null,
  scopes: [{ scope: 'spaces:read', copyKey: describeScope('spaces:read').key }],
  reads: true,
  spacesEditable: true,
  writes: false,
  spaces: 'all',
  channelId: 'ch-hypha',
  channelName: 'Hypha',
  pickerSpaces: [],
  connectedOn: '1 Dec 2026',
  lastActiveOn: null,
  initialSpaces: { mode: 'all', chosen: [], keptUnlisted: false },
  ...over,
});

const render = (apps: AppView[]) =>
  renderToStaticMarkup(
    <NextIntlClientProvider
      locale="en"
      timeZone="UTC"
      messages={{ AuthServer: defaultMessages.AuthServer }}
    >
      <ConnectedAppsList personId="p" personName="Pat" apps={apps} />
    </NextIntlClientProvider>,
  );

describe('ConnectedAppsList with substrates (#2981)', () => {
  it('one substrate: no tabs, the plain list as before', () => {
    const html = render([
      view({}),
      view({ id: 'c2', appKey: 'a2', name: 'Cursor' }),
    ]);
    expect(html).not.toContain('role="tablist"');
    expect(html).not.toContain('role="tabpanel"');
    expect(html).toContain('Claude');
    expect(html).toContain('Cursor');
    expect(html).not.toContain('Hypha<');
  });

  it('two substrates: one tab each, named, the first selected', () => {
    const html = render([
      view({}),
      view({
        id: 'c2',
        channelId: 'ch-ams',
        channelName: 'Amsterdam',
        name: 'Claude',
      }),
    ]);
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Substrates"');
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html).toContain('Hypha');
    expect(html).toContain('Amsterdam');
    expect(html).toMatch(/aria-selected="true"[^>]*>Hypha/);
    // Both panels stay on the page (a card keeps its state across a tab switch); one is hidden.
    expect(html.match(/role="tabpanel"/g)).toHaveLength(2);
    expect(
      html.match(/data-state="inactive"[^>]*role="tabpanel"/g),
    ).toHaveLength(1);
  });

  it('no apps: the empty state, no tabs', () => {
    const html = render([]);
    expect(html).not.toContain('role="tablist"');
    expect(html).toContain('No AI apps are connected');
  });
});

describe('chosen Spaces the person can no longer see (#2981)', () => {
  const picker = [
    { id: 1, title: 'Climate Lab', slug: 'climate-lab', logoUrl: null },
  ];

  it('a Space not in the list is explained, not shown as a bare number', () => {
    const html = render([
      view({
        spaces: [
          { id: 1, title: 'Climate Lab' },
          { id: 40, title: null },
        ],
        pickerSpaces: picker,
      }),
    ]);
    expect(html).toContain('Climate Lab');
    expect(html).toContain('No longer available to you: 1 Space.');
    expect(html).toContain('Claude can&#x27;t act for you there');
    expect(html).toContain('title="Space #40"');
    expect(html).not.toMatch(/>[^<]*#40/);
  });

  it('every chosen Space gone: none named, the note counts them', () => {
    const html = render([
      view({
        spaces: [
          { id: 40, title: null },
          { id: 41, title: null },
        ],
        pickerSpaces: picker,
      }),
    ]);
    expect(html).toContain('No spaces');
    expect(html).toContain('No longer available to you: 2 Spaces.');
  });

  it('the list could not be read: no Space is named or called gone', () => {
    const html = render([
      view({ spaces: [{ id: 40, title: null }], pickerSpaces: null }),
    ]);
    expect(html).toContain('Space names could not be loaded right now.');
    expect(html).not.toContain('No longer available');
  });
});

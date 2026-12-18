import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  ActionCapabilitiesProvider,
  ActionGate,
  resolveActionStatus,
  useAiAskEnabled,
  useCallRecordingEnabled,
  useMemberCallsEnabled,
  useQuestEditEnabled,
  useWalletTransfersEnabled,
  type ActionCapabilitiesValue,
  type ActionKind,
} from '../action-capabilities';

const KINDS: ActionKind[] = [
  'create-flow',
  'claim',
  'join',
  'member-action',
  'wallet-action',
  'calendar-write',
  'banking-write',
  'get-started',
  'upvote',
  'vote',
  'deal-link',
  'pipeline-data',
];

const value = (
  extra: Partial<ActionCapabilitiesValue> = {},
): ActionCapabilitiesValue => ({
  unsupportedActions: 'hide',
  fullAppOrigin: 'https://app.example',
  pipelineData: false,
  voteLive: false,
  ...extra,
});

const gate = (kind: ActionKind, provider?: ActionCapabilitiesValue) => {
  const node = (
    <ActionGate kind={kind} fullAppPath="/en/dho/s1/treasury" label="Claim">
      <button>live control</button>
    </ActionGate>
  );
  return renderToStaticMarkup(
    provider ? (
      <ActionCapabilitiesProvider value={provider}>
        {node}
      </ActionCapabilitiesProvider>
    ) : (
      node
    ),
  );
};

describe('action capabilities', () => {
  it('without a provider (main app) every action is live', () => {
    for (const kind of KINDS) {
      expect(resolveActionStatus(null, kind), kind).toBe('live');
      expect(gate(kind), kind).toContain('live control');
    }
  });

  it('default setting hides everything a delivery cannot perform', () => {
    for (const kind of KINDS) {
      expect(resolveActionStatus(value(), kind), kind).toBe('hidden');
      expect(gate(kind, value()), kind).toBe('');
    }
  });

  it('full-app turns most actions into a link to the same Space in the full app', () => {
    for (const kind of KINDS.filter(
      (k) => !['get-started', 'upvote', 'vote', 'pipeline-data'].includes(k),
    )) {
      const html = gate(kind, value({ unsupportedActions: 'full-app' }));
      expect(html, kind).toContain(
        'href="https://app.example/en/dho/s1/treasury"',
      );
      expect(html).toContain('target="_blank"');
      expect(html).toContain('noopener');
      expect(html).toContain('data-wl-full-app-exit');
      expect(html).not.toContain('live control');
    }
  });

  it('get-started stays hidden under full-app', () => {
    expect(
      resolveActionStatus(
        value({ unsupportedActions: 'full-app' }),
        'get-started',
      ),
    ).toBe('hidden');
  });

  it('voting follows voteLive, never becomes a link', () => {
    for (const kind of ['vote', 'upvote'] as const) {
      for (const setting of ['hide', 'full-app'] as const) {
        expect(
          resolveActionStatus(value({ unsupportedActions: setting }), kind),
        ).toBe('hidden');
        expect(
          resolveActionStatus(
            value({ unsupportedActions: setting, voteLive: true }),
            kind,
          ),
        ).toBe('live');
      }
    }
  });

  it('the pipeline follows pipelineData, not the setting', () => {
    expect(
      resolveActionStatus(value({ pipelineData: true }), 'pipeline-data'),
    ).toBe('live');
    expect(
      resolveActionStatus(
        value({ unsupportedActions: 'full-app' }),
        'pipeline-data',
      ),
    ).toBe('hidden');
  });

  it('in the iframe the full-app link is relative to the page origin', () => {
    const html = gate(
      'claim',
      value({ unsupportedActions: 'full-app', fullAppOrigin: '' }),
    );
    expect(html).toContain('href="/en/dho/s1/treasury"');
  });
});

describe('create capabilities', () => {
  const CREATE_KINDS: ActionKind[] = [
    'create-signal',
    'create-agreement',
    'create-contribution',
    'create-quest',
    'compass-write',
    'create-proposal',
  ];

  it('main app: live; no createActions: hidden, or a full-app link, as before', () => {
    for (const kind of CREATE_KINDS) {
      expect(resolveActionStatus(null, kind), kind).toBe('live');
      expect(resolveActionStatus(value(), kind), kind).toBe('hidden');
      expect(resolveActionStatus(value({ createActions: [] }), kind)).toBe(
        'hidden',
      );
      expect(
        resolveActionStatus(value({ unsupportedActions: 'full-app' }), kind),
        kind,
      ).toBe('full-app');
    }
  });

  it('each kind is live for its own value only', () => {
    const only = (createActions: string[]) =>
      CREATE_KINDS.filter(
        (kind) =>
          resolveActionStatus(value({ createActions }), kind) === 'live',
      );
    expect(only(['signal'])).toEqual(['create-signal']);
    expect(only(['agreement'])).toEqual([
      'create-agreement',
      'create-proposal',
    ]);
    expect(only(['contribution'])).toEqual([
      'create-contribution',
      'create-proposal',
    ]);
    // `quest` is not a proposal type: it never lights the proposal menu.
    expect(only(['quest'])).toEqual(['create-quest']);
    // `compass` covers Compass writes and its ratify proposal only: it does
    // not light the proposal menu (that is agreements and contributions).
    expect(only(['compass'])).toEqual(['compass-write']);
    expect(only(['proposal', 'Signal', 'context', ''])).toEqual([]);
  });

  it('does not make the other create flows live (memory, tokens, calendar)', () => {
    const all = value({
      createActions: [
        'signal',
        'agreement',
        'contribution',
        'quest',
        'compass',
      ],
    });
    for (const kind of ['create-flow', 'calendar-write', 'claim'] as const) {
      expect(resolveActionStatus(all, kind), kind).toBe('hidden');
    }
  });

  it('the gate renders the live control only where the value lists it', () => {
    expect(
      gate('create-signal', value({ createActions: ['signal'] })),
    ).toContain('live control');
    expect(
      gate('create-signal', value({ createActions: ['agreement'] })),
    ).not.toContain('live control');
  });
});

describe('quest editing and the Space assistant', () => {
  const probe = (provider?: ActionCapabilitiesValue) => {
    function Probe() {
      return (
        <p>
          edit:{String(useQuestEditEnabled())} ask:{String(useAiAskEnabled())}
        </p>
      );
    }
    return renderToStaticMarkup(
      provider ? (
        <ActionCapabilitiesProvider value={provider}>
          <Probe />
        </ActionCapabilitiesProvider>
      ) : (
        <Probe />
      ),
    ).replace(/<!-- -->/g, '');
  };

  it('main app (no provider): the assistant is on; quest edit is not a capability', () => {
    expect(probe()).toContain('edit:false ask:true');
  });

  it('a white-label tree never shows the assistant', () => {
    for (const createActions of [undefined, [], ['quest']]) {
      expect(probe(value({ createActions })), String(createActions)).toContain(
        'ask:false',
      );
    }
  });

  it('quest editing follows the `quest` create action only', () => {
    expect(probe(value({ createActions: ['quest'] }))).toContain('edit:true');
    for (const createActions of [undefined, [], ['signal', 'compass']]) {
      expect(probe(value({ createActions })), String(createActions)).toContain(
        'edit:false',
      );
    }
  });
});

describe('member card calls', () => {
  const calls = (provider?: ActionCapabilitiesValue) => {
    function Probe() {
      return <p>calls:{String(useMemberCallsEnabled())}</p>;
    }
    return renderToStaticMarkup(
      provider ? (
        <ActionCapabilitiesProvider value={provider}>
          <Probe />
        </ActionCapabilitiesProvider>
      ) : (
        <Probe />
      ),
    ).replace(/<!-- -->/g, '');
  };

  it('on in the main app (no provider), off in a white-label tree without calls', () => {
    expect(calls()).toContain('calls:true');
    expect(calls(value())).toContain('calls:false');
    expect(calls(value({ voteLive: true, pipelineData: true }))).toContain(
      'calls:false',
    );
    expect(calls(value({ calls: false }))).toContain('calls:false');
  });

  it('on in a white-label tree that turns calls on', () => {
    expect(calls(value({ calls: true }))).toContain('calls:true');
  });
});

describe('recording in calls', () => {
  const recording = (provider?: ActionCapabilitiesValue) => {
    function Probe() {
      return <p>recording:{String(useCallRecordingEnabled())}</p>;
    }
    return renderToStaticMarkup(
      provider ? (
        <ActionCapabilitiesProvider value={provider}>
          <Probe />
        </ActionCapabilitiesProvider>
      ) : (
        <Probe />
      ),
    ).replace(/<!-- -->/g, '');
  };

  it('on in the main app (no provider)', () => {
    expect(recording()).toContain('recording:true');
  });

  it('in a white-label tree, on only with both calls and recording on', () => {
    expect(recording(value({ calls: true, callRecording: true }))).toContain(
      'recording:true',
    );
    for (const off of [
      value(),
      value({ calls: true }),
      value({ calls: true, callRecording: false }),
      value({ callRecording: true }),
      value({ calls: false, callRecording: true }),
    ]) {
      expect(recording(off)).toContain('recording:false');
    }
  });
});

describe('wallet transfers', () => {
  const transfers = (provider?: ActionCapabilitiesValue) => {
    function Probe() {
      return <p>transfers:{String(useWalletTransfersEnabled())}</p>;
    }
    return renderToStaticMarkup(
      provider ? (
        <ActionCapabilitiesProvider value={provider}>
          <Probe />
        </ActionCapabilitiesProvider>
      ) : (
        <Probe />
      ),
    ).replace(/<!-- -->/g, '');
  };

  it('main app (no provider): not a capability (the wallet is not read-only there)', () => {
    expect(transfers()).toContain('transfers:false');
  });

  it('follows the `wallet` create action only', () => {
    expect(transfers(value({ createActions: ['wallet'] }))).toContain(
      'transfers:true',
    );
    for (const createActions of [
      undefined,
      [],
      ['signal', 'agreement', 'contribution', 'quest', 'compass'],
    ]) {
      expect(
        transfers(value({ createActions, unsupportedActions: 'full-app' })),
        String(createActions),
      ).toContain('transfers:false');
    }
  });

  it('`wallet` does not make the Treasury deposit action live', () => {
    expect(
      resolveActionStatus(
        value({ createActions: ['wallet'] }),
        'wallet-action',
      ),
    ).toBe('hidden');
    expect(
      resolveActionStatus(
        value({ createActions: ['wallet'] }),
        'wallet-transfer',
      ),
    ).toBe('live');
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

const completedSlugs = new Set<string>();
vi.mock('../onboarding-wallet-handoff', () => ({
  isOnboardingWalletHandoffSlugComplete: (slug?: string) =>
    completedSlugs.has(slug ?? ''),
}));

import {
  extractEcosystemBlueprintFromMessages,
  markEcosystemBlueprintNodeCreated,
  mergeEcosystemBlueprintWithCreatedSpaces,
  resolveEcosystemBlueprintForContext,
} from '../onboarding-ecosystem-blueprint';
import type { OnboardingConversationContext } from '../ai-onboarding-context';

describe('onboarding-ecosystem-blueprint', () => {
  beforeEach(() => {
    completedSlugs.clear();
  });

  it('extracts blueprint nodes from propose_organisation_blueprint tool output', () => {
    const blueprint = extractEcosystemBlueprintFromMessages([
      {
        parts: [
          {
            type: 'tool-propose_organisation_blueprint',
            state: 'output-available',
            output: {
              ok: true,
              blueprint: {
                nodes: [
                  {
                    key: 'acme-community',
                    role: 'community_hub',
                    title: 'Community Hub',
                    status: 'planned',
                  },
                ],
              },
            },
          },
        ],
      },
    ]);

    expect(blueprint).toEqual([
      {
        key: 'acme-community',
        role: 'community_hub',
        title: 'Community Hub',
        status: 'planned',
      },
    ]);
  });

  it('marks blueprint nodes created when child spaces exist', () => {
    completedSlugs.add('acme-community');
    const merged = mergeEcosystemBlueprintWithCreatedSpaces(
      [
        {
          key: 'acme-community',
          role: 'community_hub',
          title: 'Community Hub',
          status: 'planned',
        },
      ],
      [
        {
          parts: [
            {
              type: 'tool-create_space_from_onboarding',
              state: 'output-available',
              output: {
                ok: true,
                requires_wallet_signature: true,
                create_payload: {
                  slug: 'acme-community',
                  parent_space_slug: 'acme',
                },
              },
            },
          ],
        },
      ],
      'acme',
    );

    expect(merged[0]?.status).toBe('created');
  });

  const nestedCreateMessages = (title: string, slug: string) => [
    {
      parts: [
        {
          type: 'tool-create_space_from_onboarding',
          state: 'output-available',
          output: {
            ok: true,
            requires_wallet_signature: true,
            create_payload: { title, slug, parent_space_slug: 'acme' },
          },
        },
      ],
    },
  ];
  const plannedNode = {
    key: 'acme-community',
    role: 'community_hub',
    title: 'Acme Community Hub',
    status: 'planned' as const,
  };

  it('keeps a node planned until the wallet flow has finished for its slug', () => {
    const merged = mergeEcosystemBlueprintWithCreatedSpaces(
      [plannedNode],
      nestedCreateMessages('Acme Community Hub', 'acme-community-hub'),
      'acme',
    );
    expect(merged[0]?.status).toBe('planned');
  });

  it('matches a created nested space to its node by title', () => {
    completedSlugs.add('acme-community-hub');
    const merged = mergeEcosystemBlueprintWithCreatedSpaces(
      [plannedNode],
      nestedCreateMessages('Acme Community Hub', 'acme-community-hub'),
      'acme',
    );
    expect(merged[0]?.status).toBe('created');
  });
  const contextWithBlueprint = (
    status: 'planned' | 'created',
  ): OnboardingConversationContext =>
    ({
      setupJourney: 'ecosystem',
      createdSpaceSlug: 'acme',
      ecosystemRootSlug: 'acme',
      setupPlan: { ecosystemBlueprint: [{ ...plannedNode, status }] },
    } as OnboardingConversationContext);

  it('marks the matching node created and keeps the root fields', () => {
    const next = markEcosystemBlueprintNodeCreated(
      contextWithBlueprint('planned'),
      { slug: 'acme-community-hub', title: 'Acme Community Hub' },
    );
    expect(next?.setupPlan?.ecosystemBlueprint?.[0]?.status).toBe('created');
    expect(next?.createdSpaceSlug).toBe('acme');
    expect(next?.ecosystemRootSlug).toBe('acme');
  });

  it('returns null when no node matches the created space', () => {
    expect(
      markEcosystemBlueprintNodeCreated(contextWithBlueprint('planned'), {
        slug: 'other-space',
        title: 'Other Space',
      }),
    ).toBeNull();
  });

  it('keeps nodes recorded as created when the blueprint is re-read from chat', () => {
    const resolved = resolveEcosystemBlueprintForContext(
      contextWithBlueprint('created'),
      [
        {
          parts: [
            {
              type: 'tool-propose_organisation_blueprint',
              state: 'output-available',
              output: {
                ok: true,
                blueprint: { nodes: [{ ...plannedNode }] },
              },
            },
          ],
        },
      ],
    );
    expect(resolved?.[0]?.status).toBe('created');
  });
  it('does not let one created space complete a second node on a later sync', () => {
    completedSlugs.add('acme-community-hub');
    const twoNodes = [
      { ...plannedNode, key: 'acme-hub-one' },
      { ...plannedNode, key: 'acme-hub-two' },
    ];
    const messages = nestedCreateMessages(
      'Acme Community Hub',
      'acme-community-hub',
    );
    const first = mergeEcosystemBlueprintWithCreatedSpaces(
      twoNodes,
      messages,
      'acme',
    );
    const replay = mergeEcosystemBlueprintWithCreatedSpaces(
      first,
      messages,
      'acme',
    );
    expect(replay.filter((entry) => entry.status === 'created')).toHaveLength(
      1,
    );
    expect(replay[0]?.createdSlug).toBe('acme-community-hub');
  });

  it('gives a space to the node whose key matches before title matches', () => {
    completedSlugs.add('acme-community');
    const merged = mergeEcosystemBlueprintWithCreatedSpaces(
      [
        { ...plannedNode, key: 'community-alternate', title: 'Community Hub' },
        { ...plannedNode, key: 'acme-community', title: 'Community Hub' },
      ],
      nestedCreateMessages('Community Hub', 'acme-community'),
      'acme',
    );
    expect(merged.map((entry) => entry.status)).toEqual(['planned', 'created']);
  });
  it('gives an exact key match priority over an older created node matching by title', () => {
    completedSlugs.add('acme-hub-two');
    const merged = mergeEcosystemBlueprintWithCreatedSpaces(
      [
        {
          ...plannedNode,
          key: 'acme-hub-one',
          title: 'Community Hub',
          status: 'created',
        },
        { ...plannedNode, key: 'acme-hub-two', title: 'Community Hub' },
      ],
      nestedCreateMessages('Community Hub', 'acme-hub-two'),
      'acme',
    );
    expect(merged[1]?.status).toBe('created');
    expect(merged[1]?.createdSlug).toBe('acme-hub-two');
    expect(merged[0]?.createdSlug).toBeUndefined();
  });
  it('ignores a nested space created under another root after a context switch', () => {
    completedSlugs.add('acme-community-hub');
    const otherRootContext = {
      ...contextWithBlueprint('planned'),
      createdSpaceSlug: 'beta',
      ecosystemRootSlug: 'beta',
    } as OnboardingConversationContext;
    // The old messages still hold the create made under root "acme".
    const resolved = resolveEcosystemBlueprintForContext(
      otherRootContext,
      nestedCreateMessages('Acme Community Hub', 'acme-community-hub'),
    );
    expect(resolved?.[0]?.status).toBe('planned');
  });

  it('ignores nested spaces after a switch to a context without a root yet', () => {
    completedSlugs.add('acme-community-hub');
    const rootlessContext = {
      ...contextWithBlueprint('planned'),
      createdSpaceSlug: undefined,
      ecosystemRootSlug: undefined,
    } as OnboardingConversationContext;
    // The old messages still hold the create made under root "acme".
    const resolved = resolveEcosystemBlueprintForContext(
      rootlessContext,
      nestedCreateMessages('Acme Community Hub', 'acme-community-hub'),
    );
    expect(resolved?.[0]?.status).toBe('planned');
  });

  it('counts a nested space created under the current root', () => {
    completedSlugs.add('acme-community-hub');
    const resolved = resolveEcosystemBlueprintForContext(
      contextWithBlueprint('planned'),
      nestedCreateMessages('Acme Community Hub', 'acme-community-hub'),
    );
    expect(resolved?.[0]?.status).toBe('created');
  });
});

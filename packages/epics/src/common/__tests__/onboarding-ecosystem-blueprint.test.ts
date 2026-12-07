import { beforeEach, describe, expect, it, vi } from 'vitest';

const completedSlugs = new Set<string>();
vi.mock('../onboarding-wallet-handoff', () => ({
  isOnboardingWalletHandoffSlugComplete: (slug?: string) =>
    completedSlugs.has(slug ?? ''),
}));

import {
  extractEcosystemBlueprintFromMessages,
  mergeEcosystemBlueprintWithCreatedSpaces,
} from '../onboarding-ecosystem-blueprint';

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
    );
    expect(merged[0]?.status).toBe('planned');
  });

  it('matches a created nested space to its node by title', () => {
    completedSlugs.add('acme-community-hub');
    const merged = mergeEcosystemBlueprintWithCreatedSpaces(
      [plannedNode],
      nestedCreateMessages('Acme Community Hub', 'acme-community-hub'),
    );
    expect(merged[0]?.status).toBe('created');
  });
});

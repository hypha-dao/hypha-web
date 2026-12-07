'use client';

import type { OnboardingConversationContext } from './ai-onboarding-context';
import {
  AI_PANEL_SETUP_SOURCE,
  getPostOnboardingContinuationPrompt,
  ONBOARDING_HERO_SOURCE,
} from './ai-onboarding-context';
import { isOnboardingWalletHandoffSlugComplete } from './onboarding-wallet-handoff';

export type EcosystemBlueprintEntry = {
  key: string;
  role: string;
  title: string;
  status: 'planned' | 'confirmed' | 'created';
  /** Slug of the nested space that completed this node. */
  createdSlug?: string;
};

type MessagePart = {
  type?: string;
  state?: string;
  output?: unknown;
};

type MessageWithParts = {
  parts?: MessagePart[];
};

const BLUEPRINT_TOOL_TYPES = new Set([
  'tool-propose_organisation_blueprint',
  'tool-generate_ecosystem_blueprint',
]);

function isCompletedToolPart(state: unknown): boolean {
  if (typeof state !== 'string') return true;
  return (
    state === 'output-available' ||
    state === 'output_available' ||
    state === 'done' ||
    state === 'completed'
  );
}

function parseBlueprintNodesFromOutput(
  output: unknown,
): EcosystemBlueprintEntry[] | null {
  if (!output || typeof output !== 'object') return null;
  const value = output as {
    ok?: boolean;
    blueprint?: {
      nodes?: unknown;
    };
  };
  if (value.ok === false || !value.blueprint?.nodes) return null;
  if (!Array.isArray(value.blueprint.nodes)) return null;

  const entries: EcosystemBlueprintEntry[] = [];
  for (const rawNode of value.blueprint.nodes) {
    if (!rawNode || typeof rawNode !== 'object') continue;
    const node = rawNode as {
      key?: unknown;
      role?: unknown;
      title?: unknown;
      status?: unknown;
    };
    if (
      typeof node.key !== 'string' ||
      !node.key.trim() ||
      typeof node.role !== 'string' ||
      !node.role.trim() ||
      typeof node.title !== 'string' ||
      !node.title.trim()
    ) {
      continue;
    }
    const status =
      node.status === 'confirmed' ||
      node.status === 'created' ||
      node.status === 'planned'
        ? node.status
        : 'planned';
    entries.push({
      key: node.key.trim(),
      role: node.role.trim(),
      title: node.title.trim(),
      status,
    });
  }

  return entries.length > 0 ? entries : null;
}

function blueprintEntriesEqual(
  left: EcosystemBlueprintEntry[] | undefined,
  right: EcosystemBlueprintEntry[] | undefined,
): boolean {
  if (!left && !right) return true;
  if (!left || !right || left.length !== right.length) return false;
  return left.every((entry, index) => {
    const other = right[index];
    return (
      entry.key === other?.key &&
      entry.role === other?.role &&
      entry.title === other?.title &&
      entry.status === other?.status &&
      entry.createdSlug === other?.createdSlug
    );
  });
}

/** Recover the latest ecosystem blueprint from onboarding chat tool output. */
export function extractEcosystemBlueprintFromMessages(
  messages: MessageWithParts[],
): EcosystemBlueprintEntry[] | null {
  for (
    let messageIndex = messages.length - 1;
    messageIndex >= 0;
    messageIndex -= 1
  ) {
    const parts = messages[messageIndex]?.parts ?? [];
    for (let partIndex = parts.length - 1; partIndex >= 0; partIndex -= 1) {
      const part = parts[partIndex];
      if (!part || typeof part !== 'object') continue;
      const type = typeof part.type === 'string' ? part.type : '';
      if (!BLUEPRINT_TOOL_TYPES.has(type)) continue;
      if (!isCompletedToolPart(part.state)) continue;
      const parsed = parseBlueprintNodesFromOutput(part.output);
      if (parsed) return parsed;
    }
  }
  return null;
}

type CreatedEcosystemSpace = {
  slug: string;
  title?: string;
};

function collectCreatedEcosystemSpaces(
  messages: MessageWithParts[],
  rootSlug: string | null | undefined,
): CreatedEcosystemSpace[] {
  // Nested spaces belong to a root; without one nothing in chat counts.
  const root = rootSlug?.trim();
  if (!root) return [];
  const created: CreatedEcosystemSpace[] = [];
  for (const message of messages) {
    for (const part of message.parts ?? []) {
      if (!part || typeof part !== 'object') continue;
      const type = typeof part.type === 'string' ? part.type : '';
      if (type !== 'tool-create_space_from_onboarding') continue;
      if (!isCompletedToolPart(part.state)) continue;
      const output = part.output as
        | {
            ok?: boolean;
            requires_wallet_signature?: boolean;
            create_payload?: {
              slug?: string;
              title?: string;
              parent_space_slug?: string | null;
            };
          }
        | undefined;
      if (output?.ok !== true || output.requires_wallet_signature !== true) {
        continue;
      }
      // Only spaces created under the current root count.
      const parent = output.create_payload?.parent_space_slug?.trim();
      if (parent !== root) continue;
      const slug = output.create_payload?.slug?.trim();
      if (!slug) continue;
      // The tool output only means the wallet signature can start; count the
      // space once the wallet flow has finished for this slug.
      if (!isOnboardingWalletHandoffSlugComplete(slug)) continue;
      created.push({
        slug,
        title:
          typeof output.create_payload?.title === 'string'
            ? output.create_payload.title
            : undefined,
      });
    }
  }
  return created;
}

function matchesBlueprintKey(slug: string, key: string): boolean {
  const normalizedSlug = slug.trim().toLowerCase();
  const normalizedKey = key.trim().toLowerCase();
  return (
    normalizedSlug === normalizedKey ||
    normalizedSlug.endsWith(`-${normalizedKey}`) ||
    normalizedKey.endsWith(`-${normalizedSlug}`)
  );
}

/** Mark blueprint nodes as created when matching child spaces exist in chat history. */
export function mergeEcosystemBlueprintWithCreatedSpaces(
  blueprint: EcosystemBlueprintEntry[],
  messages: MessageWithParts[],
  rootSlug: string | null | undefined,
): EcosystemBlueprintEntry[] {
  return applyCreatedSpaces(
    blueprint,
    collectCreatedEcosystemSpaces(messages, rootSlug),
  );
}

/** Mark the blueprint node for a nested space whose wallet flow has finished. */
export function markEcosystemBlueprintNodeCreated(
  context: OnboardingConversationContext,
  space: { slug: string; title?: string },
): OnboardingConversationContext | null {
  const blueprint = context.setupPlan?.ecosystemBlueprint;
  const slug = space.slug.trim();
  if (!blueprint?.length || !slug) return null;
  const next = applyCreatedSpaces(blueprint, [{ slug, title: space.title }]);
  if (blueprintEntriesEqual(blueprint, next)) return null;
  return {
    ...context,
    setupPlan: { ...context.setupPlan, ecosystemBlueprint: next },
  };
}

function applyCreatedSpaces(
  blueprint: EcosystemBlueprintEntry[],
  createdSpaces: CreatedEcosystemSpace[],
): EcosystemBlueprintEntry[] {
  if (createdSpaces.length === 0) return blueprint;

  const usedSlugs = new Set<string>();
  const unused = (space: CreatedEcosystemSpace) => !usedSlugs.has(space.slug);
  const byKey = (entry: EcosystemBlueprintEntry) =>
    createdSpaces.find(
      (space) => unused(space) && matchesBlueprintKey(space.slug, entry.key),
    );
  const byTitle = (entry: EcosystemBlueprintEntry) => {
    const title = entry.title.trim().toLowerCase();
    if (!title) return undefined;
    return createdSpaces.find(
      (space) => unused(space) && space.title?.trim().toLowerCase() === title,
    );
  };

  // Order matters so one space never completes two nodes across syncs and an
  // exact key match is never lost to a title match:
  // 1. created nodes keep the space they recorded;
  // 2. exact key matches, older created nodes (no recorded slug) first;
  // 3. title matches, older created nodes first.
  for (const entry of blueprint) {
    if (entry.status !== 'created' || !entry.createdSlug) continue;
    if (createdSpaces.some((item) => item.slug === entry.createdSlug)) {
      usedSlugs.add(entry.createdSlug);
    }
  }

  const assigned = new Map<number, string>();
  const isLegacyCreated = (entry: EcosystemBlueprintEntry) =>
    entry.status === 'created' && !entry.createdSlug;
  for (const match of [byKey, byTitle]) {
    for (const legacyPass of [true, false]) {
      blueprint.forEach((entry, index) => {
        if (assigned.has(index)) return;
        if (legacyPass ? !isLegacyCreated(entry) : entry.status === 'created') {
          return;
        }
        const space = match(entry);
        if (!space) return;
        usedSlugs.add(space.slug);
        // Older created nodes only reserve their space; they stay as they are.
        assigned.set(index, legacyPass ? '' : space.slug);
      });
    }
  }

  if (![...assigned.values()].some(Boolean)) return blueprint;
  return blueprint.map((entry, index) => {
    const slug = assigned.get(index);
    return slug
      ? { ...entry, status: 'created' as const, createdSlug: slug }
      : entry;
  });
}

export function resolveEcosystemBlueprintForContext(
  context: OnboardingConversationContext | undefined,
  messages: MessageWithParts[],
): EcosystemBlueprintEntry[] | undefined {
  const extracted = extractEcosystemBlueprintFromMessages(messages);
  const stored = context?.setupPlan?.ecosystemBlueprint;
  // A blueprint re-read from chat starts as planned; keep nodes already
  // recorded as created in the context.
  const base = extracted
    ? extracted.map((entry) => {
        const prev = stored?.find(
          (item) => item.key === entry.key && item.status === 'created',
        );
        return prev
          ? {
              ...entry,
              status: 'created' as const,
              ...(prev.createdSlug ? { createdSlug: prev.createdSlug } : {}),
            }
          : entry;
      })
    : stored;
  if (!base?.length) return undefined;
  const rootSlug =
    context?.ecosystemRootSlug?.trim() || context?.createdSpaceSlug?.trim();
  return mergeEcosystemBlueprintWithCreatedSpaces(base, messages, rootSlug);
}

/** Sync blueprint from chat tool output into onboarding context when it changes. */
export function syncEcosystemBlueprintInContext(
  context: OnboardingConversationContext,
  messages: MessageWithParts[],
): OnboardingConversationContext | null {
  if (context.setupJourney !== 'ecosystem') return null;
  const resolved = resolveEcosystemBlueprintForContext(context, messages);
  if (!resolved?.length) return null;
  if (blueprintEntriesEqual(context.setupPlan?.ecosystemBlueprint, resolved)) {
    return null;
  }
  return {
    ...context,
    setupPlan: {
      ...context.setupPlan,
      ecosystemBlueprint: resolved,
    },
  };
}

/** Build post-root handoff context + continuation prompt for onboarding → left panel. */
export function preparePostRootOnboardingHandoff(
  context: OnboardingConversationContext,
  messages: MessageWithParts[],
  rootSlug: string,
): {
  context: OnboardingConversationContext;
  continuationPrompt?: string;
} {
  const isEcosystem = context.setupJourney === 'ecosystem';
  const blueprint = isEcosystem
    ? resolveEcosystemBlueprintForContext(context, messages)
    : undefined;
  const nextContext: OnboardingConversationContext = {
    ...context,
    source:
      context.source === ONBOARDING_HERO_SOURCE
        ? AI_PANEL_SETUP_SOURCE
        : context.source,
    setupPhase: isEcosystem ? 'execute' : 'verify',
    createdSpaceSlug: rootSlug,
    ...(isEcosystem ? { ecosystemRootSlug: rootSlug } : {}),
    ...(blueprint?.length
      ? {
          setupPlan: {
            ...context.setupPlan,
            ecosystemBlueprint: blueprint,
          },
        }
      : {}),
  };

  return {
    context: nextContext,
    continuationPrompt: getPostOnboardingContinuationPrompt(
      context.setupJourney,
      blueprint,
      rootSlug,
    ),
  };
}

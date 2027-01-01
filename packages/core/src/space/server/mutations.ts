'use server';

import slugify from 'slugify';
import {
  buildLocatedAtPatch,
  normalizeSpaceLocationFields,
} from '../../geo/location';
import type { CreateSpaceInput, UpdateSpaceInput } from '../types';
import { eq } from 'drizzle-orm';
import type { DatabaseInstance } from '@hypha-platform/core/server';
import type { TransactionalDatabase } from '../../common/server/types';
import { releaseFormHold } from '../../space-index/server/store';
import { spaces } from '@hypha-platform/storage-postgres';
import { parseCapitalKeys } from '../../network/capitals';
import { writeSpaceCapitals } from '../../network/exchange-capitals';
import {
  defaultNewSpaceScreenLayout,
  normalizeSpaceScreenLayout,
  type SpaceScreenLayout,
} from '../screen-layout';
import {
  translateMissingNoun,
  translateMissingOverviewLabels,
  translateMissingScreenLabels,
} from './screen-label-translations';
import {
  rejectReplacementSpaceSlug,
  rejectSpaceSlugMatchingSignal,
} from './assert-space-slug-signal';

function takeExchangeCapitals<
  T extends { exchangeCapitals?: { seeks: string[]; offers: string[] } },
>(
  input: T,
): {
  capitals: {
    seeks: ReturnType<typeof parseCapitalKeys>;
    offers: ReturnType<typeof parseCapitalKeys>;
  } | null;
  rest: Omit<T, 'exchangeCapitals'>;
} {
  const { exchangeCapitals, ...rest } = input;
  if (!exchangeCapitals) return { capitals: null, rest };
  return {
    capitals: {
      seeks: parseCapitalKeys(exchangeCapitals.seeks),
      offers: parseCapitalKeys(exchangeCapitals.offers),
    },
    rest,
  };
}

export const createSpace = async (
  { title, slug: maybeSlug, ...rest }: CreateSpaceInput,
  {
    db,
    formHoldOf,
  }: {
    db: DatabaseInstance;
    /** The person whose create form may hold the slug (`sub`): given up as the Space is written. */
    formHoldOf?: string;
  },
) => {
  const { capitals, rest: spaceFields } = takeExchangeCapitals(rest);
  const { screenLayout: incomingLayout, ...insertFields } = spaceFields;
  const slug = maybeSlug || slugify(title, { lower: true });
  const normalizedLocation = normalizeSpaceLocationFields({
    latitude: rest.latitude,
    longitude: rest.longitude,
    locationLabel: rest.locationLabel,
    locationSource: rest.locationSource,
  });
  const locatedAtPatch = buildLocatedAtPatch({
    latitude: normalizedLocation.latitude,
    longitude: normalizedLocation.longitude,
  });

  const screenLayout = await translateSpaceLayout(
    incomingLayout != null
      ? normalizeSpaceScreenLayout(incomingLayout)
      : defaultNewSpaceScreenLayout(),
  );

  const insert = (on: DatabaseInstance) =>
    on
      .insert(spaces)
      .values({
        title,
        slug,
        ...insertFields,
        ...normalizedLocation,
        ...locatedAtPatch,
        screenLayout,
      })
      .returning();

  // The index's trigger refuses the insert while any live reservation has the slug, the person's
  // own included: it goes in the same transaction, so nobody can take the slug in between.
  const [newSpace] = formHoldOf
    ? await (db as TransactionalDatabase).transaction(async (tx) => {
        // In a savepoint: if this fails, the insert still runs, as without a hold.
        try {
          await tx.transaction((savepoint) =>
            releaseFormHold(slug, formHoldOf, { db: savepoint }),
          );
        } catch (error) {
          console.warn('[spaces/create] slug hold not released', error);
        }
        return insert(tx);
      })
    : await insert(db);

  if (!newSpace) {
    throw new Error('Failed to create space');
  }

  if (capitals) {
    await writeSpaceCapitals(db, newSpace.id, capitals);
  }

  return newSpace;
};

function updateIncludesLocationFields(input: UpdateSpaceInput): boolean {
  return (
    input.latitude !== undefined ||
    input.longitude !== undefined ||
    input.locationLabel !== undefined ||
    input.locationSource !== undefined
  );
}

function withLocationTimestamp<T extends UpdateSpaceInput>(
  input: T,
): T & { locatedAt?: Date | null } {
  const normalizedLocation = normalizeSpaceLocationFields({
    latitude: input.latitude,
    longitude: input.longitude,
    locationLabel: input.locationLabel,
    locationSource: input.locationSource,
  });
  const locatedAtPatch = buildLocatedAtPatch({
    latitude: normalizedLocation.latitude,
    longitude: normalizedLocation.longitude,
  });
  return {
    ...input,
    ...normalizedLocation,
    ...locatedAtPatch,
  };
}

function applyLocationFieldsIfPresent<T extends UpdateSpaceInput>(
  input: T,
): T & { locatedAt?: Date | null } {
  if (!updateIncludesLocationFields(input)) {
    return input;
  }
  return withLocationTimestamp(input);
}

function withNormalizedScreenLayout<T extends UpdateSpaceInput>(
  input: T,
): Omit<T, 'screenLayout'> & { screenLayout?: SpaceScreenLayout } {
  const { screenLayout, ...rest } = input;
  if (screenLayout === undefined) return rest;
  return {
    ...rest,
    screenLayout: normalizeSpaceScreenLayout(screenLayout),
  };
}

/** The on-chain id and address are fixed at creation: never part of an update. */
function withoutFixedSpaceIdentity<T extends UpdateSpaceInput>(input: T): T {
  const rest = { ...input } as T & { web3SpaceId?: unknown; address?: unknown };
  delete rest.web3SpaceId;
  delete rest.address;
  return rest;
}

/** Drizzle rejects an empty `set`: with nothing to write, the update is skipped. */
function hasPatchValues(patch: object): boolean {
  return Object.values(patch).some((value) => value !== undefined);
}

/** Fill blank locales on names a space typed. No key, or a failed request, keeps the saved text. */
async function translateSpaceLayout(
  layout: SpaceScreenLayout,
): Promise<SpaceScreenLayout> {
  const hasScreenLabels = Object.keys(layout.labels).length > 0;
  const hasOverviewLabels = Object.keys(layout.overview.labels).length > 0;
  const hasCustomNoun =
    layout.noun.kind === 'other' && Object.keys(layout.noun.custom).length > 0;
  if (!hasScreenLabels && !hasOverviewLabels && !hasCustomNoun) return layout;
  const [labels, overviewLabels, noun] = await Promise.all([
    hasScreenLabels
      ? translateMissingScreenLabels(layout.labels)
      : Promise.resolve(layout.labels),
    hasOverviewLabels
      ? translateMissingOverviewLabels(layout.overview.labels)
      : Promise.resolve(layout.overview.labels),
    hasCustomNoun
      ? translateMissingNoun(layout.noun)
      : Promise.resolve(layout.noun),
  ]);
  return {
    ...layout,
    labels,
    noun,
    overview: {
      ...layout.overview,
      labels: overviewLabels,
    },
  };
}

async function prepareSpaceUpdate<T extends UpdateSpaceInput>(input: T) {
  const normalized = withNormalizedScreenLayout(
    withoutFixedSpaceIdentity(input),
  );
  if (!normalized.screenLayout) {
    return applyLocationFieldsIfPresent(normalized);
  }
  return applyLocationFieldsIfPresent({
    ...normalized,
    screenLayout: await translateSpaceLayout(normalized.screenLayout),
  });
}

export const updateSpaceBySlug = async (
  { slug, ...rest }: { slug: string } & UpdateSpaceInput,
  { db }: { db: DatabaseInstance },
) => {
  const { capitals, rest: spaceFields } = takeExchangeCapitals(rest);
  const patch = await prepareSpaceUpdate(spaceFields);
  await rejectReplacementSpaceSlug(db, { lookupSlug: slug, patch });
  const [updatedSpace] = hasPatchValues(patch)
    ? await db
        .update(spaces)
        .set(patch)
        .where(eq(spaces.slug, slug))
        .returning()
    : await db.select().from(spaces).where(eq(spaces.slug, slug)).limit(1);

  if (!updatedSpace) {
    throw new Error('Failed to update space');
  }

  if (capitals) {
    await writeSpaceCapitals(db, updatedSpace.id, capitals);
  }

  return updatedSpace;
};

export const updateSpaceById = async (
  { id, ...rest }: { id: number } & UpdateSpaceInput,
  { db }: { db: DatabaseInstance },
) => {
  const { capitals, rest: spaceFields } = takeExchangeCapitals(rest);
  const patch = await prepareSpaceUpdate(spaceFields);
  const result = await db.transaction(async (tx) => {
    const [originalSpace] = await tx
      .select()
      .from(spaces)
      .where(eq(spaces.id, id))
      .offset(0)
      .limit(1);

    if (!originalSpace) {
      throw new Error('Failed to update space: not found');
    }

    const [updatedSpace] = hasPatchValues(patch)
      ? await tx.update(spaces).set(patch).where(eq(spaces.id, id)).returning()
      : [originalSpace];

    if (!updatedSpace) {
      throw new Error('Failed to update space');
    }

    return { originalSpace, updatedSpace };
  });
  if (capitals) {
    await writeSpaceCapitals(db, id, capitals);
  }
  return result;
};

function hasArchivedSpaceFlag(flags: unknown): boolean {
  return Array.isArray(flags) && flags.includes('archived');
}

/** One configuration write at a time per space (theme Apply across instances). */
const configurationSaveBySpaceId = new Map<number, Promise<unknown>>();

function enqueueSpaceConfigurationSave<T>(
  spaceId: number,
  work: () => Promise<T>,
): Promise<T> {
  const previous = configurationSaveBySpaceId.get(spaceId) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(work);
  configurationSaveBySpaceId.set(
    spaceId,
    next.then(
      () => undefined,
      () => undefined,
    ),
  );
  return next;
}

/** Atomically archive/reparent children and update space configuration. */
export const updateSpaceConfigurationById = async (
  { id, ...rest }: { id: number } & UpdateSpaceInput,
  { db }: { db: DatabaseInstance },
) =>
  enqueueSpaceConfigurationSave(id, async () => {
    const { capitals, rest: spaceFields } = takeExchangeCapitals(rest);
    const prepared = await prepareSpaceUpdate(spaceFields);
    const result = await db.transaction(async (tx) => {
      const [originalSpace] = await tx
        .select()
        .from(spaces)
        .where(eq(spaces.id, id))
        .limit(1);

      if (!originalSpace) {
        throw new Error('Failed to update space: not found');
      }

      const nextFlags = spaceFields.flags ?? originalSpace.flags;
      const wasArchived = hasArchivedSpaceFlag(originalSpace.flags);
      const willBeArchived = hasArchivedSpaceFlag(nextFlags);
      const patch = willBeArchived ? { ...prepared, parentId: null } : prepared;

      await rejectSpaceSlugMatchingSignal(tx, {
        spaceId: originalSpace.id,
        currentSlug: originalSpace.slug,
        nextSlug: patch.slug,
      });

      if (!wasArchived && willBeArchived) {
        const reparentTo = originalSpace.parentId ?? null;
        await tx
          .update(spaces)
          .set({ parentId: reparentTo })
          .where(eq(spaces.parentId, id));
      }

      const nextParentId =
        patch.parentId !== undefined ? patch.parentId : originalSpace.parentId;

      if (nextParentId != null && nextParentId === id) {
        throw new Error('A space cannot be its own parent');
      }

      if (nextParentId != null) {
        let currentId: number | null = nextParentId;
        const visited = new Set<number>();
        while (currentId != null) {
          if (currentId === id) {
            throw new Error(
              'A space cannot be assigned to one of its descendants',
            );
          }
          if (visited.has(currentId)) {
            break;
          }
          visited.add(currentId);
          const [row] = await tx
            .select({ parentId: spaces.parentId })
            .from(spaces)
            .where(eq(spaces.id, currentId))
            .limit(1);
          currentId = row?.parentId ?? null;
        }
      }

      if (
        originalSpace.parentId == null &&
        nextParentId != null &&
        nextParentId !== originalSpace.parentId
      ) {
        await tx
          .update(spaces)
          .set({ parentId: null })
          .where(eq(spaces.id, nextParentId));
      }

      // An archived space is detached from its parent, which is a write of its own.
      const hasChange =
        hasPatchValues(prepared) ||
        (willBeArchived && originalSpace.parentId != null);
      const [updatedSpace] = hasChange
        ? await tx
            .update(spaces)
            .set(patch)
            .where(eq(spaces.id, id))
            .returning()
        : [originalSpace];

      if (!updatedSpace) {
        throw new Error('Failed to update space');
      }

      return { originalSpace, updatedSpace };
    });
    if (capitals) {
      await writeSpaceCapitals(db, id, capitals);
    }
    return result;
  });

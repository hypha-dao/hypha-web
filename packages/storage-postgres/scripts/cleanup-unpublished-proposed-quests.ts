/**
 * Remove proposed quest rows that never got a published proposal.
 *
 * These rows are created by the draft→create path (`status: 'proposed'`
 * before the on-chain persist). If persist fails and the user leaves, the
 * quest stays in `space_quests` with no `web3_proposal_id` and is not a
 * private draft. The list no longer shows them as On voting; this script
 * deletes the leftover rows (milestones, members, deliverables, and updates
 * cascade).
 *
 * Do not run against production from this agent. Dry run is the default.
 * Do not run --confirm while a quest create/persist is still in flight:
 * rows newer than UNPUBLISHED_MIN_AGE_MS are skipped so a pending create
 * cannot be deleted.
 *
 * A proposed quest is kept when it has a real published proposal:
 *   - linked `proposal_document_id` whose document has `web3_proposal_id`, or
 *   - an unlinked Quest-labelled document in the same space whose embedded
 *     payload `questSlug` matches and that document has `web3_proposal_id`.
 *
 * Usage (dry run — lists rows only):
 *   SPACE_SLUG=hypha-energy pnpm exec tsx scripts/cleanup-unpublished-proposed-quests.ts
 *
 * Optional QUEST_SLUGS (comma-separated) limits the match set:
 *   SPACE_SLUG=hypha-energy QUEST_SLUGS=brand-groundwork-brand-key-voice-and-canvas,email-calendar-office-and-cloud,e-invoicing-and-self-billing pnpm exec tsx scripts/cleanup-unpublished-proposed-quests.ts
 *
 * Usage (delete):
 *   SPACE_SLUG=hypha-energy pnpm exec tsx scripts/cleanup-unpublished-proposed-quests.ts --confirm
 *
 * Requires BRANCH_DB_URL or DEFAULT_DB_URL (same as the app DB).
 */
import { and, eq, inArray, lt, notInArray, sql } from 'drizzle-orm';

import { db } from '../src/db';
import { documents, spaces, spaceQuests } from '../src/schema';

const QUEST_DOCUMENT_LABEL = 'Quest';
const MARKER_START = '<!-- hypha-quest-proposal:start';
const MARKER_END = 'hypha-quest-proposal:end -->';
/** Create writes `proposed` before persist. Skip rows that young. */
const UNPUBLISHED_MIN_AGE_MS = 60 * 60 * 1000;

const spaceSlug = process.env.SPACE_SLUG?.trim() || 'hypha-energy';
const slugFilter = new Set(
  (process.env.QUEST_SLUGS ?? '')
    .split(',')
    .map((slug) => slug.trim())
    .filter(Boolean),
);
const confirm = process.argv.includes('--confirm');

function questSlugFromDescription(description: string | null): string | null {
  if (!description) return null;
  const start = description.indexOf(MARKER_START);
  if (start === -1) return null;
  const bodyStart = start + MARKER_START.length;
  const end = description.indexOf(MARKER_END, bodyStart);
  if (end === -1) return null;
  const raw = description.slice(bodyStart, end).trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(raw)) as {
      questSlug?: unknown;
    };
    return typeof parsed.questSlug === 'string' ? parsed.questSlug : null;
  } catch {
    return null;
  }
}

type QueryClient = Pick<typeof db, 'select'>;

type UnpublishedProposed = {
  id: number;
  slug: string;
  name: string;
  status: string;
  proposalDocumentId: number | null;
  createdAt: Date | null;
};

async function listUnpublishedProposed(
  client: QueryClient,
  spaceId: number,
): Promise<{
  matches: UnpublishedProposed[];
  publishedByQuestSlug: Set<string>;
}> {
  const proposed = await client
    .select({
      id: spaceQuests.id,
      slug: spaceQuests.slug,
      name: spaceQuests.name,
      status: spaceQuests.status,
      proposalDocumentId: spaceQuests.proposalDocumentId,
      createdAt: spaceQuests.createdAt,
    })
    .from(spaceQuests)
    .where(
      and(eq(spaceQuests.spaceId, spaceId), eq(spaceQuests.status, 'proposed')),
    );

  const questDocs = await client
    .select({
      id: documents.id,
      slug: documents.slug,
      label: documents.label,
      description: documents.description,
      web3ProposalId: documents.web3ProposalId,
    })
    .from(documents)
    .where(eq(documents.spaceId, spaceId));

  const publishedByDocumentId = new Set(
    questDocs.filter((doc) => doc.web3ProposalId != null).map((doc) => doc.id),
  );
  const publishedByQuestSlug = new Set(
    questDocs.flatMap((doc) => {
      if (doc.web3ProposalId == null || doc.label !== QUEST_DOCUMENT_LABEL) {
        return [];
      }
      const slug = questSlugFromDescription(doc.description);
      return slug ? [slug] : [];
    }),
  );

  const cutoff = Date.now() - UNPUBLISHED_MIN_AGE_MS;
  const matches = proposed.filter((quest) => {
    if (quest.status !== 'proposed') return false;
    if (slugFilter.size > 0 && !slugFilter.has(quest.slug)) return false;
    if (!quest.createdAt || quest.createdAt.getTime() > cutoff) return false;
    if (
      quest.proposalDocumentId != null &&
      publishedByDocumentId.has(quest.proposalDocumentId)
    ) {
      return false;
    }
    if (publishedByQuestSlug.has(quest.slug)) return false;
    return true;
  });

  return { matches, publishedByQuestSlug };
}

async function main() {
  const [space] = await db
    .select({ id: spaces.id, slug: spaces.slug, title: spaces.title })
    .from(spaces)
    .where(eq(spaces.slug, spaceSlug))
    .limit(1);

  if (!space) {
    throw new Error(`Space not found for slug: ${spaceSlug}`);
  }

  const { matches } = await listUnpublishedProposed(db, space.id);

  console.log(
    JSON.stringify(
      {
        space: { id: space.id, slug: space.slug, title: space.title },
        questSlugFilter: slugFilter.size > 0 ? [...slugFilter] : null,
        matchCount: matches.length,
        matches,
        confirm,
      },
      null,
      2,
    ),
  );

  if (matches.length === 0) {
    return;
  }

  if (!confirm) {
    console.log(
      '\nDry run only. Re-run with --confirm to delete these unpublished proposed quest rows (child rows cascade).',
    );
    return;
  }

  const deleted = await db.transaction(async (tx) => {
    const { matches: still, publishedByQuestSlug } =
      await listUnpublishedProposed(tx, space.id);
    const ids = still.map((quest) => quest.id);
    if (ids.length === 0) {
      return [];
    }
    const predicates = [
      inArray(spaceQuests.id, ids),
      eq(spaceQuests.spaceId, space.id),
      eq(spaceQuests.status, 'proposed'),
      lt(spaceQuests.createdAt, new Date(Date.now() - UNPUBLISHED_MIN_AGE_MS)),
      sql`(
        ${spaceQuests.proposalDocumentId} IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM ${documents}
          WHERE ${documents.id} = ${spaceQuests.proposalDocumentId}
            AND ${documents.web3ProposalId} IS NOT NULL
        )
      )`,
    ];
    if (publishedByQuestSlug.size > 0) {
      predicates.push(notInArray(spaceQuests.slug, [...publishedByQuestSlug]));
    }
    return tx
      .delete(spaceQuests)
      .where(and(...predicates))
      .returning({
        id: spaceQuests.id,
        slug: spaceQuests.slug,
        name: spaceQuests.name,
      });
  });

  console.log('\nDeleted:', JSON.stringify(deleted, null, 2));
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });

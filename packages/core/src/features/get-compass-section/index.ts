import 'server-only';

import { z } from 'zod';

import type { ReadCtx } from '../../data-access/types';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import {
  getSpaceContextSection,
  syncSpaceContextProposalStatuses,
} from '../../data-access/space-context';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess } from '../../access/policy';
import { spaceContextSectionKeySchema } from '../../space-context/validation';
import {
  presentCompassSection,
  type CompassSectionItem,
} from '../list-compass-sections';

const getSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
    sectionKey: spaceContextSectionKeySchema,
  })
  .strict();

export type GetCompassSectionInput = z.input<typeof getSchema>;

export type CompassSectionDetail = CompassSectionItem & {
  spaceSlug: string;
  /** True when this section was removed by a passed proposal and can be restored. */
  removed: boolean;
  asOf: string;
  /** Working draft as stored; empty when there is none. Always the full text. */
  markdown: string;
};

/**
 * Feature function "get one Compass section": the section's official text, working draft,
 * status, linked proposal and whether its discussion exists. A removed section is still
 * returned so a member can restore it. No person ids, document ids or room ids.
 */
export async function getCompassSection(
  input: GetCompassSectionInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: CompassSectionDetail } | Failure> {
  const parsed = getSchema.safeParse(input);
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0] ?? '');
    return failure(
      'invalid_input',
      field === 'sectionKey'
        ? 'Unknown section.'
        : 'The space slug is required.',
      { field },
    );
  }
  const { spaceSlug, sectionKey } = parsed.data;

  const host = await findSpaceHostFieldsBySlug(ctx, { slug: spaceSlug });
  if (!host) return failure('not_found', 'Space not found');

  const decision = await decideSpaceAccess(host, ctx, {
    publicData: 'open',
  });
  if (decision.outcome === 'none') {
    return decision.failure.code === 'access_check_failed'
      ? decision.failure
      : failure('not_found', 'Space not found');
  }

  const overview = await syncSpaceContextProposalStatuses(ctx, { spaceSlug });
  if (!overview) return failure('not_found', 'Space not found');

  const detail = await getSpaceContextSection(ctx, { spaceSlug, sectionKey });
  if (!detail) return failure('not_found', 'Not found');

  const live = overview.sections.some(
    (section) => section.sectionKey === sectionKey,
  );
  // Same rule as listSpaceContextSections: a restore (`pendingChange: 'add'`)
  // is live even if the overview still lists a stale removed card.
  const removed =
    detail.section.removedAt != null && detail.section.pendingChange !== 'add';
  const presented = presentCompassSection(detail.section);

  return {
    ok: true,
    data: {
      ...presented,
      proposable: removed && !live ? false : presented.proposable,
      spaceSlug: overview.spaceSlug,
      removed,
      markdown: detail.section.markdown,
      asOf: new Date().toISOString(),
    },
  };
}

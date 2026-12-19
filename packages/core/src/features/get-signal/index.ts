import 'server-only';

import type { ReadCtx } from '../../data-access/types';
import {
  readSignalWorkflowConfig,
  selectSignalsPage,
} from '../../data-access/signals';
import { findSpaceHostFieldsBySlug } from '../../data-access/spaces';
import { failure, type Failure } from '../../access/failure';
import { decideSpaceAccess } from '../../access/policy';
import { signalWorkflowView } from '../list-signals';
import {
  buildSignalItems,
  type SignalItem,
} from '../list-signals/signal-items';

export type GetSignalInput = { spaceSlug: string; signalSlug: string };

export type SignalDetail = SignalItem & { asOf: string };

/**
 * Feature function "get signal": one signal of one space, with its full description. It is the
 * list's read with a slug condition, so a signal reads the same here and in the list. The access
 * policy runs first on the light host lookup and the query carries that one space id, so a
 * signal of another space (a network-shared one included) is `not_found`, the same answer as an
 * unknown slug or a space the caller may not see. Archived signals are returned, flagged.
 */
export async function getSignal(
  input: GetSignalInput,
  ctx: ReadCtx,
): Promise<{ ok: true; data: SignalDetail } | Failure> {
  try {
    const host = await findSpaceHostFieldsBySlug(ctx, {
      slug: input.spaceSlug,
    });
    if (!host) return failure('not_found', 'Space not found');

    const decision = await decideSpaceAccess(host, ctx, {
      publicData: 'open',
    });
    if (decision.outcome === 'none') {
      return decision.failure.code === 'access_check_failed'
        ? decision.failure
        : failure('not_found', 'Space not found');
    }

    const caller = ctx.actor;
    const personId = caller.kind === 'user' ? caller.person.id : null;
    const config = await readSignalWorkflowConfig(ctx, { spaceId: host.id });
    const rows = await selectSignalsPage(ctx, {
      filter: {
        spaceId: host.id,
        slug: input.signalSlug,
        includeArchived: true,
      },
      workflow: signalWorkflowView(config),
      order: 'mostrecent',
      offset: 0,
      limit: 1,
      descriptionChars: 'all',
    });
    const row = rows[0];
    // The query is scoped to the checked space; the slug check is a second guard.
    if (!row || row.slug !== input.signalSlug) {
      return failure('not_found', 'Signal not found');
    }

    const [item] = await buildSignalItems(ctx, [row], personId, config);
    if (!item) return failure('not_found', 'Signal not found');
    return { ok: true, data: { ...item, asOf: new Date().toISOString() } };
  } catch (error) {
    console.error('[features] get signal failed', error);
    return failure(
      'access_check_failed',
      'The signal could not be read right now.',
    );
  }
}

import 'server-only';

import {
  getSpaceCoreContributorByPersonSlug as getSpaceCoreContributorByPersonSlugQuery,
  listSpaceCoreContributorUpdates as listSpaceCoreContributorUpdatesQuery,
  listSpaceCoreContributors as listSpaceCoreContributorsQuery,
} from '../space-core-contributors/server/queries';
import { storeCoreContributorUpdate as storeCoreContributorUpdateQuery } from '../space-core-contributors/server/mutations';
import { connectionFor } from './connection';
import type { DataRequest, WriteCtx } from './types';

export function listSpaceCoreContributors(
  request: DataRequest,
  args: Parameters<typeof listSpaceCoreContributorsQuery>[0],
) {
  return listSpaceCoreContributorsQuery(args, { db: connectionFor(request) });
}

export function getSpaceCoreContributorByPersonSlug(
  request: DataRequest,
  args: Parameters<typeof getSpaceCoreContributorByPersonSlugQuery>[0],
) {
  return getSpaceCoreContributorByPersonSlugQuery(args, {
    db: connectionFor(request),
  });
}

export function listSpaceCoreContributorUpdates(
  request: DataRequest,
  args: Parameters<typeof listSpaceCoreContributorUpdatesQuery>[0],
) {
  return listSpaceCoreContributorUpdatesQuery(args, {
    db: connectionFor(request),
  });
}

export function storeCoreContributorUpdate(
  ctx: WriteCtx,
  args: Parameters<typeof storeCoreContributorUpdateQuery>[0],
) {
  return storeCoreContributorUpdateQuery(args, {
    db: connectionFor(ctx),
    origin: ctx.origin,
  });
}

import 'server-only';

import {
  createDeal as createDealMutation,
  deleteDealById as deleteDealByIdMutation,
  updateDealById as updateDealByIdMutation,
} from '../pipeline/server/mutations';
import { readPipelineConfig as readPipelineConfigQuery } from '../pipeline/server/pipeline-config';
import {
  findDealById as findDealByIdQuery,
  findDealsBySpaceId as findDealsBySpaceIdQuery,
} from '../pipeline/server/queries';
import { connectionFor } from './connection';
import type { DataRequest } from './types';

export function findDealsBySpaceId(
  request: DataRequest,
  input: Parameters<typeof findDealsBySpaceIdQuery>[0],
) {
  return findDealsBySpaceIdQuery(input, { db: connectionFor(request) });
}

export function findDealById(
  request: DataRequest,
  input: Parameters<typeof findDealByIdQuery>[0],
) {
  return findDealByIdQuery(input, { db: connectionFor(request) });
}

export function readPipelineConfig(
  request: DataRequest,
  input: Parameters<typeof readPipelineConfigQuery>[0],
) {
  return readPipelineConfigQuery(input, { db: connectionFor(request) });
}

export function createDeal(
  request: DataRequest,
  input: Parameters<typeof createDealMutation>[0],
) {
  return createDealMutation(input, { db: connectionFor(request) });
}

export function updateDealById(
  request: DataRequest,
  input: Parameters<typeof updateDealByIdMutation>[0],
) {
  return updateDealByIdMutation(input, { db: connectionFor(request) });
}

export function deleteDealById(
  request: DataRequest,
  input: Parameters<typeof deleteDealByIdMutation>[0],
) {
  return deleteDealByIdMutation(input, { db: connectionFor(request) });
}

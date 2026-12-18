import 'server-only';

import { z } from 'zod';

import type { ReadCtx } from '../../data-access/types';
import { readPipelineConfig } from '../../data-access/pipeline';
import { failure, type Failure } from '../../access/failure';
import { firstFieldError } from '../pipeline-fields';
import { stageList, trackList } from '../pipeline-present';
import {
  requirePipelineSpace,
  type PipelineAccessDeps,
} from '../pipeline-access';

const getSchema = z
  .object({
    spaceSlug: z.string().trim().min(1).max(120),
  })
  .strict();

export type GetPipelineConfigInput = z.input<typeof getSchema>;

export type PipelineConfigDetail = {
  spaceSlug: string;
  pageTitle: string;
  itemSingular: string;
  itemPlural: string;
  regions: string[];
  defaultRegion: string;
  tracks: { slug: string; name: string; position: number }[];
  stages: {
    slug: string;
    name: string;
    position: number;
    terminal: 'won' | 'lost' | null;
  }[];
  probabilities: Record<string, Record<string, number>>;
};

export type GetPipelineConfigDeps = PipelineAccessDeps;

/**
 * Feature function "get Pipeline config": tracks, stages, regions and default success rates
 * for a space. Pipeline must be on; the caller must be a member or a delegate.
 */
export async function getPipelineConfig(
  input: GetPipelineConfigInput,
  ctx: ReadCtx,
  deps: GetPipelineConfigDeps = {},
): Promise<{ ok: true; data: PipelineConfigDetail } | Failure> {
  const parsed = getSchema.safeParse(input);
  if (!parsed.success) {
    return failure('invalid_input', 'The space slug is required.', {
      field: firstFieldError(parsed.error),
    });
  }
  const loaded = await requirePipelineSpace(ctx, parsed.data.spaceSlug, deps);
  if (!loaded.ok) return loaded;
  const { space } = loaded;
  const config = await readPipelineConfig(ctx, { spaceId: space.id });
  return {
    ok: true,
    data: {
      spaceSlug: space.slug,
      pageTitle: config.pageTitle,
      itemSingular: config.itemSingular,
      itemPlural: config.itemPlural,
      regions: config.regions,
      defaultRegion: config.defaultRegion,
      tracks: trackList(config.tracks),
      stages: stageList(config.stages),
      probabilities: config.probabilities,
    },
  };
}

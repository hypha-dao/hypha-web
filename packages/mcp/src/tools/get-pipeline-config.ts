import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  pipelineConfigSchema,
  presentPipelineConfig,
} from '../presentation/pipeline';
import { runTool } from './run-tool';
import { pipelineFailureText } from './write-errors';

const P = TOOLS.hypha_get_pipeline_config.params;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

export const getPipelineConfigInput = z.object({
  spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
});

export function registerGetPipelineConfig(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_get_pipeline_config',
    {
      title: TOOLS.hypha_get_pipeline_config.title,
      description: TOOLS.hypha_get_pipeline_config.description,
      inputSchema: getPipelineConfigInput,
      outputSchema: pipelineConfigSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_get_pipeline_config', async (caller) => {
        const r = await deps.features.getPipelineConfig(
          { spaceSlug: args.spaceSlug },
          caller,
        );
        if (!r.ok) {
          return { ok: false, text: pipelineFailureText(r), outcome: r.code };
        }
        return {
          ok: true,
          itemCount: 1,
          result: presentPipelineConfig(
            r.data,
            deps.pipelineUrl(r.data.spaceSlug),
          ),
        };
      }),
  );
}

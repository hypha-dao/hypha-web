import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import {
  presentSignalDetail,
  signalDetailSchema,
} from '../presentation/signals';
import { failureText, runTool } from './run-tool';

const P = TOOLS.hypha_get_signal.params;

export const getSignalInput = z.object({
  spaceSlug: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
    .describe(P.spaceSlug),
  signalSlug: z
    .string()
    .min(1)
    .max(255)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
    .describe(P.signalSlug),
});

export function registerGetSignal(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_get_signal',
    {
      title: TOOLS.hypha_get_signal.title,
      description: TOOLS.hypha_get_signal.description,
      inputSchema: getSignalInput,
      outputSchema: signalDetailSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (args) =>
      runTool(deps, 'hypha_get_signal', async (caller) => {
        const r = await deps.features.getSignal(
          { spaceSlug: args.spaceSlug, signalSlug: args.signalSlug },
          caller,
        );
        if (!r.ok) {
          return { ok: false, text: failureText(r), outcome: r.code };
        }
        return {
          ok: true,
          itemCount: 1,
          result: presentSignalDetail(r.data, {
            url: deps.signalUrl(args.spaceSlug, r.data.slug),
          }),
        };
      }),
  );
}

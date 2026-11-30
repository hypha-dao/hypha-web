import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { SIGNAL_TEXT_CAPS } from '../presentation/signals';
import { userText } from '../presentation/user-text';
import { sanitiseUserText } from '../sanitiser';
import { CREATE_SIGNAL_TYPES } from './create-signal';
import { runTool } from './run-tool';
import { writeFailureText } from './write-errors';

const T = TOOLS.hypha_update_signal;
const P = T.params;

const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** Only the fields an AI client may change; the same limits as the feature function. */
export const updateSignalInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    signalSlug: z.string().min(1).max(255).regex(SLUG).describe(P.signalSlug),
    title: z.string().trim().min(1).max(50).optional().describe(P.title),
    description: z
      .string()
      .trim()
      .min(1)
      .max(4000)
      .optional()
      .describe(P.description),
    tags: z
      .array(z.string().trim().min(1).max(40))
      .max(10)
      .optional()
      .describe(P.tags),
    type: z.enum(CREATE_SIGNAL_TYPES).optional().describe(P.type),
    board: z.string().min(1).max(120).regex(SLUG).optional().describe(P.board),
    archived: z.boolean().optional().describe(P.archived),
  })
  // Any other field (status, priority, ...) is refused, not silently dropped.
  .strict();

export const updateSignalOutput = z.object({
  slug: z.string(),
  url: z.string(),
  spaceSlug: z.string(),
  changed: z
    .array(
      z.enum(['title', 'description', 'tags', 'type', 'board', 'archived']),
    )
    .describe(T.fields.changed),
  type: z.string(),
  tags: z.array(z.string()),
  board: z.string().nullable(),
  archived: z.boolean(),
  updatedAt: z.string().nullable().describe(T.fields.updatedAt),
  userText: z.object({
    title: z.string().nullable(),
    description: z.string().nullable(),
    truncated: z.array(z.enum(['title', 'description'])),
  }),
});

export function registerUpdateSignal(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_update_signal',
    {
      title: T.title,
      description: T.description,
      inputSchema: updateSignalInput,
      outputSchema: updateSignalOutput,
      annotations: {
        readOnlyHint: false,
        // Archiving is undone with `archived: false`; nothing is deleted.
        destructiveHint: false,
        // The same fields again change nothing (`changed: []`).
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(
        deps,
        'hypha_update_signal',
        async (caller) => {
          const r = await deps.features.updateSignal(
            {
              spaceSlug: args.spaceSlug,
              signalSlug: args.signalSlug,
              title: args.title,
              description: args.description,
              tags: args.tags,
              type: args.type,
              board: args.board,
              archived: args.archived,
            },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: writeFailureText(r, ERRORS.updateRateLimited),
              outcome: r.code,
            };
          }
          const s = r.data;
          return {
            ok: true,
            audit: {
              action: 'update',
              spaceId: s.spaceId,
              signalId: s.id,
              fields: s.changed,
              changed: s.changed.length > 0,
            },
            result: {
              slug: s.slug,
              url: deps.signalUrl(s.spaceSlug, s.slug),
              spaceSlug: s.spaceSlug,
              changed: s.changed,
              type: s.type,
              tags: s.tags.map(
                (tag) => sanitiseUserText(tag, SIGNAL_TEXT_CAPS.tag).text,
              ),
              board:
                s.board === null
                  ? null
                  : sanitiseUserText(s.board, SIGNAL_TEXT_CAPS.slugLike).text,
              archived: s.archived,
              updatedAt: s.updatedAt,
              userText: userText<'title' | 'description'>({
                title: { value: s.title, max: SIGNAL_TEXT_CAPS.title },
                description: {
                  value: s.description,
                  max: SIGNAL_TEXT_CAPS.descriptionFull,
                  atWordBoundary: true,
                },
              }),
            },
          };
        },
        { write: true, timeoutText: ERRORS.updateTimeout },
      ),
  );
}

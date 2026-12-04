import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import type { CoherenceOverviewType } from '@hypha-platform/core/server';
import { TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { originSchema, presentOrigin } from '../presentation/origin';
import { SIGNAL_TEXT_CAPS } from '../presentation/signals';
import { userText } from '../presentation/user-text';
import { sanitiseUserText } from '../sanitiser';
import { runTool } from './run-tool';
import { upvotesSchema } from './vote-signal';
import { writeFailureText } from './write-errors';

const T = TOOLS.hypha_create_signal;
const P = T.params;

/**
 * The types a signal can be created with or changed to: the ones the app offers when creating a
 * signal (#2811). Mirrored here because this package takes `core` only as types; the checks below
 * fail to compile if this list and core's ever differ.
 */
export const CREATE_SIGNAL_TYPES = [
  'Need',
  'Resource',
  'Opportunity',
  'Risk',
  'Tension',
  'Insight',
] as const satisfies readonly CoherenceOverviewType[];
type Exhaustive<T extends never> = T;
export type _CreateSignalTypesCoverCore = Exhaustive<
  Exclude<CoherenceOverviewType, (typeof CREATE_SIGNAL_TYPES)[number]>
>;

/** Same limits as the feature function (the app's title and description limits, fewer tags). */
export const createSignalInput = z.object({
  spaceSlug: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
    .describe(P.spaceSlug),
  type: z.enum(CREATE_SIGNAL_TYPES).describe(P.type),
  title: z.string().trim().min(1).max(50).describe(P.title),
  description: z.string().trim().min(1).max(4000).describe(P.description),
  tags: z
    .array(z.string().trim().min(1).max(40))
    .max(10)
    .optional()
    .describe(P.tags),
  board: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
    .optional()
    .describe(P.board),
  initialVote: z
    .object({ share: z.number().int().min(1).max(100) })
    .optional()
    .describe(P.initialVote),
  mention: z
    .array(
      z
        .string()
        .min(1)
        .max(120)
        // A profile slug is the nickname lowercased, with no character rule of its own: any text
        // without whitespace or control characters. The space roster is the real check.
        .regex(/^[^\s\p{C}]+$/u),
    )
    .max(10)
    .optional()
    .describe(P.mention),
});

export const createSignalOutput = z.object({
  slug: z.string(),
  url: z.string(),
  spaceSlug: z.string(),
  type: z.string(),
  tags: z.array(z.string()),
  createdAt: z.string(),
  duplicate: z.boolean().describe(T.fields.duplicate),
  origin: originSchema.describe(T.fields.origin),
  board: z.string().nullable().describe(T.fields.board),
  discussion: z.enum(['ready', 'not_ready']).describe(T.fields.discussion),
  participant: z.boolean().describe(T.fields.participant),
  mentioned: z.array(z.string()).optional().describe(T.fields.mentioned),
  notMentioned: z
    .array(
      z.object({
        name: z.string(),
        reason: z.enum([
          'no_chat_account',
          'not_added',
          'pending',
          'discussion_not_ready',
          'not_connected',
          'already_created',
        ]),
      }),
    )
    .optional()
    .describe(T.fields.notMentioned),
  initialVote: z
    .object({
      outcome: z.string(),
      share: z.number().nullable().optional(),
      upvotes: upvotesSchema.nullable().optional(),
    })
    .optional()
    .describe(T.fields.initialVote),
  userText: z.object({
    title: z.string().nullable(),
    description: z.string().nullable(),
    truncated: z.array(z.enum(['title', 'description'])),
  }),
});

export function registerCreateSignal(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_create_signal',
    {
      title: T.title,
      description: T.description,
      inputSchema: createSignalInput,
      outputSchema: createSignalOutput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        // Same arguments within the duplicate window return the same signal, but not after it.
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(
        deps,
        'hypha_create_signal',
        async (caller) => {
          const r = await deps.features.createSignal(
            {
              spaceSlug: args.spaceSlug,
              type: args.type,
              title: args.title,
              description: args.description,
              tags: args.tags,
              board: args.board,
              initialVote: args.initialVote,
              mention: args.mention,
            },
            caller,
          );
          if (!r.ok) {
            return { ok: false, text: writeFailureText(r), outcome: r.code };
          }
          const s = r.data;
          return {
            ok: true,
            audit: {
              action: 'create',
              spaceId: s.spaceId,
              signalId: s.id,
              duplicate: s.duplicate,
              discussionStarted: s.discussionStarted,
              ...(s.mention
                ? {
                    mentioned: s.mention.mentioned.length,
                    notMentioned: s.mention.notMentioned.length,
                  }
                : {}),
            },
            result: {
              slug: s.slug,
              url: deps.signalUrl(s.spaceSlug, s.slug),
              spaceSlug: s.spaceSlug,
              type: s.type,
              tags: s.tags.map(
                (tag) => sanitiseUserText(tag, SIGNAL_TEXT_CAPS.tag).text,
              ),
              createdAt: s.createdAt,
              duplicate: s.duplicate,
              origin: presentOrigin(s.origin),
              board:
                s.board === null
                  ? null
                  : sanitiseUserText(s.board, SIGNAL_TEXT_CAPS.slugLike).text,
              discussion: s.discussion,
              participant: s.participant,
              ...(s.mention
                ? {
                    mentioned: s.mention.mentioned.map(
                      (n) => sanitiseUserText(n, SIGNAL_TEXT_CAPS.title).text,
                    ),
                    notMentioned: s.mention.notMentioned.map((n) => ({
                      name: sanitiseUserText(n.name, SIGNAL_TEXT_CAPS.title)
                        .text,
                      reason: n.reason,
                    })),
                  }
                : {}),
              ...(s.initialVote ? { initialVote: s.initialVote } : {}),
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
        { write: true },
      ),
  );
}

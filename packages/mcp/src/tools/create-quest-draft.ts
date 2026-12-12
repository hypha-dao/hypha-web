import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { runTool } from './run-tool';
import { questWriteFailureText } from './write-errors';

const T = TOOLS.hypha_create_quest_draft;
const P = T.params;

const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** The app's board slug rule, which the draft's `domain` also holds. */
const BOARD_SLUG = /^[a-z0-9_]+$/;
/** The app keeps each side of the scope as one bullet list of at most 20,000 characters. */
const SCOPE_TEXT_LIMIT = 20_000;
const scopeList = z
  .array(z.string().trim().min(1).max(1000))
  .max(50)
  .refine(
    (items) =>
      items.map((item) => `- ${item}`).join('\n').length <= SCOPE_TEXT_LIMIT,
  );

/** The same limits as the feature function (the app's own field limits). No people. */
export const createQuestDraftInput = z
  .object({
    spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
    title: z.string().trim().min(1).max(200).describe(P.title),
    goal: z.string().trim().min(1).max(20_000).describe(P.goal),
    scopeIn: scopeList.optional().describe(P.scopeIn),
    scopeOut: scopeList.optional().describe(P.scopeOut),
    successCriteria: z
      .string()
      .trim()
      .max(20_000)
      .optional()
      .describe(P.successCriteria),
    milestones: z
      .array(
        z
          .object({
            name: z.string().trim().min(1).max(160),
            description: z.string().trim().max(10_000).optional(),
            dueDate: z.string().trim().regex(ISO_DATE).optional(),
          })
          .strict(),
      )
      .max(30)
      .optional()
      .describe(P.milestones),
    rewards: z
      .array(
        z
          .object({
            amount: z
              .string()
              .trim()
              .max(40)
              .regex(/^\d+(\.\d+)?$/),
            token: z
              .string()
              .trim()
              .min(1)
              .max(40)
              .regex(/^[A-Za-z0-9._$-]+$/),
          })
          .strict(),
      )
      .max(12)
      .optional()
      .describe(P.rewards),
    targetDate: z
      .string()
      .trim()
      .regex(ISO_DATE)
      .optional()
      .describe(P.targetDate),
    board: z
      .string()
      .min(1)
      .max(64)
      .regex(BOARD_SLUG)
      .optional()
      .describe(P.board),
  })
  .strict();

/** The draft's id and its page; nothing of the content is echoed back. */
export const createQuestDraftOutput = z.object({
  id: z.number().describe(T.fields.id),
  url: z.string().describe(T.fields.url),
  spaceSlug: z.string(),
  duplicate: z.boolean().describe(T.fields.duplicate),
});

export function registerCreateQuestDraft(
  server: McpServer,
  deps: McpDeps,
): void {
  server.registerTool(
    'hypha_create_quest_draft',
    {
      title: T.title,
      description: T.description,
      inputSchema: createQuestDraftInput,
      outputSchema: createQuestDraftOutput,
      annotations: {
        readOnlyHint: false,
        // It adds a space-visible draft; nothing existing is changed or removed.
        destructiveHint: false,
        // The same arguments within the duplicate window return the same draft, but not after it.
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(
        deps,
        'hypha_create_quest_draft',
        async (caller) => {
          const r = await deps.features.createQuestDraft(
            {
              spaceSlug: args.spaceSlug,
              title: args.title,
              goal: args.goal,
              scopeIn: args.scopeIn,
              scopeOut: args.scopeOut,
              successCriteria: args.successCriteria,
              milestones: args.milestones,
              rewards: args.rewards,
              targetDate: args.targetDate,
              board: args.board,
            },
            caller,
          );
          if (!r.ok) {
            return {
              ok: false,
              text: questWriteFailureText(r, 'draft'),
              outcome: r.code,
            };
          }
          const d = r.data;
          return {
            ok: true,
            audit: {
              action: 'draft',
              spaceId: d.spaceId,
              draftId: d.id,
              duplicate: d.duplicate,
            },
            result: {
              id: d.id,
              url: deps.questDraftUrl(d.spaceSlug, d.id),
              spaceSlug: d.spaceSlug,
              duplicate: d.duplicate,
            },
          };
        },
        { write: true, timeoutText: ERRORS.questDraftTimeout },
      ),
  );
}

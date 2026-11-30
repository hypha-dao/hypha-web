import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/server';
import { ERRORS, TOOLS } from '../descriptions';
import type { McpDeps } from '../deps';
import { runTool } from './run-tool';
import { writeFailureText } from './write-errors';

const T = TOOLS.hypha_vote_signal;
const P = T.params;

const SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** Same limits as the feature function: one space, at most 20 votes, each signal once. */
export const voteSignalInput = z.object({
  spaceSlug: z.string().min(1).max(120).regex(SLUG).describe(P.spaceSlug),
  votes: z
    .array(
      z.object({
        signalSlug: z
          .string()
          .min(1)
          .max(255)
          .regex(SLUG)
          .describe(P.signalSlug),
        vote: z.enum(['up', 'down', 'remove']).describe(P.vote),
        share: z.number().int().min(1).max(100).optional().describe(P.share),
      }),
    )
    .min(1)
    .max(20)
    .describe(P.votes),
});

/** A signal's vote totals; the same shape as `upvotes` in the signal reads. */
export const upvotesSchema = z.object({
  upCount: z.number(),
  downCount: z.number(),
  netVoterCount: z.number(),
  totalVotingPower: z.string(),
  votingPowerDecimals: z.number(),
});

export const voteSignalOutput = z.object({
  spaceSlug: z.string(),
  votingMode: z
    .enum(['one-member-one-vote', 'token'])
    .nullable()
    .describe(T.fields.votingMode),
  items: z
    .array(
      z.object({
        signalSlug: z.string(),
        url: z.string().nullable(),
        outcome: z.enum([
          'ok',
          'not_found',
          'archived',
          'no_voting_power',
          'rate_limited',
          'failed',
          'voting_power_unavailable',
        ]),
        changed: z.boolean().describe(T.fields.changed),
        vote: z.enum(['up', 'down', 'unknown']).nullable(),
        share: z.number().nullable().describe(T.fields.share),
        upvotes: upvotesSchema.nullable(),
      }),
    )
    .describe(T.fields.items),
  counts: z
    .object({ ok: z.number(), unchanged: z.number(), failed: z.number() })
    .describe(T.fields.counts),
});

export function registerVoteSignal(server: McpServer, deps: McpDeps): void {
  server.registerTool(
    'hypha_vote_signal',
    {
      title: T.title,
      description: T.description,
      inputSchema: voteSignalInput,
      outputSchema: voteSignalOutput,
      annotations: {
        readOnlyHint: false,
        // A vote can be changed or taken back at any time.
        destructiveHint: false,
        // Not idempotent: the same share again writes a new amount when the user's voting power
        // changed. An unchanged vote is still a no-op (`changed: false`).
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    (args) =>
      runTool(
        deps,
        'hypha_vote_signal',
        async (caller) => {
          const r = await deps.features.voteSignals(
            { spaceSlug: args.spaceSlug, votes: args.votes },
            caller,
          );
          if (!r.ok) {
            return { ok: false, text: writeFailureText(r), outcome: r.code };
          }
          const d = r.data;
          const asked = new Map(args.votes.map((v) => [v.signalSlug, v.vote]));
          return {
            ok: true,
            itemCount: d.items.length,
            itemAudits: d.items.map((item) => ({
              outcome: item.outcome,
              audit: {
                action: 'vote' as const,
                spaceId: d.spaceId,
                ...(item.signalId !== null ? { signalId: item.signalId } : {}),
                vote: asked.get(item.signalSlug),
                changed: item.changed,
              },
            })),
            result: {
              spaceSlug: d.spaceSlug,
              votingMode: d.votingMode,
              items: d.items.map((item) => ({
                signalSlug: item.signalSlug,
                // A link only to a signal that exists in this space.
                url:
                  item.signalId !== null
                    ? deps.signalUrl(d.spaceSlug, item.signalSlug)
                    : null,
                outcome: item.outcome,
                changed: item.changed,
                vote: item.vote,
                share: item.share,
                upvotes: item.upvotes,
              })),
              counts: d.counts,
            },
          };
        },
        { write: true, timeoutText: ERRORS.voteTimeout },
      ),
  );
}

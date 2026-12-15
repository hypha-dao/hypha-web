import type { Failure } from '@hypha-platform/core/server';
import { ERRORS } from '../descriptions';
import type { McpDeps, UserCaller } from '../deps';

export type ToolResult = {
  [key: string]: unknown;
  content: { type: 'text'; text: string }[];
  structuredContent?: { [key: string]: unknown };
  isError?: boolean;
};

export const DEFAULT_DEADLINE_MS = 20_000;

const toolError = (text: string): ToolResult => ({
  isError: true,
  content: [{ type: 'text', text }],
});

/** A structured result with a text copy of the same data, for hosts that ignore structured output. */
export const toolOk = (data: { [key: string]: unknown }): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(data) }],
  structuredContent: data,
});

/** Maps a feature function's neutral failure to the text an assistant sees (R15). */
export function failureText(failure: Failure): string {
  switch (failure.code) {
    case 'access_check_failed':
    case 'chain_read_failed':
      return ERRORS.unavailable;
    case 'no_profile':
      return ERRORS.noProfile;
    default:
      // unknown, not visible, forbidden, unauthenticated: one answer, so existence never leaks
      return ERRORS.notFound;
  }
}

class DeadlineError extends Error {}

/** Ids of what a write touched, for its audit line. Never content. */
export type WriteAudit = {
  spaceId?: number;
  signalId?: number;
  /** The quest an update was posted on (#2610 batch 4b). */
  questId?: number;
  /** The quest task a write created or changed. */
  taskId?: number;
  /** The quest draft written (#2610 batch 4b). */
  draftId?: number;
  duplicate?: boolean;
  /** Which write: a fixed word. */
  action?:
    | 'create'
    | 'update'
    | 'vote'
    | 'comment'
    | 'draft'
    | 'post'
    | 'delete';
  /** The vote asked for (fixed words). */
  vote?: 'up' | 'down' | 'remove';
  /** Names of the fields an update changed (fixed names, never their values). */
  fields?: string[];
  /** Whether the write changed anything. */
  changed?: boolean;
  /** True when the write started the signal's discussion (created its room). */
  discussionStarted?: boolean;
  /** People a create or comment tagged, and people it could not (counts only, never names). */
  mentioned?: number;
  notMentioned?: number;
  /** Why a comment was refused: a fixed word (see `log.ts`), never an id. */
  reason?: string;
};

/** One audit line per item of a list write, each with the item's own outcome. */
export type ItemAudit = { outcome: string; audit: WriteAudit };

/**
 * The one wrapper every tool goes through: refuses callers that could not be resolved, applies
 * the per-tool deadline, turns expected failures into tool errors and unexpected exceptions
 * into a generic one (never raw text), and writes exactly one allow-listed log line. A write
 * tool (`options.write`) gets the audit form of that line (`mcp.write`, ids only), whatever the
 * outcome.
 */
export async function runTool(
  deps: McpDeps,
  tool: string,
  run: (caller: UserCaller) => Promise<
    | {
        ok: true;
        result: { [key: string]: unknown };
        itemCount?: number;
        audit?: WriteAudit;
        /** A list write: one `mcp.write` line per item instead of one for the call. */
        itemAudits?: ItemAudit[];
      }
    | {
        ok: false;
        text: string;
        outcome: string;
        /** What a failed write still did. */
        audit?: WriteAudit;
      }
  >,
  options: {
    write?: boolean;
    /** The text when a write outlives the deadline (its outcome is unknown). */
    timeoutText?: string;
  } = {},
): Promise<ToolResult> {
  const now = deps.now ?? Date.now;
  const started = now();
  const personId =
    deps.access.kind === 'caller'
      ? deps.access.caller.person.id
      : deps.access.audit?.personId;
  const channelId =
    deps.access.kind === 'caller'
      ? deps.access.channel?.id
      : deps.access.audit?.channelId;
  const finish = (outcome: string, itemCount?: number, audit?: WriteAudit) =>
    deps.log({
      tool,
      outcome,
      durationMs: now() - started,
      clientId: deps.clientId ?? null,
      itemCount,
      // A write always gets its audit line, refused and failed calls included.
      ...(options.write
        ? {
            write: {
              ...(channelId !== undefined ? { channelId } : {}),
              ...(personId !== undefined ? { personId } : {}),
              ...(audit ?? {}),
            },
          }
        : {}),
    });

  if (deps.access.kind === 'refused') {
    finish(deps.access.refusal.code);
    return toolError(deps.access.refusal.message);
  }
  const caller = deps.access.caller;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const work = run(caller);
  try {
    const out = await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new DeadlineError()),
          deps.deadlineMs ?? DEFAULT_DEADLINE_MS,
        );
      }),
    ]);
    if (!out.ok) {
      finish(out.outcome, undefined, out.audit);
      return toolError(out.text);
    }
    if (out.itemAudits && options.write) {
      for (const item of out.itemAudits) {
        finish(item.outcome, out.itemCount, item.audit);
      }
    } else {
      finish('ok', out.itemCount, out.audit);
    }
    return toolOk(out.result);
  } catch (error) {
    if (error instanceof DeadlineError) {
      finish('timeout');
      if (!options.write) return toolError(ERRORS.timeout);
      // The deadline does not cancel the work: a write can still commit. Keep watching it and
      // record how it ended, with its ids, in a second audit line (best effort; `keepAlive` keeps
      // the platform from freezing the function first). The model is told the outcome is unknown.
      const late = work.then(
        (out) => {
          if (!out.ok) {
            return finish(`late_${out.outcome}`, undefined, out.audit);
          }
          if (out.itemAudits) {
            for (const item of out.itemAudits) {
              finish(`late_${item.outcome}`, out.itemCount, item.audit);
            }
            return;
          }
          finish('late_ok', out.itemCount, out.audit);
        },
        () => finish('late_error'),
      );
      deps.keepAlive?.(late);
      return toolError(options.timeoutText ?? ERRORS.writeTimeout);
    }
    // Raw error text can carry data; the operator gets the outcome, the model a generic line.
    finish('error');
    return toolError(ERRORS.internal);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

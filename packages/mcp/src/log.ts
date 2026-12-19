import type { DiscussionReason } from '@hypha-platform/core/server';
import type { ToolCallLog } from './deps';

/**
 * Builds the one structured log line per tool call from an ALLOW-LIST of fields (E9, E33).
 * Anything not listed here, however it got into the input, never reaches the log: no tokens,
 * no arguments, no free text, no results. Values are limited to short primitives.
 */
const ALLOWED = [
  'tool',
  'outcome',
  'durationMs',
  'clientId',
  'itemCount',
] as const;

/** Extra fields of the audit line of a write (`mcp.write`): ids and a flag, never content. */
const WRITE_ALLOWED = [
  'personId',
  'spaceId',
  'signalId',
  'questId',
  'taskId',
  'draftId',
  'sectionId',
  'dealId',
  'duplicate',
  'changed',
  'discussionStarted',
  'mentioned',
  'notMentioned',
] as const;

/**
 * Every `DiscussionReason` of core. A `Record` over the union, so a reason added in core fails
 * the type check here until it is listed (and would otherwise be dropped from the audit line).
 */
const DISCUSSION_REASONS: Record<DiscussionReason, true> = {
  no_account: true,
  wrong_environment: true,
  environment_unknown: true,
  token_unreadable: true,
  session_failed: true,
  identity_mismatch: true,
  room_not_bound: true,
  room_not_signal: true,
  room_not_context: true,
  bot_not_in_room: true,
  removed: true,
  join_failed: true,
  send_refused: true,
  send_unknown: true,
  not_started: true,
  members_only: true,
};

const CHANNEL_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Fixed words a write line may carry; anything else is dropped. */
const WRITE_WORDS = {
  action: new Set([
    'create',
    'update',
    'vote',
    'comment',
    'draft',
    'post',
    'delete',
  ]),
  // Why a discussion write was refused (the `DiscussionReason` list of core).
  reason: new Set(Object.keys(DISCUSSION_REASONS)),
  vote: new Set(['up', 'down', 'remove']),
} as const;

/** Field names an update line may list; never values. */
const AUDIT_FIELDS = new Set([
  'title',
  'description',
  'tags',
  'type',
  'board',
  'archived',
  'status',
  'milestone',
  'assignees',
  'checklist',
  'goal',
  'scopeIn',
  'scopeOut',
  'successCriteria',
  'rewards',
  'targetDate',
  'lead',
  'health',
  'milestones',
  'members',
  'deliverables',
  'settings',
  'markdown',
  'pendingChange',
  'track',
  'stage',
  'priority',
  'value',
  'currency',
  'country',
  'region',
  'contacts',
  'contactPerson',
  'teamMembers',
  'accountManager',
  'owner',
  'successRate',
  'nextAction',
  'nextActionDate',
  'notes',
  'blocked',
  'blockerReason',
  'submissionDeadline',
  'linkedinUrl',
  'contactUrl',
  'fundingRateSme',
  'maxProjectSize',
  'expectedPartners',
  'isConsortiumLead',
  'eligibleCountries',
  'callReference',
  'programme',
  'eligibilityNotes',
]);

const MAX_STRING = 200;

export function buildToolLogLine(
  entry: ToolCallLog,
): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {
    event: entry.write ? 'mcp.write' : 'mcp.tool_call',
  };
  const source = entry as unknown as Record<string, unknown>;
  for (const key of ALLOWED) {
    const value = source[key];
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    else if (typeof value === 'string') out[key] = value.slice(0, MAX_STRING);
    else if (value === null && key === 'clientId') out[key] = null;
  }
  if (entry.write) {
    const write = entry.write as unknown as Record<string, unknown>;
    for (const key of WRITE_ALLOWED) {
      const value = write[key];
      if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
      else if (typeof value === 'boolean') out[key] = value;
    }
    // The channel the person id belongs to: a uuid, never free text.
    if (typeof write.channelId === 'string' && CHANNEL_ID.test(write.channelId))
      out.channelId = write.channelId;
    for (const [key, words] of Object.entries(WRITE_WORDS)) {
      const value = write[key];
      if (typeof value === 'string' && words.has(value)) out[key] = value;
    }
    if (Array.isArray(write.fields)) {
      const fields = write.fields.filter(
        (f): f is string => typeof f === 'string' && AUDIT_FIELDS.has(f),
      );
      out.fields = fields.join(',');
    }
  }
  return out;
}

export function consoleLogger(entry: ToolCallLog): void {
  console.info(JSON.stringify(buildToolLogLine(entry)));
}

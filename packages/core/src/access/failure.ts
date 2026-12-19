/**
 * Expected failures of a feature function (R15): returned, never thrown. The code is
 * neutral; each channel maps it to its own presentation (an HTTP status for the API, a
 * tool error for the MCP). `message` is plain, safe English; never raw exception text.
 */
export type FailureCode =
  /** Needs a verified user and the caller is a guest. */
  | 'unauthenticated'
  /** A user, but the identity cannot be established (no wallet address). */
  | 'invalid_identity'
  /** The caller has no profile (MCP: a clear tool error). */
  | 'no_profile'
  /** Visible to some, not to this caller. */
  | 'forbidden'
  /** Unknown, or not visible to this caller; same answer by design. */
  | 'not_found'
  /** An access fact could not be read, so access fails closed. */
  | 'access_check_failed'
  /** A chain read for the answer itself failed. */
  | 'chain_read_failed'
  /** The input of a write was refused; `message` says which rule, never echoing the input. */
  | 'invalid_input'
  /** Too many writes in a short time; `retryAfterSeconds` says when to try again. */
  | 'rate_limited'
  /** A change only the item's creator may make; `message` names the field. */
  | 'creator_only'
  /** The item is archived and the change needs it unarchived first. */
  | 'archived'
  /** The item changed between the check and the write; nothing was written. */
  | 'conflict'
  /** A signal's discussion cannot be reached; `field` is the reason (a fixed word). */
  | 'discussion_unavailable'
  /** A cap on how many items a person may hold was reached (for example quest drafts). */
  | 'limit_reached'
  /** Needs something private to the person, in a space they did not choose for this client. */
  | 'not_chosen'
  /** The item is not open for this change in its current state (a quest that is not active). */
  | 'not_active';

/**
 * Why a discussion could not be reached or written, a fixed list for the operator's audit line
 * (`mcp.write` `reason`). Never shown to a client as a code and never carries an id; the person
 * sees the text of `discussion_unavailable`'s `field`, plus a cause-specific one for a chat that
 * is not connected.
 */
export type DiscussionReason =
  | 'no_account'
  | 'wrong_environment'
  | 'environment_unknown'
  | 'token_unreadable'
  | 'session_failed'
  | 'identity_mismatch'
  | 'room_not_bound'
  | 'room_not_signal'
  | 'room_not_context'
  | 'bot_not_in_room'
  | 'removed'
  | 'join_failed'
  | 'send_refused'
  | 'send_unknown'
  | 'not_started'
  | 'members_only';

export type Failure = {
  ok: false;
  code: FailureCode;
  message?: string;
  /** Set with `rate_limited` only. */
  retryAfterSeconds?: number;
  /** The input field a write refusal is about (a fixed name), so a channel can pick its text. */
  field?: string;
  /** For the audit line only (a fixed word): the finer cause behind `field`. Not shown to a client. */
  reason?: DiscussionReason;
};

export const failure = (
  code: FailureCode,
  message?: string,
  extra: {
    retryAfterSeconds?: number;
    field?: string;
    reason?: DiscussionReason;
  } = {},
): Failure => ({
  ok: false,
  code,
  ...(message ? { message } : {}),
  ...(extra.field !== undefined ? { field: extra.field } : {}),
  ...(extra.reason !== undefined ? { reason: extra.reason } : {}),
  ...(extra.retryAfterSeconds !== undefined
    ? { retryAfterSeconds: extra.retryAfterSeconds }
    : {}),
});

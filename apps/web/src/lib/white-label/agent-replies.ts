import { WL_AGENT_REPLIES_HEADER, WL_SPACE_HEADER } from './constants';

/**
 * AI agent replies on white-label hosts (#2670). Each reply is a paid model
 * call, so they are off unless the host's client turns them on
 * (`agentReplies: true` in its host configuration). Middleware passes that
 * value on as `WL_AGENT_REPLIES_HEADER` (inbound copies are dropped).
 *
 * `WHITE_LABEL_AGENT_REPLIES=off` turns them off on every host at once,
 * whatever the clients say (a kill switch). Unset or any other value leaves
 * each client's setting in charge. Read at request time; the main app never
 * reads it.
 */
export const AGENT_REPLIES_KILL_ENV = 'WHITE_LABEL_AGENT_REPLIES';

export function isAgentRepliesKilled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env[AGENT_REPLIES_KILL_ENV]?.trim().toLowerCase() === 'off';
}

type HeaderReader = { get(name: string): string | null };

/** Whether this request came through a white-label delivery. */
export function isWhiteLabelRequest(headers: HeaderReader): boolean {
  return Boolean(headers.get(WL_SPACE_HEADER));
}

/**
 * Whether a white-label request may get agent replies: the host's client
 * turned them on and the kill switch is not set.
 */
export function isHostAgentRepliesOn(
  headers: HeaderReader,
  env: Record<string, string | undefined> = process.env,
): boolean {
  return (
    headers.get(WL_AGENT_REPLIES_HEADER) === 'on' && !isAgentRepliesKilled(env)
  );
}

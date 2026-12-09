/**
 * Switch for the quest draft helper (an LLM call) on white-label hosts.
 *
 * `WHITE_LABEL_QUEST_HELPER=on` turns it on for every host; unset, or anything
 * else, leaves it off (chat is not available on a host yet, and the helper's
 * inline chat needs the main app's shell). Read at request time (never at
 * build), so changing the value needs a restart or redeploy of the
 * environment, not a code change or a rebuild. The main app never reads it.
 */
export const QUEST_HELPER_ENV = 'WHITE_LABEL_QUEST_HELPER';

export function isQuestHelperOn(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env[QUEST_HELPER_ENV]?.trim().toLowerCase() === 'on';
}

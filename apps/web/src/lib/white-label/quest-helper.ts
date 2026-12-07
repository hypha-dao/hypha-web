/**
 * Switch for the quest draft helper (an LLM call) on white-label hosts.
 *
 * `WHITE_LABEL_QUEST_HELPER=off` turns it off on every host; anything else, or
 * unset, leaves it on. Read at request time (never at build), so changing the
 * value needs a restart or redeploy of the environment, not a code change or a
 * rebuild. The main app never reads it.
 */
export const QUEST_HELPER_ENV = 'WHITE_LABEL_QUEST_HELPER';

export function isQuestHelperOn(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env[QUEST_HELPER_ENV]?.trim().toLowerCase() !== 'off';
}

import { extractMentionUserIdsFromPlainBody } from '../../../../core/src/matrix/mentions';

/** Two lookup batches of people, however long the loaded thread is. */
export const TIMELINE_PEOPLE_LIMIT = 80;

export type TimelinePeopleMessage = {
  senderMatrixId?: string | null;
  mentionedUserIds?: readonly string[] | null;
  parts?: ReadonlyArray<{ type: string; text?: unknown }> | null;
  replyTo?: { sourceUserId?: string | null } | null;
};

/**
 * Matrix ids of everyone a loaded timeline shows a name for: who wrote each
 * message, who a reply quotes, and who a message mentions. Newest message
 * first, each id once, up to `limit`.
 *
 * A thread names people from the roster of the space it was opened for. This
 * list is for the ones that roster does not hold (`skip` drops the rest):
 * someone mentioned from outside the space, or everyone when the thread was
 * opened without a space.
 */
export function timelinePeopleMxids(
  messages: readonly TimelinePeopleMessage[],
  options: {
    limit?: number;
    /** True for an id that already has a name; it is not looked up again. */
    skip?: (matrixUserId: string) => boolean;
  } = {},
): string[] {
  const limit = options.limit ?? TIMELINE_PEOPLE_LIMIT;
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (raw: string | null | undefined) => {
    const id = raw?.trim();
    if (!id || !id.startsWith('@') || seen.has(id)) return;
    seen.add(id);
    if (out.length >= limit || options.skip?.(id)) return;
    out.push(id);
  };
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (out.length >= limit) break;
    const message = messages[index];
    if (!message) continue;
    add(message.senderMatrixId);
    add(message.replyTo?.sourceUserId);
    for (const id of message.mentionedUserIds ?? []) add(id);
    for (const part of message.parts ?? []) {
      if (part.type !== 'text' || typeof part.text !== 'string') continue;
      for (const id of extractMentionUserIdsFromPlainBody(part.text)) add(id);
    }
  }
  return out;
}

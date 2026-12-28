import type { MatrixAccountPerson } from '../../data-access/signal-discussions';
import { cleanProfileText } from '../list-members';

export type ChatPerson = {
  /** Full name, else nickname; null when unknown or when it looks like an id. */
  name: string | null;
  /** Profile slug; null when unknown or when it looks like an id. */
  handle: string | null;
  isMe: boolean;
};

export function chatPersonOf(
  account: MatrixAccountPerson | undefined,
  isMe: boolean,
): ChatPerson {
  const full = [account?.name, account?.surname]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(' ');
  return {
    name: cleanProfileText(full) || cleanProfileText(account?.nickname),
    handle: cleanProfileText(account?.slug),
    isMe,
  };
}

export function chatTitle(
  kind: string,
  roomName: string | null,
  people: readonly ChatPerson[],
  labelTitle?: string | null,
): string | null {
  if (kind !== 'dm' && kind !== 'group') {
    return labelTitle?.trim() || roomName?.trim() || null;
  }
  if (kind === 'group') {
    const named = roomName?.trim();
    if (named) return named;
  }
  const others = people.filter((person) => !person.isMe && person.name);
  if (others.length === 0) {
    return kind === 'dm' ? people.find((p) => p.isMe)?.name ?? null : null;
  }
  return others.map((person) => person.name).join(', ');
}

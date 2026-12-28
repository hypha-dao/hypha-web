import type { McpDeps } from '../deps';
import type { ChatPlace } from '@hypha-platform/core/server';

type ChatLink = {
  roomId: string;
  kind: string;
  place: ChatPlace;
};

function withSpaceChat(spaceUrl: string, token: string): string {
  const url = new URL(spaceUrl);
  url.searchParams.set('spaceChat', token);
  return url.toString();
}

function networkUrl(deps: Pick<McpDeps, 'chatUrl'>): string {
  const origin = new URL(deps.chatUrl('!network:hypha')).origin;
  return `${origin}/en/network?spaceChat=network`;
}

/**
 * Link back to this chat in Hypha, matching the Messages inbox opener:
 * Direct stays in Messages; other contexts open the space / item page.
 */
export function messagesChatUrl(
  deps: Pick<
    McpDeps,
    | 'chatUrl'
    | 'spaceUrl'
    | 'signalUrl'
    | 'questUrl'
    | 'proposalUrl'
    | 'compassUrl'
    | 'dealUrl'
    | 'pipelineUrl'
  >,
  chat: ChatLink,
  messageId?: string,
): string {
  if (chat.kind === 'dm' || chat.kind === 'group') {
    return deps.chatUrl(chat.roomId, messageId);
  }
  const space = chat.place.spaceSlug;
  if (chat.kind === 'network') return networkUrl(deps);
  if (chat.kind === 'signal') {
    if (space && chat.place.signalSlug) {
      return deps.signalUrl(space, chat.place.signalSlug);
    }
    return space
      ? withSpaceChat(deps.spaceUrl(space), 'space')
      : deps.chatUrl(chat.roomId, messageId);
  }
  if (chat.kind === 'quest') {
    if (space && chat.place.questSlug) {
      return deps.questUrl(space, chat.place.questSlug);
    }
    return space ? deps.spaceUrl(space) : deps.chatUrl(chat.roomId);
  }
  if (chat.kind === 'proposal') {
    if (space && chat.place.proposalSlug) {
      return deps.proposalUrl(space, chat.place.proposalSlug);
    }
    return space ? deps.spaceUrl(space) : deps.chatUrl(chat.roomId);
  }
  if (chat.kind === 'pipeline') {
    if (space && chat.place.dealId != null) {
      return deps.dealUrl(space, chat.place.dealId);
    }
    return space ? deps.pipelineUrl(space) : deps.chatUrl(chat.roomId);
  }
  if (chat.kind === 'context') {
    if (!space) return deps.chatUrl(chat.roomId);
    return deps.compassUrl(space, chat.place.sectionKey ?? undefined);
  }
  if (chat.kind === 'space') {
    return space
      ? withSpaceChat(deps.spaceUrl(space), 'space')
      : deps.chatUrl(chat.roomId);
  }
  if (chat.kind === 'space-public') {
    return space
      ? withSpaceChat(deps.spaceUrl(space), 'public')
      : deps.chatUrl(chat.roomId);
  }
  const ecosystem = space || chat.place.ecosystemSlug;
  return ecosystem
    ? withSpaceChat(deps.spaceUrl(ecosystem), 'ecosystem')
    : deps.chatUrl(chat.roomId);
}

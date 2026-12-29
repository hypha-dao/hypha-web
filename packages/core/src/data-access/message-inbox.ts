import 'server-only';

import { getMessageInboxContext as getMessageInboxContextQuery } from '../people/server/message-inbox-context';
export type {
  MessageInboxContext,
  MessageInboxContextSectionLabel,
  MessageInboxPipelineLabel,
  MessageInboxProposalLabel,
  MessageInboxQuestLabel,
  MessageInboxSignalLabel,
  MessageInboxSpaceLabel,
} from '../people/server/message-inbox-context';
import { connectionFor } from './connection';
import type { DataRequest } from './types';

/** Names for rooms on the person's Messages list. Read-only: it does not create rooms. */
export function getMessageInboxContext(
  request: DataRequest,
  input: Parameters<typeof getMessageInboxContextQuery>[0],
) {
  return getMessageInboxContextQuery(input, { db: connectionFor(request) });
}

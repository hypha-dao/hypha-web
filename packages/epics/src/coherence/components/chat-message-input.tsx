'use client';

import React from 'react';
import {
  RoomStateEvent,
  type MatrixEvent,
  type RoomMember,
  type RoomState,
} from 'matrix-js-sdk';
import { useJwt, useMatrix } from '@hypha-platform/core/client';
import { Button } from '@hypha-platform/ui';
import { useTranslations } from 'next-intl';
import {
  inviteMatrixAgentIfNeeded,
  requestMatrixAgentReply,
  matrixAgentSkills,
  withMatrixAgentMention,
} from '../../common/human-chat-panel/matrix-agent-mention';
import {
  HumanChatPanelChatBar,
  type ChatMentionCandidate,
} from '../../common/human-chat-panel';
import { matrixMemberDisplayLabel } from '../../common/human-chat-panel/matrix-room-member-display';
import { wireComposerPlainForMatrixSend } from '../../common/human-chat-panel/human-chat-display-mention';
import { useMentionComposerTokens } from '../../common/human-chat-panel/use-mention-composer-tokens';

export const ChatMessageInput = ({
  roomId,
  coherenceSlug,
  coherenceTitle,
  spaceSlug,
}: {
  roomId: string;
  coherenceSlug: string;
  coherenceTitle?: string | null;
  spaceSlug?: string | null;
}) => {
  const t = useTranslations('CoherenceTab');
  const tChat = useTranslations('HumanChatPanel');
  const { client, sendMessage: sendMatrixMessage } = useMatrix();
  const [input, setInput] = React.useState('');
  const [mentionMembershipEpoch, setMentionMembershipEpoch] = React.useState(0);
  const { jwt: authToken } = useJwt();

  const mentionCandidates = React.useMemo((): ChatMentionCandidate[] => {
    if (!client || !roomId) return [];
    const room = client.getRoom(roomId);
    if (!room) return [];
    const currentUserId = client.getUserId();
    const list: ChatMentionCandidate[] = [];
    for (const member of room.getJoinedMembers()) {
      const userId = member.userId;
      if (!userId) continue;
      if (currentUserId && userId === currentUserId) continue;
      list.push({
        userId,
        displayLabel: matrixMemberDisplayLabel(member, userId),
      });
    }
    list.sort((a, b) =>
      a.displayLabel.localeCompare(b.displayLabel, undefined, {
        sensitivity: 'base',
      }),
    );
    return withMatrixAgentMention(
      list,
      tChat('agentMentionLabel'),
      matrixAgentSkills(tChat),
      { kind: 'space' },
    );
  }, [client, roomId, mentionMembershipEpoch, tChat]);

  const {
    mentionSanitizedLabelToUserId,
    getMentionComposerLabel,
    rememberPickedMention,
  } = useMentionComposerTokens(mentionCandidates);

  const mentionPickerEnabled = mentionCandidates.length > 0;

  React.useEffect(() => {
    if (!client || !roomId) return;
    const room = client.getRoom(roomId);
    if (!room) return;

    const bumpMembership = (
      _event: MatrixEvent,
      state: RoomState,
      _member: RoomMember,
    ) => {
      if (state?.roomId !== roomId) return;
      setMentionMembershipEpoch((n) => n + 1);
    };

    client.on(RoomStateEvent.Members, bumpMembership);
    client.on(RoomStateEvent.NewMember, bumpMembership);
    return () => {
      client.off(RoomStateEvent.Members, bumpMembership);
      client.off(RoomStateEvent.NewMember, bumpMembership);
    };
  }, [client, roomId]);

  const sendMessage = React.useCallback(async () => {
    const trimmed = input.trim();
    if (!trimmed || !roomId) return;
    try {
      const { wirePlain, mentionUserIds } = wireComposerPlainForMatrixSend(
        input,
        mentionSanitizedLabelToUserId,
      );
      await sendMatrixMessage({
        roomId,
        message: wirePlain,
        mentionUserIds,
      });
      await inviteMatrixAgentIfNeeded(client, roomId, mentionUserIds);
      requestMatrixAgentReply({
        authToken,
        roomId,
        mentionUserIds,
        context: {
          kind: 'signal',
          spaceSlug,
          signalSlug: coherenceSlug,
          signalTitle: coherenceTitle,
        },
      });
      setInput('');
    } catch (error) {
      console.warn(error);
    }
  }, [
    authToken,
    client,
    coherenceSlug,
    coherenceTitle,
    input,
    mentionSanitizedLabelToUserId,
    roomId,
    sendMatrixMessage,
    spaceSlug,
  ]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-grow text-1 text-neutral-11 gap-3">
        <Button
          variant="outline"
          colorVariant="accent"
          className="grow"
          onClick={() => {}}
          disabled
          title={t('comingSoon')}
        >
          Propose Agreement
        </Button>
      </div>
      <div className="w-full">
        <HumanChatPanelChatBar
          value={input}
          onChange={setInput}
          onSend={sendMessage}
          placeholder={t('saySomething')}
          mentionCandidates={mentionCandidates}
          mentionPickerEnabled={mentionPickerEnabled}
          getMentionComposerLabel={getMentionComposerLabel}
          onMergeMentionDisplayLabel={rememberPickedMention}
        />
      </div>
    </div>
  );
};

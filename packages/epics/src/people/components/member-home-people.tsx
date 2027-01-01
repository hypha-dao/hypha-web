'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useJwt } from '@hypha-platform/core/use-jwt';
import { useMatrix } from '@hypha-platform/core/matrix-context';
import { useMatrixUserIdsByPersonIds } from '@hypha-platform/core/matrix-user-ids';

import { useGlobalCallDock } from '../../common/global-call-dock-api';
import { useHumanChatPanel } from '../../common/human-chat-panel-context';
import { rememberPersonDirectRoom } from './member-connections';
import {
  noticeKeyForOpenPersonRoomError,
  openOrEnsurePersonRoom,
} from './open-person-room';

type HomePerson = {
  id: number;
  slug: string | null;
  name: string | null;
  surname: string | null;
  nickname: string | null;
  avatarUrl: string | null;
  sharedSpaceCount?: number;
  /** Wallet used when the chat panel loads this person's spaces. */
  address?: string | null;
  /** Space this conversation belongs to, when it was opened from one. */
  spaceSlug?: string | null;
};

/** Told when this call opened the person's conversation in the sidebar. */
export type MemberHomeHandoff = { onHandoff?: () => void };

export type MemberHomeOpenChat = (
  person: HomePerson,
  handoff?: MemberHomeHandoff,
) => Promise<boolean>;

type MemberHomePeopleProps = {
  people: HomePerson[];
  chatSpaceSlug: string | null;
  fallbackName: string;
  extraPersonIds?: number[];
  onOpenChatReady?: (openChat: MemberHomeOpenChat) => void;
  onOpenCallReady?: (openCall: MemberHomeOpenChat) => void;
  onOpenVideoReady?: (openVideo: MemberHomeOpenChat) => void;
  onNotice?: (notice: string | null) => void;
};

function labelOf(person: HomePerson, fallback: string) {
  const full = [person.name, person.surname].filter(Boolean).join(' ').trim();
  return full || person.nickname || fallback;
}

/** Keeps Matrix ready for the connections grid and opens that room in the comms panel. */
export function MemberHomePeople({
  people,
  chatSpaceSlug: _chatSpaceSlug,
  fallbackName,
  extraPersonIds,
  onOpenChatReady,
  onOpenCallReady,
  onOpenVideoReady,
  onNotice,
}: MemberHomePeopleProps) {
  const t = useTranslations('MemberHome');
  const { openCoherenceChat } = useHumanChatPanel();
  const { startAudioForRoom, startVideoForRoom } = useGlobalCallDock();
  const { jwt } = useJwt();
  const matrix = useMatrix();
  const [notice, setNotice] = useState<string | null>(null);
  const openPersonChatRef = useRef<MemberHomeOpenChat>(async () => false);
  const openPersonCallRef = useRef<MemberHomeOpenChat>(async () => false);
  const openPersonVideoRef = useRef<MemberHomeOpenChat>(async () => false);

  const personIds = useMemo(() => {
    const ids = new Set<number>(extraPersonIds ?? []);
    for (const person of people) ids.add(person.id);
    return [...ids];
  }, [extraPersonIds, people]);
  const { personIdToMatrixUserId, isLoading: matrixIdsLoading } =
    useMatrixUserIdsByPersonIds({
      personIds,
    });
  const matrixRef = useRef(matrix);
  matrixRef.current = matrix;
  const matrixIdsRef = useRef(personIdToMatrixUserId);
  matrixIdsRef.current = personIdToMatrixUserId;
  const matrixIdsLoadingRef = useRef(matrixIdsLoading);
  matrixIdsLoadingRef.current = matrixIdsLoading;
  const knownMatrixIdsRef = useRef<Record<number, string>>({});
  if (Object.keys(personIdToMatrixUserId).length > 0) {
    knownMatrixIdsRef.current = {
      ...knownMatrixIdsRef.current,
      ...personIdToMatrixUserId,
    };
  }
  const openChainRef = useRef(Promise.resolve());

  function showRoom(roomId: string | null, title: string, person?: HomePerson) {
    // PM / group rooms are private — never attach a space slug or the AI and
    // @-mentions inherit that space's roster.
    const peerSlug = person?.slug?.trim() ?? '';
    const peerAddress = person?.address?.trim() || null;
    const peerId = person?.id && person.id > 0 ? person.id : undefined;
    openCoherenceChat(roomId, title, '', null, null, {
      peerPerson:
        peerSlug || peerId || peerAddress
          ? {
              slug: peerSlug,
              id: peerId,
              address: peerAddress,
            }
          : null,
    });
  }

  async function waitForMatrixUserId(personId: number) {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const mxid =
        matrixIdsRef.current[personId] ?? knownMatrixIdsRef.current[personId];
      if (mxid) return mxid;
      if (!matrixIdsLoadingRef.current && attempt > 2) return null;
      await new Promise((resolve) => window.setTimeout(resolve, 100));
    }
    return (
      matrixIdsRef.current[personId] ??
      knownMatrixIdsRef.current[personId] ??
      null
    );
  }

  async function resolvePersonRoom(
    person: HomePerson,
    title: string,
  ): Promise<
    | { status: 'ready'; roomId: string }
    | { status: 'start-conversation' }
    | { status: 'failed' }
  > {
    try {
      const roomId = await openOrEnsurePersonRoom({
        getMatrix: () => matrixRef.current,
        personId: person.id,
        title,
        waitForMatrixUserId,
      });
      return { status: 'ready', roomId };
    } catch (error) {
      if (
        noticeKeyForOpenPersonRoomError(error) === 'matrixPersonUnavailable'
      ) {
        return { status: 'start-conversation' };
      }
      setNotice(t(noticeKeyForOpenPersonRoomError(error)));
      return { status: 'failed' };
    }
  }

  async function openPersonChat(
    person: HomePerson,
    handoff?: MemberHomeHandoff,
  ): Promise<boolean> {
    const run = openChainRef.current.then(() =>
      openPersonChatNow(person, handoff),
    );
    openChainRef.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function openPersonChatNow(
    person: HomePerson,
    handoff?: MemberHomeHandoff,
  ): Promise<boolean> {
    setNotice(null);
    const title = labelOf(person, fallbackName);
    try {
      const result = await resolvePersonRoom(person, title);
      if (result.status === 'failed') return false;
      if (result.status === 'ready') {
        rememberPersonDirectRoom(person.id, result.roomId);
        showRoom(result.roomId, title, person);
        handoff?.onHandoff?.();
        return true;
      }
      // Listed people still open Start-a-conversation when no mxid/room yet.
      // Never surface "That person does not have chat yet." for a list tap.
      showRoom(null, title, person);
      handoff?.onHandoff?.();
      return false;
    } catch {
      setNotice(t('matrixFailed'));
      return false;
    }
  }

  openPersonChatRef.current = openPersonChat;

  useEffect(() => {
    onOpenChatReady?.((person, handoff) =>
      openPersonChatRef.current(person, handoff),
    );
  }, [onOpenChatReady]);

  async function openPersonMedia(
    person: HomePerson,
    video: boolean,
    handoff?: MemberHomeHandoff,
  ): Promise<boolean> {
    setNotice(null);
    const title = labelOf(person, fallbackName);
    try {
      const result = await resolvePersonRoom(person, title);
      if (result.status === 'start-conversation') {
        setNotice(t('matrixPersonUnavailable'));
        return false;
      }
      if (result.status !== 'ready') return false;
      showRoom(result.roomId, title, person);
      const start = video ? startVideoForRoom : startAudioForRoom;
      await start(result.roomId, null, undefined, jwt, {
        roomTitle: title,
      });
      handoff?.onHandoff?.();
      return true;
    } catch {
      setNotice(t('callFailed'));
      return false;
    }
  }

  openPersonCallRef.current = (person, handoff) =>
    openPersonMedia(person, false, handoff);
  openPersonVideoRef.current = (person, handoff) =>
    openPersonMedia(person, true, handoff);

  useEffect(() => {
    onOpenCallReady?.((person, handoff) =>
      openPersonCallRef.current(person, handoff),
    );
  }, [onOpenCallReady]);

  useEffect(() => {
    onOpenVideoReady?.((person, handoff) =>
      openPersonVideoRef.current(person, handoff),
    );
  }, [onOpenVideoReady]);

  useEffect(() => {
    onNotice?.(notice);
    return () => onNotice?.(null);
  }, [notice, onNotice]);

  if (!notice) return null;

  return (
    <p className="text-1 text-error-11 @min-[60rem]/home:hidden" role="alert">
      {notice}
    </p>
  );
}

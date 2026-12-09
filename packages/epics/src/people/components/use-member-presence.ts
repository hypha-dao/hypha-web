'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMatrix } from '@hypha-platform/core/matrix-context';
import { useMatrixUserIdsByPersonIds } from '@hypha-platform/core/matrix-user-ids';

import {
  readMemberPresenceDetail,
  type PresenceLevel,
} from './member-presence';

type MemberActivity = {
  level: PresenceLevel;
  lastActiveAt: number | null;
};

function sameActivity(
  left: Map<number, MemberActivity>,
  right: Map<number, MemberActivity>,
) {
  if (left.size !== right.size) return false;
  for (const [id, activity] of left) {
    const other = right.get(id);
    if (!other || other.level !== activity.level) return false;
    const previous = activity.lastActiveAt ?? 0;
    const next = other.lastActiveAt ?? 0;
    if (Math.abs(previous - next) > 15_000) return false;
  }
  return true;
}

/** Live Matrix presence for a set of people, polled and event-driven. */
export function useMemberPresence(personIds: readonly number[]) {
  const matrix = useMatrix();
  const ids = useMemo(() => [...personIds], [personIds]);
  const { personIdToMatrixUserId, isLoading: matrixIdsLoading } =
    useMatrixUserIdsByPersonIds({ personIds: ids });
  const [activityById, setActivityById] = useState<Map<
    number,
    MemberActivity
  > | null>(null);

  useEffect(() => {
    if (ids.length === 0) {
      setActivityById((current) =>
        current && current.size === 0 ? current : new Map(),
      );
      return;
    }
    const client = matrix.client;
    if (!client || !matrix.isAuthenticated || matrixIdsLoading) return;

    let cancelled = false;
    let timer = 0;
    const recompute = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void (async () => {
          const next = new Map<number, MemberActivity>();
          await Promise.all(
            ids.map(async (personId) => {
              const matrixUserId = personIdToMatrixUserId[personId];
              if (!matrixUserId) {
                next.set(personId, { level: 'offline', lastActiveAt: null });
                return;
              }
              const detail = await readMemberPresenceDetail(
                client,
                matrixUserId,
              );
              next.set(personId, {
                level: detail.level,
                lastActiveAt: detail.lastActiveAt,
              });
            }),
          );
          if (cancelled) return;
          setActivityById((current) =>
            current && sameActivity(current, next) ? current : next,
          );
        })();
      }, 250);
    };

    recompute();
    const interval = window.setInterval(recompute, 30_000);
    let detach: (() => void) | undefined;
    void import('matrix-js-sdk').then(({ UserEvent }) => {
      if (cancelled) return;
      client.on(UserEvent.Presence, recompute);
      detach = () => client.removeListener(UserEvent.Presence, recompute);
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearInterval(interval);
      detach?.();
    };
  }, [
    ids,
    matrix.client,
    matrix.isAuthenticated,
    matrixIdsLoading,
    personIdToMatrixUserId,
  ]);

  const presenceById = useMemo(() => {
    const levels = new Map<number, PresenceLevel>();
    for (const [id, activity] of activityById ?? []) {
      levels.set(id, activity.level);
    }
    return levels;
  }, [activityById]);
  const lastActiveById = useMemo(() => {
    const times = new Map<number, number | null>();
    for (const [id, activity] of activityById ?? []) {
      times.set(id, activity.lastActiveAt);
    }
    return times;
  }, [activityById]);

  return {
    presenceById,
    lastActiveById,
    isLoading: activityById == null && ids.length > 0,
  };
}

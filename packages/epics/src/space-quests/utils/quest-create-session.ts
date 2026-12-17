import type { SpaceQuestDraftChatMessage } from '../../common/human-chat-panel-context';
import type {
  PendingQuestSectionProposal,
  QuestDraftStateSnapshot,
} from './quest-draft-assistant';

export type QuestCreateCheckpoint = {
  questSlug: string;
  agreementId: number;
  agreementSlug: string | null;
  proposalTitle: string;
};

export type QuestCreateSession = {
  draft: QuestDraftStateSnapshot;
  messages: SpaceQuestDraftChatMessage[];
  step: number;
  pending: PendingQuestSectionProposal | null;
  checkpoint: QuestCreateCheckpoint | null;
  /** Server row for this draft. Null until the first save. */
  draftId: number | null;
  /** Last `updatedAt` loaded or saved for `draftId`. */
  updatedAt?: string | null;
  /** Author of the server draft, when known. */
  authorPersonId?: number | null;
  /** Unload/autosave hit a collaborator conflict; recover explicitly. */
  conflict?: boolean;
  /** Server draft the conflict buttons reload or overwrite against. */
  conflictDraft?: QuestCreateConflictDraft | null;
};

export type QuestCreateConflictDraft = {
  id: number;
  updatedAt: string;
  payload: {
    draft: unknown;
    messages: unknown;
    step?: unknown;
    pending?: unknown;
  };
};

const MAX_MESSAGES = 40;

const STEPS = new Set([
  'goal',
  'scope',
  'success',
  'milestones',
  'members',
  'lead',
  'targetDate',
  'rewards',
  'name',
]);

export function questCreateSessionKey(
  spaceSlug: string,
  draftId?: number | null,
): string {
  if (typeof draftId === 'number' && Number.isInteger(draftId) && draftId > 0) {
    return `hypha-quest-create:${spaceSlug}:${draftId}`;
  }
  return `hypha-quest-create:${spaceSlug}`;
}

export function emptyQuestCreateSession(): QuestCreateSession {
  return {
    draft: emptyDraft(),
    messages: [],
    step: 0,
    pending: null,
    checkpoint: null,
    draftId: null,
    updatedAt: null,
    authorPersonId: null,
  };
}

/** Local draft for this space, or for `draftId` only when the cache is that row. */
export function readLocalQuestCreateSession(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  spaceSlug: string,
  draftId?: number | null,
): QuestCreateSession | null {
  if (typeof draftId === 'number' && draftId > 0) {
    const scoped = readQuestCreateSession(
      storage,
      questCreateSessionKey(spaceSlug, draftId),
    );
    if (scoped) return scoped;
    const shared = readQuestCreateSession(
      storage,
      questCreateSessionKey(spaceSlug),
    );
    return shared?.draftId === draftId ? shared : null;
  }
  return readQuestCreateSession(storage, questCreateSessionKey(spaceSlug));
}

function emptyDraft(): QuestDraftStateSnapshot {
  return {
    name: '',
    goal: '',
    scopeIn: [],
    scopeOut: [],
    scopeInMarkdown: '',
    scopeOutMarkdown: '',
    successCriteria: '',
    rewards: [],
    milestones: [],
    leadName: '',
    selectedLeadPersonId: null,
    members: [],
    targetDate: null,
    deliverables: [],
  };
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string');
}

function readDraft(value: unknown): QuestDraftStateSnapshot {
  const draft = emptyDraft();
  if (!value || typeof value !== 'object') return draft;
  const row = value as Record<string, unknown>;
  if (typeof row.name === 'string') draft.name = row.name;
  if (typeof row.goal === 'string') draft.goal = row.goal;
  draft.scopeIn = stringList(row.scopeIn);
  draft.scopeOut = stringList(row.scopeOut);
  if (typeof row.scopeInMarkdown === 'string') {
    draft.scopeInMarkdown = row.scopeInMarkdown;
  }
  if (typeof row.scopeOutMarkdown === 'string') {
    draft.scopeOutMarkdown = row.scopeOutMarkdown;
  }
  if (typeof row.successCriteria === 'string') {
    draft.successCriteria = row.successCriteria;
  }
  if (typeof row.leadName === 'string') draft.leadName = row.leadName;
  if (typeof row.selectedLeadPersonId === 'number') {
    draft.selectedLeadPersonId = row.selectedLeadPersonId;
  }
  if (typeof row.targetDate === 'string' || row.targetDate === null) {
    draft.targetDate = row.targetDate;
  }
  if (typeof row.domain === 'string' || row.domain === null) {
    draft.domain = row.domain;
  }
  if (Array.isArray(row.rewards)) {
    draft.rewards = row.rewards.filter(
      (reward): reward is QuestDraftStateSnapshot['rewards'][number] =>
        !!reward &&
        typeof reward === 'object' &&
        typeof (reward as { amount?: unknown }).amount === 'string' &&
        typeof (reward as { token?: unknown }).token === 'string',
    );
  }
  if (Array.isArray(row.milestones)) {
    draft.milestones = row.milestones.filter(
      (milestone): milestone is QuestDraftStateSnapshot['milestones'][number] =>
        !!milestone &&
        typeof milestone === 'object' &&
        typeof (milestone as { name?: unknown }).name === 'string',
    );
  }
  if (Array.isArray(row.deliverables)) {
    draft.deliverables = row.deliverables.flatMap((item) => {
      if (!item || typeof item !== 'object') return [];
      const rowItem = item as {
        id?: unknown;
        name?: unknown;
        url?: unknown;
        note?: unknown;
      };
      if (typeof rowItem.name !== 'string' || !rowItem.name.trim()) return [];
      return [
        {
          ...(typeof rowItem.id === 'number' ? { id: rowItem.id } : {}),
          name: rowItem.name,
          url: typeof rowItem.url === 'string' ? rowItem.url : '',
          note: typeof rowItem.note === 'string' ? rowItem.note : '',
        },
      ];
    });
  }
  if (Array.isArray(row.members)) {
    draft.members = row.members.filter(
      (member): member is QuestDraftStateSnapshot['members'][number] =>
        !!member &&
        typeof member === 'object' &&
        typeof (member as { memberName?: unknown }).memberName === 'string',
    );
  }
  return draft;
}

function readCheckpoint(value: unknown): QuestCreateCheckpoint | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.questSlug !== 'string' || !row.questSlug) return null;
  if (typeof row.agreementId !== 'number') return null;
  if (typeof row.proposalTitle !== 'string') return null;
  return {
    questSlug: row.questSlug,
    agreementId: row.agreementId,
    agreementSlug:
      typeof row.agreementSlug === 'string' ? row.agreementSlug : null,
    proposalTitle: row.proposalTitle,
  };
}

function readPending(value: unknown): PendingQuestSectionProposal | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.step !== 'string' || !STEPS.has(row.step)) return null;
  if (!row.patch || typeof row.patch !== 'object') return null;
  return row as PendingQuestSectionProposal;
}

function readConflictDraft(value: unknown): QuestCreateConflictDraft | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== 'number' || row.id <= 0) return null;
  if (typeof row.updatedAt !== 'string' || !row.updatedAt.trim()) return null;
  if (!row.payload || typeof row.payload !== 'object') return null;
  const restored = readQuestCreateSession(
    {
      getItem: () =>
        JSON.stringify({
          ...(row.payload as object),
          draftId: row.id,
          updatedAt: row.updatedAt,
        }),
    },
    'conflict',
  );
  if (!restored) return null;
  return {
    id: row.id,
    updatedAt: row.updatedAt.trim(),
    payload: questCreateDraftPayload(restored),
  };
}

export function readQuestCreateSession(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  key: string,
): QuestCreateSession | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      draft?: unknown;
      messages?: Array<Record<string, unknown>>;
      step?: number;
      pending?: unknown;
      checkpoint?: unknown;
      draftId?: unknown;
      updatedAt?: unknown;
      authorPersonId?: unknown;
      conflict?: unknown;
      conflictDraft?: unknown;
    };
    const messages = (parsed.messages ?? [])
      .filter(
        (message) =>
          message &&
          (message.role === 'user' || message.role === 'member') &&
          typeof message.text === 'string' &&
          typeof message.id === 'string',
      )
      .slice(-MAX_MESSAGES)
      .map((message) => ({
        id: message.id as string,
        role: message.role as 'user' | 'member',
        text: message.text as string,
        timestamp: new Date(
          typeof message.timestamp === 'string' ? message.timestamp : 0,
        ),
        ...(typeof message.senderName === 'string'
          ? { senderName: message.senderName }
          : {}),
        ...(typeof message.senderMatrixId === 'string'
          ? { senderMatrixId: message.senderMatrixId }
          : {}),
        ...(typeof message.avatarUrl === 'string'
          ? { avatarUrl: message.avatarUrl }
          : {}),
        ...(typeof message.agentSpecialistId === 'string'
          ? { agentSpecialistId: message.agentSpecialistId }
          : {}),
      }));
    const draft = readDraft(parsed.draft);
    const checkpoint = readCheckpoint(parsed.checkpoint);
    const draftId =
      typeof parsed.draftId === 'number' && parsed.draftId > 0
        ? parsed.draftId
        : null;
    const updatedAt =
      typeof parsed.updatedAt === 'string' && parsed.updatedAt.trim()
        ? parsed.updatedAt
        : null;
    const authorPersonId =
      typeof parsed.authorPersonId === 'number' && parsed.authorPersonId > 0
        ? parsed.authorPersonId
        : null;
    if (
      messages.length === 0 &&
      !draft.name &&
      !draft.goal &&
      !checkpoint &&
      !draftId
    ) {
      return null;
    }
    return {
      draft,
      messages,
      step:
        typeof parsed.step === 'number' && parsed.step >= 0 ? parsed.step : 0,
      pending: readPending(parsed.pending),
      checkpoint,
      draftId,
      updatedAt,
      authorPersonId,
      conflict: parsed.conflict === true,
      conflictDraft: readConflictDraft(parsed.conflictDraft),
    };
  } catch {
    return null;
  }
}

export function writeQuestCreateSession(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  key: string,
  session: QuestCreateSession,
): void {
  if (!storage) return;
  try {
    const messages = session.messages.slice(-MAX_MESSAGES).map((message) => ({
      id: message.id,
      role: message.role,
      text: message.text,
      timestamp: message.timestamp.toISOString(),
      ...(message.senderName ? { senderName: message.senderName } : {}),
      ...(message.senderMatrixId
        ? { senderMatrixId: message.senderMatrixId }
        : {}),
      ...(message.avatarUrl ? { avatarUrl: message.avatarUrl } : {}),
      ...(message.agentSpecialistId
        ? { agentSpecialistId: message.agentSpecialistId }
        : {}),
    }));
    storage.setItem(
      key,
      JSON.stringify({
        draft: session.draft,
        messages,
        step: session.step,
        pending: session.pending,
        checkpoint: session.checkpoint,
        draftId: session.draftId,
        updatedAt: session.updatedAt ?? null,
        authorPersonId: session.authorPersonId ?? null,
        conflict: session.conflict === true,
        conflictDraft:
          session.conflict === true ? session.conflictDraft ?? null : null,
      }),
    );
  } catch {
    // A full or blocked session store still leaves the live draft intact.
  }
}

/** A greeting-only page is not a draft worth keeping. */
export function questCreateDraftIsWorthSaving(
  session: Pick<QuestCreateSession, 'draft' | 'messages' | 'pending'>,
): boolean {
  const draft = session.draft;
  if (draft.name.trim() || draft.goal.trim() || draft.successCriteria.trim()) {
    return true;
  }
  if (
    draft.scopeIn.length > 0 ||
    draft.scopeOut.length > 0 ||
    draft.scopeInMarkdown.trim() ||
    draft.scopeOutMarkdown.trim()
  ) {
    return true;
  }
  if (
    draft.rewards.length > 0 ||
    draft.milestones.length > 0 ||
    draft.members.length > 0 ||
    draft.targetDate ||
    (draft.deliverables?.length ?? 0) > 0
  ) {
    return true;
  }
  if (session.pending) return true;
  if (session.messages.some((message) => message.role === 'user')) return true;
  return session.messages.length > 1;
}

export function readQuestCreateSessionFromDraftPayload(
  payload: unknown,
  meta: {
    draftId: number;
    updatedAt?: string | null;
    authorPersonId?: number | null;
  },
): QuestCreateSession | null {
  if (!payload || typeof payload !== 'object') return null;
  return readQuestCreateSession(
    {
      getItem: () =>
        JSON.stringify({
          ...(payload as object),
          draftId: meta.draftId,
          updatedAt: meta.updatedAt ?? null,
          authorPersonId: meta.authorPersonId ?? null,
        }),
    },
    'draft-payload',
  );
}

function omitNullishFields(
  value: Record<string, unknown>,
): Record<string, unknown> {
  const next: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    if (field != null) next[key] = field;
  }
  return next;
}

export function questCreateSessionsSharePayload(
  left: QuestCreateSession,
  right: QuestCreateSession,
): boolean {
  const normalize = (session: QuestCreateSession) => {
    const restored = readQuestCreateSessionFromDraftPayload(
      questCreateDraftPayload(session),
      {
        draftId: session.draftId ?? 1,
        updatedAt: session.updatedAt,
        authorPersonId: session.authorPersonId,
      },
    );
    const payload = questCreateDraftPayload(restored ?? session);
    return JSON.stringify({
      ...payload,
      draft: omitNullishFields(payload.draft as Record<string, unknown>),
    });
  };
  return normalize(left) === normalize(right);
}

export function questCreateDraftPayload(session: QuestCreateSession) {
  return {
    draft: session.draft,
    messages: session.messages.slice(-MAX_MESSAGES).map((message) => ({
      id: message.id,
      role: message.role,
      text: message.text,
      timestamp: message.timestamp.toISOString(),
      ...(message.senderName ? { senderName: message.senderName } : {}),
      ...(message.senderMatrixId
        ? { senderMatrixId: message.senderMatrixId }
        : {}),
      ...(message.avatarUrl ? { avatarUrl: message.avatarUrl } : {}),
      ...(message.agentSpecialistId
        ? { agentSpecialistId: message.agentSpecialistId }
        : {}),
    })),
    step: session.step,
    pending: session.pending,
  };
}

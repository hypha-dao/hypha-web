import { describe, expect, it } from 'vitest';
import { StaleDeploymentError } from '@hypha-platform/core/client';
import {
  STALE_DEPLOYMENT_MESSAGE,
  questPublishFailurePlan,
} from '../quest-create-recovery';
import {
  questCreateDraftIsWorthSaving,
  questCreateDraftPayload,
  questCreateSessionKey,
  readLocalQuestCreateSession,
  readQuestCreateSession,
  writeQuestCreateSession,
} from '../quest-create-session';

const actionNotFound = new Error(
  'Server Action "60967ca92bbb299600c8c3651e2f62137cd7bf1011" was not found on the server. Read more: https://nextjs.org/docs/messages/failed-to-find-server-action',
);

describe('quest publish failure plan', () => {
  it('drops a quest created before the Web2 agreement action was found', () => {
    expect(questPublishFailurePlan(actionNotFound, 'quest-test')).toEqual({
      kind: 'stale',
      deleteQuestSlug: 'quest-test',
      keepAgreement: null,
    });
    expect(STALE_DEPLOYMENT_MESSAGE).toBe(
      'A new version of Hypha was deployed. Reload to continue. Your draft is kept.',
    );
  });

  it('keeps the agreement when the Web2 step already ran', () => {
    const error = new StaleDeploymentError({
      id: 44,
      slug: 'quest-test-proposal',
    });
    expect(questPublishFailurePlan(error, 'quest-test')).toEqual({
      kind: 'stale',
      deleteQuestSlug: null,
      keepAgreement: { id: 44, slug: 'quest-test-proposal' },
    });
  });

  it('does not treat a normal failure as a stale deploy', () => {
    expect(
      questPublishFailurePlan(
        new Error('Failed to create quest'),
        'quest-test',
      ),
    ).toEqual({ kind: 'other' });
  });
});

describe('quest create session', () => {
  it('keeps the draft, helper history, and agreement checkpoint', () => {
    const storage = new Map<string, string>();
    const memory = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
    };
    const key = questCreateSessionKey('myspace-stale-oa-20261027-1059');
    writeQuestCreateSession(memory, key, {
      draft: {
        name: 'Quest test',
        goal: 'Verify that the quest flow works end-to-end.',
        scopeIn: ['Create the quest in this sandbox'],
        scopeOut: [],
        scopeInMarkdown: '',
        scopeOutMarkdown: '',
        successCriteria: '',
        rewards: [],
        milestones: [],
        leadName: 'Vlad Hramtsov (you)',
        selectedLeadPersonId: 7,
        members: [],
        targetDate: '2026-01-01',
      },
      messages: [
        {
          id: 'm1',
          role: 'member',
          senderName: 'Quest Helper',
          text: 'Hey, what is the goal of the quest you want to create?',
          timestamp: new Date('2026-11-09T20:00:00.000Z'),
        },
        {
          id: 'u1',
          role: 'user',
          text: 'Ship the checklist',
          timestamp: new Date('2026-11-09T20:01:00.000Z'),
        },
      ],
      step: 2,
      pending: null,
      draftId: 3,
      checkpoint: {
        questSlug: 'quest-test',
        agreementId: 44,
        agreementSlug: 'quest-test-proposal',
        proposalTitle: 'Quest test',
      },
    });
    const restored = readQuestCreateSession(memory, key);
    expect(restored?.draft.name).toBe('Quest test');
    expect(restored?.draft.goal).toContain('end-to-end');
    expect(restored?.draft.scopeIn).toEqual([
      'Create the quest in this sandbox',
    ]);
    expect(restored?.messages.map((message) => message.text)).toEqual([
      'Hey, what is the goal of the quest you want to create?',
      'Ship the checklist',
    ]);
    expect(restored?.checkpoint).toEqual({
      questSlug: 'quest-test',
      agreementId: 44,
      agreementSlug: 'quest-test-proposal',
      proposalTitle: 'Quest test',
    });
    expect(restored?.step).toBe(2);
    expect(restored?.draftId).toBe(3);
  });

  it('keeps a named draft and ignores a greeting-only page', () => {
    const greeting = {
      draft: {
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
      },
      messages: [
        {
          id: 'm1',
          role: 'member' as const,
          text: 'Hey, what is the goal of the quest you want to create?',
          timestamp: new Date(),
        },
      ],
      pending: null,
    };
    expect(questCreateDraftIsWorthSaving(greeting)).toBe(false);
    expect(
      questCreateDraftIsWorthSaving({
        ...greeting,
        draft: { ...greeting.draft, name: 'Checklist' },
      }),
    ).toBe(true);
    expect(
      questCreateDraftIsWorthSaving({
        ...greeting,
        messages: [
          ...greeting.messages,
          {
            id: 'u1',
            role: 'user',
            text: 'Ship it',
            timestamp: new Date(),
          },
        ],
      }),
    ).toBe(true);
  });

  it('stores the helper thread on the draft payload without the agreement checkpoint', () => {
    const storage = new Map<string, string>();
    const memory = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
    };
    const key = questCreateSessionKey('sandbox');
    writeQuestCreateSession(memory, key, {
      draft: {
        name: 'Checklist',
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
      },
      messages: [
        {
          id: 'm1',
          role: 'member',
          senderName: 'Quest Helper',
          agentSpecialistId: 'quest-helper',
          text: 'What is the goal?',
          timestamp: new Date('2026-11-09T20:00:00.000Z'),
        },
      ],
      step: 0,
      pending: null,
      draftId: 8,
      checkpoint: {
        questSlug: 'checklist',
        agreementId: 1,
        agreementSlug: 'checklist-proposal',
        proposalTitle: 'Checklist',
      },
    });
    const restored = readQuestCreateSession(memory, key);
    expect(restored?.messages[0]?.agentSpecialistId).toBe('quest-helper');
    const payload = questCreateDraftPayload(restored!);
    expect(payload).not.toHaveProperty('checkpoint');
    expect(payload).not.toHaveProperty('draftId');
    expect(payload.messages[0]?.text).toBe('What is the goal?');
    expect(payload.messages[0]?.agentSpecialistId).toBe('quest-helper');
  });

  it('round-trips a conflict snapshot so restore can reload or overwrite', () => {
    const storage = new Map<string, string>();
    const memory = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
    };
    const key = questCreateSessionKey('sandbox');
    writeQuestCreateSession(memory, key, {
      draft: {
        name: 'Mine',
        goal: 'Keep this',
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
      },
      messages: [],
      step: 0,
      pending: null,
      draftId: 9,
      updatedAt: '2026-12-12T08:00:00.000Z',
      checkpoint: null,
      conflict: true,
      conflictDraft: {
        id: 9,
        updatedAt: '2026-12-12T08:05:00.000Z',
        payload: {
          draft: {
            name: 'Theirs',
            goal: 'Ada wrote this',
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
          },
          messages: [],
          step: 0,
          pending: null,
        },
      },
    });
    const restored = readQuestCreateSession(memory, key);
    expect(restored?.conflict).toBe(true);
    expect(restored?.draft.name).toBe('Mine');
    expect(restored?.conflictDraft?.id).toBe(9);
    expect(restored?.conflictDraft?.updatedAt).toBe('2026-12-12T08:05:00.000Z');
    expect(
      (restored?.conflictDraft?.payload.draft as { name?: string } | undefined)
        ?.name,
    ).toBe('Theirs');
  });

  it('keys a requested draft separately from the space session', () => {
    expect(questCreateSessionKey('sandbox')).toBe('hypha-quest-create:sandbox');
    expect(questCreateSessionKey('sandbox', 97)).toBe(
      'hypha-quest-create:sandbox:97',
    );
    expect(questCreateSessionKey('sandbox', 98)).toBe(
      'hypha-quest-create:sandbox:98',
    );
  });

  it('does not restore a different draft from the space session', () => {
    const storage = new Map<string, string>();
    const memory = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
    };
    writeQuestCreateSession(memory, questCreateSessionKey('sandbox'), {
      draft: {
        name: 'Cached 98',
        goal: 'Grow food',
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
      },
      messages: [],
      step: 0,
      pending: null,
      checkpoint: null,
      draftId: 98,
    });
    expect(readLocalQuestCreateSession(memory, 'sandbox', 97)).toBeNull();
    expect(readLocalQuestCreateSession(memory, 'sandbox', 98)?.draft.name).toBe(
      'Cached 98',
    );
  });
});

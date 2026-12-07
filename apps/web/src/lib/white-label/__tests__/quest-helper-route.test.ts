import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { assist, authorize } = vi.hoisted(() => ({
  assist: vi.fn(),
  authorize: vi.fn(),
}));

vi.mock('@hypha-platform/chat-server', () => ({
  assistSpaceQuestDraft: assist,
  questDraftAssistRequestSchema: {
    safeParse: (value: unknown) => ({ success: true, data: value }),
  },
}));
vi.mock('@hypha-platform/core/server', () => ({
  questSchemaErrorPayload: () => ({}),
}));
vi.mock('../../../app/api/v1/spaces/[spaceSlug]/quests/_lib', () => ({
  authorizeQuestWrite: authorize,
}));

import { NextRequest } from 'next/server';
import { POST } from '../../../app/api/v1/spaces/[spaceSlug]/quests/draft-assist/route';
import { WL_SPACE_HEADER } from '../constants';

const call = (host: boolean) =>
  POST(
    new NextRequest('https://x.example/api/v1/spaces/s1/quests/draft-assist', {
      method: 'POST',
      headers: host ? { [WL_SPACE_HEADER]: 's1' } : {},
      body: JSON.stringify({ message: 'hi' }),
    }),
    { params: Promise.resolve({ spaceSlug: 's1' }) },
  );

describe('POST quests/draft-assist and the WHITE_LABEL_QUEST_HELPER switch', () => {
  beforeEach(() => {
    // Deterministic whatever the shell sets: unset means on.
    vi.stubEnv('WHITE_LABEL_QUEST_HELPER', '');
    assist.mockReset().mockResolvedValue({ reply: 'ok' });
    authorize.mockReset().mockResolvedValue({
      ok: true,
      actor: { id: 1, name: 'A', avatarUrl: null },
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('on (unset): a host request reaches the helper', async () => {
    const res = await call(true);
    expect(res.status).toBe(200);
    expect(assist).toHaveBeenCalledTimes(1);
  });

  it('off: a host request is refused before auth and before the model call', async () => {
    vi.stubEnv('WHITE_LABEL_QUEST_HELPER', 'off');
    const res = await call(true);
    expect(res.status).toBe(404);
    expect(authorize).not.toHaveBeenCalled();
    expect(assist).not.toHaveBeenCalled();
  });

  it('off: the main app is unchanged', async () => {
    vi.stubEnv('WHITE_LABEL_QUEST_HELPER', 'off');
    const res = await call(false);
    expect(res.status).toBe(200);
    expect(assist).toHaveBeenCalledTimes(1);
  });
});

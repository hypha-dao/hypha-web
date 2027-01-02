import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));

vi.mock('../../common/server/get-db', () => ({ getDb: vi.fn(() => ({})) }));
vi.mock('../../people/server/queries', () => ({
  findSelf: vi.fn(async () => ({ id: 42 })),
  findPersonsBySlug: vi.fn(async () => []),
}));
vi.mock('../../space/server/queries', () => ({
  findSpaceById: vi.fn(async ({ id }: { id: number }) => ({
    id,
    slug: 'space-one',
  })),
  findSpaceShellBySlug: vi.fn(async () => null),
}));
vi.mock('../../space/server/authorize-space-panel-interaction', () => ({
  authorizeSpacePanelInteraction: vi.fn(async () => ({
    authorized: true,
    person: { id: 42 },
  })),
}));
vi.mock('../server/mutations', () => ({
  createCoherence: vi.fn(async (input: Record<string, unknown>) => ({
    ...input,
    id: 1,
    slug: 'coh-1',
    assigneeIds: [42],
  })),
}));

import { createCoherenceAction } from '../server/actions';
import { createCoherence } from '../server/mutations';
import { setSignalLifecycleNotifier } from '../server/signal-assigned-notifier';
import { findSpaceById } from '../../space/server/queries';
import { authorizeSpacePanelInteraction } from '../../space/server/authorize-space-panel-interaction';
import type { CreateCoherenceInput } from '../types';

const notifier = vi.fn(async () => {});

function input(overrides: Record<string, unknown> = {}): CreateCoherenceInput {
  return {
    creatorId: 7,
    spaceId: 5,
    type: 'Need',
    priority: 'medium',
    title: 't',
    description: 'd',
    archived: false,
    tags: [],
    ...overrides,
  } as unknown as CreateCoherenceInput;
}

beforeEach(() => {
  vi.clearAllMocks();
  setSignalLifecycleNotifier(notifier);
});

describe('createCoherenceAction origin', () => {
  it('always writes the app origin, whatever the browser sends', async () => {
    const hostile = input({
      originKind: 'mcp_client',
      origin: { kind: 'hypha_intelligence', clientId: 'x', clientLabel: 'x' },
    });

    await createCoherenceAction(hostile, { authToken: 'token' });

    const [written, options] = vi.mocked(createCoherence).mock.calls[0]!;
    expect(options.origin).toMatchObject({
      kind: 'app',
      clientId: null,
      clientLabel: null,
    });
    // The signed-in person, not the one the browser named.
    expect(written.creatorId).toBe(42);
  });
});

describe('createCoherenceAction discussion room', () => {
  it('drops a room sent with the new signal', async () => {
    await createCoherenceAction(input({ roomId: '!room:server' }), {
      authToken: 'token',
    });

    expect(vi.mocked(createCoherence).mock.calls[0]![0]).not.toHaveProperty(
      'roomId',
    );
  });
});

describe('createCoherenceAction slug', () => {
  it('drops a slug sent by the browser: the server chooses it', async () => {
    await createCoherenceAction(input({ slug: 'chosen-by-browser' }), {
      authToken: 'token',
    });
    const [written] = vi.mocked(createCoherence).mock.calls[0]!;
    expect(written).not.toHaveProperty('slug');
  });
});

describe('createCoherenceAction membership check', () => {
  it('checks the space of the new signal with the caller token', async () => {
    await createCoherenceAction(input(), { authToken: 'token' });

    expect(findSpaceById).toHaveBeenCalledWith({ id: 5 }, expect.anything());
    expect(authorizeSpacePanelInteraction).toHaveBeenCalledWith({
      spaceSlug: 'space-one',
      authToken: 'token',
    });
    expect(createCoherence).toHaveBeenCalledTimes(1);
    // Assignment notification for the new signal, as before.
    expect(notifier).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'assigned', signalSlug: 'coh-1' }),
    );
  });

  it('refuses a person who is not a member or delegate: nothing written, nobody notified', async () => {
    vi.mocked(authorizeSpacePanelInteraction).mockResolvedValueOnce({
      authorized: false,
      message:
        'You must be a space member or delegate to interact in this space.',
    });

    await expect(
      createCoherenceAction(input(), { authToken: 'token' }),
    ).rejects.toThrow('You must be a space member or delegate');
    expect(createCoherence).not.toHaveBeenCalled();
    expect(notifier).not.toHaveBeenCalled();
  });

  it.each([null, undefined, 0, -1, 1.5, '5'])(
    'refuses a signal without a valid space (%s), so the check cannot be skipped',
    async (spaceId) => {
      await expect(
        createCoherenceAction(input({ spaceId }), { authToken: 'token' }),
      ).rejects.toThrow('A space is required');
      expect(authorizeSpacePanelInteraction).not.toHaveBeenCalled();
      expect(createCoherence).not.toHaveBeenCalled();
    },
  );

  it('refuses an unknown space', async () => {
    vi.mocked(findSpaceById).mockResolvedValueOnce(null);

    await expect(
      createCoherenceAction(input(), { authToken: 'token' }),
    ).rejects.toThrow('Space not found');
    expect(createCoherence).not.toHaveBeenCalled();
  });

  it('refuses without a token before any lookup', async () => {
    await expect(createCoherenceAction(input(), {})).rejects.toThrow(
      'authToken is required',
    );
    expect(findSpaceById).not.toHaveBeenCalled();
    expect(createCoherence).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * A discussion on screen asks for the chat session, so that it does not wait
 * out the short hold that follows a sign-in. It must ask while chat is not
 * available yet: that is exactly when the session has not started.
 */

const matrix = vi.hoisted(() => ({ isMatrixAvailable: false }));

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));
vi.mock('@hypha-platform/core/client', () => ({
  HYPHA_ROOM_TYPES: { context: 'context', proposal: 'proposal' },
  useAgreementMutationsWeb2Rsc: () => ({ updateAgreementBySlug: vi.fn() }),
  useJwt: () => ({ jwt: 'token-sentinel' }),
  useMatrix: () => matrix,
}));
vi.mock('@hypha-platform/ui', () => ({ Separator: () => null }));
vi.mock('@hypha-platform/ui-utils', () => ({
  cn: (...parts: unknown[]) => parts.filter(Boolean).join(' '),
}));
vi.mock('../../../common/human-chat-panel/matrix-agent-mention', () => ({
  matrixAgentSkills: () => [],
}));
vi.mock('../../../common/matrix-discussion-thread', () => ({
  MatrixDiscussionThread: () => <div data-testid="thread" />,
}));

import {
  resetMatrixEngineDemandForTests,
  useMatrixEngineDemanded,
} from '@hypha-platform/core/matrix-context';
import { ProposalDiscussionChat } from '../proposal-discussion-chat';

function Demand() {
  return <span data-testid="demand">{String(useMatrixEngineDemanded())}</span>;
}

const demanded = () => screen.getByTestId('demand').textContent;

beforeEach(() => {
  matrix.isMatrixAvailable = false;
  resetMatrixEngineDemandForTests();
});
afterEach(cleanup);

describe('ProposalDiscussionChat', () => {
  it('asks for the chat session while chat is not available yet', () => {
    render(
      <>
        <Demand />
        <ProposalDiscussionChat documentSlug="ratify-compass" />
      </>,
    );
    // The thread itself is not on screen yet: the hint is.
    expect(screen.queryByTestId('thread')).toBeNull();
    expect(demanded()).toBe('true');
  });

  it('asks nothing when no discussion is on screen', () => {
    render(<Demand />);
    expect(demanded()).toBe('false');
  });
});

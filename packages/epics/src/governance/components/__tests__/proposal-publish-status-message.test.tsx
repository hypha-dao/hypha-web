// @vitest-environment jsdom

import { fireEvent, render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('@hypha-platform/ui', () => ({
  Button: ({
    children,
    onClick,
    type,
  }: {
    children: unknown;
    onClick?: () => void;
    type?: 'button' | 'submit' | 'reset';
  }) => (
    <button type={type} onClick={onClick}>
      {children as never}
    </button>
  ),
}));

import { ProposalPublishStatusMessage } from '../proposal-publish-status-message';

describe('ProposalPublishStatusMessage', () => {
  it('does not leave an unhandled rejection when retryLink fails', async () => {
    const onRetryLink = vi.fn(() =>
      Promise.reject(new Error('retry still pending')),
    );
    const unhandled: unknown[] = [];
    const onUnhandled = (event: PromiseRejectionEvent) => {
      unhandled.push(event.reason);
      event.preventDefault();
    };
    window.addEventListener('unhandledrejection', onUnhandled);

    const { getByRole } = render(
      <ProposalPublishStatusMessage
        isError
        pendingOnChainLink={{ slug: 'doc', txHash: '0xabc' }}
        onReset={() => undefined}
        onRetryLink={onRetryLink}
      />,
    );

    fireEvent.click(getByRole('button'));

    await waitFor(() => {
      expect(onRetryLink).toHaveBeenCalledTimes(1);
    });
    await Promise.resolve();
    await Promise.resolve();

    window.removeEventListener('unhandledrejection', onUnhandled);
    expect(unhandled).toEqual([]);
  });
});

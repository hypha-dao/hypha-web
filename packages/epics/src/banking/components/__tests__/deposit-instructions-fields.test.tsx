// @vitest-environment jsdom

import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUY_HYPHA_PREVIEW_EUR_ACCOUNT } from '../../../buy-hypha/buy-hypha-fixtures';
import { DepositInstructionsPanel } from '../deposit-instructions-fields';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

vi.mock('../../hooks/use-deposit-instructions-share', () => ({
  useDepositInstructionsShare: () => ({
    handleShare: vi.fn(),
    shareCopied: false,
    canShare: true,
  }),
}));

vi.mock('../copyable-instruction-block', () => ({
  CopyableInstructionBlock: ({
    label,
    value,
  }: {
    label: string;
    value: string;
  }) => (
    <div>
      {label}: {value}
    </div>
  ),
}));

vi.mock('../treasury-destination-card', () => ({
  TreasuryDestinationCard: () => <div>Treasury destination</div>,
}));

afterEach(() => {
  cleanup();
});

describe('DepositInstructionsPanel', () => {
  it('shows the bulk copy control by default', () => {
    render(
      <DepositInstructionsPanel account={BUY_HYPHA_PREVIEW_EUR_ACCOUNT} />,
    );
    expect(
      screen.getByRole('button', { name: 'copyInstructions' }),
    ).toBeTruthy();
    expect(screen.getByText('Treasury destination')).toBeTruthy();
  });

  it('hides the bulk copy control and treasury when asked', () => {
    render(
      <DepositInstructionsPanel
        account={BUY_HYPHA_PREVIEW_EUR_ACCOUNT}
        hideShareButton
        hideTreasuryDestination
      />,
    );
    expect(
      screen.queryByRole('button', { name: 'copyInstructions' }),
    ).toBeNull();
    expect(screen.queryByText('Treasury destination')).toBeNull();
    expect(screen.getByText(/LU204080000025759864/)).toBeTruthy();
  });
});

// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CallNoticeCard, type CallNoticeDensity } from '../call-notice-card';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
}));

afterEach(cleanup);

describe('CallNoticeCard', () => {
  // tailwind-merge drops a `leading-*` that precedes a font size, and the lines then take the
  // surrounding line-height: far apart, most of all in the PiP window.
  it.each<CallNoticeDensity>(['default', 'large', 'phone', 'pip'])(
    'keeps the tight line height on both lines (%s)',
    (density) => {
      render(
        <CallNoticeCard
          density={density}
          notice={{
            id: 'n',
            severity: 'attention',
            title: 'Raised hands',
            detail: '1. Ana',
          }}
          onDismiss={() => undefined}
        />,
      );
      for (const text of ['Raised hands', '1. Ana']) {
        expect(screen.getByText(text).classList).toContain('leading-snug');
      }
    },
  );
});

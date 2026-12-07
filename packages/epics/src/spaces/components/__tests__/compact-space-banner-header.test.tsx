// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../common/optimized-avatar-image', () => ({
  OptimizedAvatarImage: () => null,
}));

import { CompactSpaceBanner } from '../compact-space-banner';

const base = {
  title: 'A very long space title that has to wrap before the controls',
  description: null,
  logoUrl: null,
  logoAlt: 'logo',
  defaultLogoSrc: '',
  descriptionLabel: 'description',
  showSpaceStats: true as const,
  memberCount: 1,
  agreementCount: 2,
  createdOnText: 'x',
  membersLabel: 'Members',
  agreementsLabel: 'Agreements',
};

describe('CompactSpaceBanner headerTrailing', () => {
  afterEach(cleanup);

  it('puts the controls in their own column next to the title, not over it', () => {
    const { container, getByTestId } = render(
      <CompactSpaceBanner
        {...base}
        headerTrailing={<span data-testid="controls" />}
      />,
    );
    const controls = getByTestId('controls');
    const column = controls.parentElement as HTMLElement;
    const row = column.parentElement as HTMLElement;
    const title = container.querySelector('h1') as HTMLElement;
    // Same row; the title's block is a sibling that can shrink; nothing is absolute.
    expect(row.contains(title)).toBe(true);
    expect(column.parentElement).toBe(row);
    expect(row.className).toContain('items-start');
    expect(
      (title.closest('.min-w-0.flex-1.self-center') as HTMLElement)
        ?.parentElement,
    ).toBe(row);
    expect(column.className).toContain('shrink-0');
    expect(column.className).not.toMatch(/\babsolute\b/);
  });

  it('leaves the main-app markup unchanged without the prop', () => {
    const { container } = render(<CompactSpaceBanner {...base} />);
    // h1 > title column > identity block > row
    const row = container.querySelector('h1')!.parentElement!.parentElement!
      .parentElement as HTMLElement;
    expect(row.className).toContain('flex-col justify-center');
    expect(row.className).not.toContain('items-start');
    expect(row.children).toHaveLength(1);
  });
});

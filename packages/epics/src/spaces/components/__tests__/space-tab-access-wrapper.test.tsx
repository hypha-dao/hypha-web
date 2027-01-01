// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const gate = vi.hoisted(() => ({
  bootCovering: false,
  authLoading: false,
  access: 3 as number | undefined,
  discoverabilityLoading: false,
  userState: 'LOGGED_IN',
  directPending: false,
  granted: false,
}));

vi.mock('@hypha-platform/authentication', () => ({
  useAuthentication: () => ({ isLoading: gate.authLoading }),
}));
vi.mock('@hypha-platform/core/client', () => ({
  useSpaceBySlug: () => ({ space: { web3SpaceId: 7 } }),
}));
vi.mock('@hypha-platform/ui', () => ({
  Skeleton: () => <div>pending-skeleton</div>,
}));
vi.mock('../../hooks/use-space-discoverability', () => ({
  useSpaceDiscoverability: () => ({
    access: gate.access,
    isLoading: gate.discoverabilityLoading,
  }),
}));
vi.mock('../../hooks/use-user-space-state.web3.rpc', () => ({
  useUserSpaceState: () => ({
    userState: gate.userState,
    isLoading: false,
    isDirectAccessPending: gate.directPending,
  }),
}));
vi.mock('../space-access-denied', () => ({
  SpaceAccessDenied: () => <p>access-denied</p>,
}));
vi.mock('../../utils/transparency-access', () => ({
  checkAccess: () => gate.granted,
}));
vi.mock('../../../common/use-boot-hold', () => ({
  useBootHold: () => undefined,
  useBootCovering: () => gate.bootCovering,
}));

import { SpaceTabAccessWrapper } from '../space-tab-access-wrapper';

const tree = (
  <SpaceTabAccessWrapper spaceSlug="hypha-collective">
    <p>space-activity</p>
  </SpaceTabAccessWrapper>
);

describe('SpaceTabAccessWrapper first paint', () => {
  afterEach(() => {
    cleanup();
    gate.bootCovering = false;
    gate.authLoading = false;
    gate.access = 3;
    gate.discoverabilityLoading = false;
    gate.userState = 'LOGGED_IN';
    gate.directPending = false;
    gate.granted = false;
  });

  it('server HTML stays on the skeleton when the browser would already deny', () => {
    const html = renderToStaticMarkup(tree);
    expect(html).toContain('pending-skeleton');
    expect(html).not.toContain('access-denied');
    expect(html).not.toContain('space-activity');
  });

  it('after hydration, a settled non-member sees the deny state', () => {
    const view = render(tree);
    expect(view.getByText('access-denied')).toBeTruthy();
    expect(view.queryByText('pending-skeleton')).toBeNull();
  });

  it('after hydration, waits for the direct membership read before denying', () => {
    gate.directPending = true;
    const view = render(tree);
    expect(view.getAllByText('pending-skeleton').length).toBeGreaterThan(0);
    expect(view.queryByText('access-denied')).toBeNull();
  });

  it('after hydration, shows the tab when access is already granted', () => {
    gate.granted = true;
    gate.directPending = true;
    const view = render(tree);
    expect(view.getByText('space-activity')).toBeTruthy();
    expect(view.queryByText('pending-skeleton')).toBeNull();
  });
});

describe('SpaceTabAccessWrapper holding the opening frame (overview)', () => {
  const overview = (
    <SpaceTabAccessWrapper
      spaceSlug="hypha-collective"
      holdWhilePending
      pendingFallback={<p>overview-mask</p>}
    >
      <p>space-activity</p>
    </SpaceTabAccessWrapper>
  );

  afterEach(() => {
    cleanup();
    gate.bootCovering = false;
    gate.directPending = false;
  });

  it('stays blank while the frame covers the screen', () => {
    gate.bootCovering = true;
    expect(renderToStaticMarkup(overview)).toBe('');
  });

  it('server HTML of a server-painted visit carries the mask of the screen', () => {
    const html = renderToStaticMarkup(overview);
    expect(html).toContain('overview-mask');
    expect(html).not.toContain('space-activity');
  });

  it('without a mask of its own it stays blank while pending, as before', () => {
    gate.directPending = true;
    const view = render(
      <SpaceTabAccessWrapper spaceSlug="hypha-collective" holdWhilePending>
        <p>space-activity</p>
      </SpaceTabAccessWrapper>,
    );
    expect(view.container.innerHTML).toBe('');
  });
});

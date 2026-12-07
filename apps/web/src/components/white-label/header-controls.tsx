import * as React from 'react';
import { WhiteLabelAuthControl } from './auth-control';
import { WhiteLabelLanguageControl } from './language-control';

/**
 * The controls in the Space header's top right corner: language (always) and
 * account (a host with login). One small container, owned by the layout and
 * placed by the banner's own row, so the controls do not carry offsets of
 * their own and the title wraps before them.
 */
export function WhiteLabelHeaderControls({
  showAuthControl,
}: {
  showAuthControl: boolean;
}) {
  return (
    <div
      data-wl-header-controls
      className="flex shrink-0 items-center justify-end"
    >
      <WhiteLabelLanguageControl />
      {showAuthControl ? <WhiteLabelAuthControl /> : null}
    </div>
  );
}

import * as React from 'react';
import { WhiteLabelLanguageControl } from './language-control';

/**
 * The frame's control in the Space header's top right corner: language. One
 * small container, owned by the layout and placed by the banner's own row, so
 * the control does not carry offsets of its own and the title wraps before it.
 * A mapped host has no banner controls: its language, theme and account are in
 * the top bar's profile menu (`profile-menu.tsx`).
 */
export function WhiteLabelHeaderControls() {
  return (
    <div
      data-wl-header-controls
      className="flex shrink-0 items-center justify-end"
    >
      <WhiteLabelLanguageControl />
    </div>
  );
}

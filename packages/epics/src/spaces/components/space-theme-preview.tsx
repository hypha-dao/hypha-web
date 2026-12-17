'use client';

import * as React from 'react';
import type { SpaceThemePaint } from '@hypha-platform/core/space/theme';

export type SpaceThemePreview = {
  slug: string;
  /** Null previews Hypha: square buttons, accent sampled from the images. */
  paint: SpaceThemePaint | null;
};

const SpaceThemePreviewContext = React.createContext<{
  preview: SpaceThemePreview | null;
  setPreview: (preview: SpaceThemePreview | null) => void;
} | null>(null);

export function SpaceThemePreviewProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [preview, setPreview] = React.useState<SpaceThemePreview | null>(null);
  const value = React.useMemo(() => ({ preview, setPreview }), [preview]);
  return (
    <SpaceThemePreviewContext.Provider value={value}>
      {children}
    </SpaceThemePreviewContext.Provider>
  );
}

export function useSpaceThemePreview() {
  return React.useContext(SpaceThemePreviewContext);
}

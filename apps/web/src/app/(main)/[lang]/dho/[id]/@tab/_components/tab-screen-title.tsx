import type { ReactNode } from 'react';
import { SpaceScreenTitle, type SpaceTitleScreen } from '@hypha-platform/epics';

type TabScreenTitleProps = {
  spaceSlug: string;
  screen: SpaceTitleScreen;
  /** Replaces the sentence when a screen configured its own title. */
  title?: string;
  count?: number | null;
  lang?: string;
  /** Primary actions aligned with the page title (e.g. create). */
  actions?: ReactNode;
  filters?: ReactNode;
};

export function TabScreenTitle({
  spaceSlug,
  screen,
  title,
  count,
  lang,
  actions,
  filters,
}: TabScreenTitleProps) {
  return (
    <SpaceScreenTitle
      spaceSlug={spaceSlug}
      screen={screen}
      title={title}
      count={count}
      lang={lang}
      actions={actions}
      filters={filters}
    />
  );
}

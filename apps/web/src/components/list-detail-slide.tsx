'use client';

import { useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import {
  listDetailMotion,
  type SlideKind,
  type SlideMotion,
} from './list-detail-motion';
import './list-detail-slide.css';

/**
 * Slides the space tab when a signal or quest opens and when it closes.
 * Query changes and tabs inside the same page do not slide.
 * Full-screen widths skip the slide; see the stylesheet.
 */
export function ListDetailSlide({
  kind,
  children,
}: {
  kind: SlideKind;
  children: ReactNode;
}) {
  const pathname = usePathname() ?? '';
  const [snapshot, setSnapshot] = useState<{
    pathname: string;
    motion: SlideMotion;
  }>({ pathname, motion: null });

  if (pathname !== snapshot.pathname) {
    setSnapshot({
      pathname,
      motion: listDetailMotion(kind, snapshot.pathname, pathname),
    });
  }

  const motion = pathname === snapshot.pathname ? snapshot.motion : null;

  return (
    <div className="hypha-list-detail-slide">
      <div
        key={pathname}
        className={
          motion === 'forward'
            ? 'hypha-list-detail-slide__pane hypha-list-detail-slide__pane--forward'
            : motion === 'back'
            ? 'hypha-list-detail-slide__pane hypha-list-detail-slide__pane--back'
            : 'hypha-list-detail-slide__pane'
        }
      >
        {children}
      </div>
    </div>
  );
}

'use client';

import React from 'react';
import { handleSignalColumnShellWheel } from '../utils/signal-column-scroll-chain';

type SignalColumnShellProps = Omit<React.ComponentProps<'div'>, 'onWheel'>;

/** Column chrome that forwards wheel to the page via a non-passive listener. */
export function SignalColumnShell({
  children,
  ...props
}: SignalColumnShellProps) {
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.addEventListener('wheel', handleSignalColumnShellWheel, {
      passive: false,
    });
    return () => el.removeEventListener('wheel', handleSignalColumnShellWheel);
  }, []);

  return (
    <div ref={ref} {...props}>
      {children}
    </div>
  );
}

'use client';

import React from 'react';
import { cn } from '@hypha-platform/ui-utils';
import { SIGNAL_STATUS_CARD_STACK_CLASS } from '../utils/signal-board-layout';
import { handleSignalColumnWheel } from '../utils/signal-column-scroll-chain';

type SignalStatusCardStackProps = Omit<
  React.ComponentProps<'div'>,
  'onWheel'
>;

export function SignalStatusCardStack({
  className,
  ...props
}: SignalStatusCardStackProps) {
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.addEventListener('wheel', handleSignalColumnWheel, { passive: false });
    return () => el.removeEventListener('wheel', handleSignalColumnWheel);
  }, []);

  return (
    <div
      ref={ref}
      data-signal-card-stack=""
      className={cn(SIGNAL_STATUS_CARD_STACK_CLASS, className)}
      {...props}
    />
  );
}

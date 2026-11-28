'use client';

import * as React from 'react';
import * as SwitchPrimitives from '@radix-ui/react-switch';

import { cn } from '@hypha-platform/ui-utils';

const switchSizeClass = {
  default: {
    root: 'h-6 max-h-6 w-11 max-w-11 p-0.5',
    thumb:
      'size-5 data-[state=unchecked]:translate-x-0 data-[state=checked]:translate-x-5',
  },
  sm: {
    root: 'h-5 max-h-5 w-9 max-w-9 p-0.5',
    thumb:
      'size-4 data-[state=unchecked]:translate-x-0 data-[state=checked]:translate-x-4',
  },
} as const;

type SwitchProps = React.ComponentPropsWithoutRef<
  typeof SwitchPrimitives.Root
> & {
  size?: keyof typeof switchSizeClass;
};

const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  SwitchProps
>(({ className, size = 'default', ...props }, ref) => (
  <SwitchPrimitives.Root
    className={cn(
      'peer inline-flex shrink-0 cursor-pointer items-center rounded-full border-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-accent-9 data-[state=unchecked]:bg-input',
      switchSizeClass[size].root,
      className,
    )}
    {...props}
    ref={ref}
  >
    <SwitchPrimitives.Thumb
      className={cn(
        'pointer-events-none block rounded-full bg-white shadow-sm transition-transform duration-200 data-[state=checked]:bg-accent-contrast',
        switchSizeClass[size].thumb,
      )}
    />
  </SwitchPrimitives.Root>
));
Switch.displayName = SwitchPrimitives.Root.displayName;

export { Switch };

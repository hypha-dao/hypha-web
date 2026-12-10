'use client';

import * as React from 'react';
import * as SliderPrimitive from '@radix-ui/react-slider';
import { cn } from '@hypha-platform/ui-utils';

const Slider = React.forwardRef<
  React.ElementRef<typeof SliderPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SliderPrimitive.Root> & {
    displayValue?: boolean;
    /** `compact` — craft hairline track for dense popovers. */
    density?: 'default' | 'compact';
  }
>(
  (
    {
      className,
      displayValue = false,
      density = 'default',
      disabled,
      value,
      defaultValue,
      onValueChange,
      ...props
    },
    ref,
  ) => {
    const [internalValue, setInternalValue] = React.useState(
      () => defaultValue?.[0] ?? 0,
    );
    const isControlled = value !== undefined;
    const current = isControlled ? value[0] ?? 0 : internalValue;
    const compact = density === 'compact';

    const handleSliderChange = (newValue: number[]) => {
      if (!isControlled) {
        setInternalValue(newValue[0] ?? 0);
      }
      onValueChange?.(newValue);
    };

    return (
      <div
        className={cn(
          'relative flex w-full items-center',
          disabled && 'cursor-not-allowed opacity-50',
        )}
      >
        <SliderPrimitive.Root
          ref={ref}
          className={cn(
            'relative flex w-full touch-none select-none items-center',
            className,
          )}
          disabled={disabled}
          {...props}
          {...(isControlled
            ? { value, onValueChange: handleSliderChange }
            : {
                defaultValue: defaultValue ?? [internalValue],
                onValueChange: handleSliderChange,
              })}
        >
          {/*
            Default track matches proposal voting (ProgressLine): 12px muted
            pill, ink/paper fill. A space hue does not recolor it.
          */}
          <SliderPrimitive.Track
            className={cn(
              'relative w-full grow overflow-hidden',
              compact
                ? 'h-1 rounded-none bg-foreground/10'
                : 'h-3 min-h-3 rounded-full bg-muted/80 ring-1 ring-inset ring-border/60',
            )}
          >
            <SliderPrimitive.Range
              className={cn(
                'absolute inset-y-0',
                compact
                  ? 'rounded-none bg-[color-mix(in_oklab,var(--space-accent,var(--color-accent-9))_92%,transparent)]'
                  : 'rounded-full bg-accent-12',
              )}
            />
          </SliderPrimitive.Track>
          <SliderPrimitive.Thumb
            className={cn(
              'block focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50',
              compact
                ? 'size-3.5 rounded-none border border-border bg-background shadow-none ring-1 ring-[var(--space-accent,var(--color-accent-9))] focus-visible:ring-1 focus-visible:ring-ring'
                : 'size-4 rounded-full border-2 border-background bg-accent-12 focus-visible:ring-2 focus-visible:ring-foreground focus-visible:ring-offset-2 focus-visible:ring-offset-background',
            )}
          />
        </SliderPrimitive.Root>

        {displayValue && (
          <span
            className={cn('ml-4 text-1 tabular-nums', disabled && 'opacity-50')}
          >
            {Math.round(current)}%
          </span>
        )}
      </div>
    );
  },
);

Slider.displayName = SliderPrimitive.Root.displayName;

export { Slider };

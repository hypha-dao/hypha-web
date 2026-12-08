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
          Track: muted shell. Fill + thumb use `--space-accent` when mirrored
          to :root (DHO), else theme accent-9.
        */}
          <SliderPrimitive.Track
            className={cn(
              'relative w-full grow overflow-hidden',
              compact
                ? 'h-1 rounded-none bg-foreground/10'
                : 'h-3 rounded-full bg-muted/80 ring-1 ring-inset ring-border/60',
            )}
          >
            <SliderPrimitive.Range
              className={cn(
                'absolute h-full',
                compact ? 'rounded-none' : 'rounded-full',
                /* Space-scoped routes mirror `--space-accent` on `:root` */
                'bg-[color-mix(in_oklab,var(--space-accent,var(--color-accent-9))_92%,transparent)]',
              )}
            />
          </SliderPrimitive.Track>
          <SliderPrimitive.Thumb
            className={cn(
              'block bg-background transition-[transform,box-shadow] focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50',
              compact
                ? 'size-3.5 rounded-none border border-border shadow-none ring-1 ring-[var(--space-accent,var(--color-accent-9))] focus-visible:ring-1 focus-visible:ring-ring'
                : cn(
                    'h-3.5 w-3.5 rounded-full border-2 border-background shadow-md',
                    'ring-2 ring-[var(--space-accent,var(--color-accent-9))] ring-offset-2 ring-offset-background',
                    'focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
                  ),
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

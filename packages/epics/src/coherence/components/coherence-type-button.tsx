import { CardButton, CardButtonProps } from '../../common/card-button';
import { DynamicIcon, LucideReactIcon } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { CheckIcon } from 'lucide-react';

export interface CoherenceTypeButtonProps extends CardButtonProps {
  icon: LucideReactIcon;
  onClick: () => void;
}

export const CoherenceTypeButton = ({
  icon,
  title,
  description,
  colorVariant,
  selected,
  className,
  onClick,
  ...rest
}: CoherenceTypeButtonProps) => {
  const textColor = ((variant) => {
    switch (variant) {
      case 'subtle':
        return 'text-foreground';
      case 'accent':
        return 'text-accent-9';
      case 'error':
        return 'text-error-9';
      case 'warn':
        return 'text-warning-11';
      case 'success':
        return 'text-success-11';
      case 'neutral':
        return 'text-neutral-9';
      case 'tension':
        return 'text-tension-10';
      case 'insight':
        return 'text-insight-9';
      default:
        return 'text-neutral-9';
    }
  })(colorVariant);
  return (
    <CardButton
      className={cn('relative p-2.5 md:p-3', className)}
      selected={selected}
      colorVariant={colorVariant}
      onClick={onClick}
      title={description}
      {...rest}
    >
      <div className="flex w-full min-w-0 flex-row items-center gap-2.5 md:items-start md:gap-3">
        <div
          className={cn(
            'flex size-7 shrink-0 items-center justify-center md:size-8',
            textColor,
          )}
        >
          <DynamicIcon
            name={icon}
            size={20}
            className="size-[18px] md:size-5"
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5 pr-4 md:pr-0">
          <span
            className={cn(
              'truncate text-[13px] font-medium leading-tight md:text-2',
              textColor,
            )}
          >
            {title}
          </span>
          <span
            className={cn(
              'hidden text-1 leading-snug md:block',
              colorVariant === 'subtle'
                ? 'text-muted-foreground'
                : 'text-neutral-11',
            )}
          >
            {description}
          </span>
        </div>
      </div>
      {selected ? (
        <CheckIcon
          className={cn(
            'absolute right-2 top-2 size-3.5 md:right-2.5 md:top-2.5 md:size-4',
            textColor,
          )}
          aria-hidden
        />
      ) : null}
    </CardButton>
  );
};

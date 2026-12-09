import clsx from 'clsx';

type Props = {
  children?: React.ReactNode;
  className?: string;
  /**
   * - md: 820 at lg, 1200 at xl (default)
   * - lg: 1200 at lg, 1440 at xl
   * - xl: 1200 from lg up — tablet dual-column without the desktop 2xl jump
   */
  size?: 'sm' | 'md' | 'lg' | 'xl';
};

export const Container = ({ children, size = 'md', className }: Props) => {
  // Tailwind doesn't have a native way to say:
  // "Use screen breakpoint 2xl (1536px), but apply a container max-width of 1100px."
  // So we need to use custom classes for this.
  return (
    <div
      className={clsx(
        'w-full mx-auto px-5',
        'max-w-container-sm md:max-w-container-md',
        size == 'md' && 'lg:max-w-container-lg xl:max-w-container-xl',
        size == 'lg' && 'lg:max-w-container-xl xl:max-w-container-2xl',
        size == 'xl' && 'lg:max-w-container-xl xl:max-w-container-xl',
        className,
      )}
    >
      {children}
    </div>
  );
};

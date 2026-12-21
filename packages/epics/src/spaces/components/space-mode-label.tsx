'use client';

import { useAuthentication } from '@hypha-platform/authentication';
import { Badge } from '@hypha-platform/ui';
import { useTranslations } from 'next-intl';
import clsx from 'clsx';
import { useSpaceMember } from '../hooks/use-space-member';
import { usePathname, useRouter } from 'next/navigation';
import { spaceConfigurationHref } from '../../common/app-navigation-session';

interface SpaceModeLabelProps {
  isSandbox: boolean;
  isDemo: boolean;
  isArchived: boolean;
  configPath?: string;
  /** With `spaceSlug`, the configuration link stays on the screen that is open. */
  lang?: string;
  spaceSlug?: string;
  web3SpaceId?: number;
  /** White label on a cover image. Sticky chrome and a hidden banner stay dark. */
  onHeroBackground?: boolean;
  className?: string;
}

const HERO_LABEL_CLASS =
  '!rounded-none !border-white/70 !bg-transparent !text-white hover:!border-white hover:!bg-transparent hover:!text-white';

const LabelButton = ({
  caption,
  configPath,
  colorVariant = 'accent',
  className,
  onHero = false,
}: {
  caption: string;
  configPath: string;
  colorVariant?: 'accent' | 'error';
  className?: string;
  onHero?: boolean;
}) => {
  const t = useTranslations('Spaces');
  const router = useRouter();
  return (
    <Badge
      className={clsx('flex cursor-pointer', className)}
      colorVariant={colorVariant}
      variant="outline"
      size={1}
      data-space-label=""
      data-space-status={onHero ? undefined : ''}
      role="link"
      title={t('changeSpaceConfiguration')}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        router.push(configPath);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          router.push(configPath);
        }
      }}
      onMouseEnter={() => router.prefetch?.(configPath)}
    >
      {caption}
    </Badge>
  );
};
const LabelBadge = ({
  caption,
  colorVariant = 'accent',
  className,
  onHero = false,
}: {
  caption: string;
  colorVariant?: 'accent' | 'error';
  className?: string;
  onHero?: boolean;
}) => (
  <Badge
    className={clsx('flex', className)}
    colorVariant={colorVariant}
    variant="outline"
    size={1}
    data-space-label=""
    data-space-status={onHero ? undefined : ''}
  >
    {caption}
  </Badge>
);

const MemberLabel = ({
  caption,
  web3SpaceId,
  configPath,
  colorVariant = 'accent',
  className,
  onHero = false,
}: {
  caption: string;
  web3SpaceId: number;
  configPath: string;
  colorVariant?: 'accent' | 'error';
  className?: string;
  onHero?: boolean;
}) => {
  const { isMember } = useSpaceMember({ spaceId: web3SpaceId });
  return isMember ? (
    <LabelButton
      caption={caption}
      configPath={configPath}
      colorVariant={colorVariant}
      className={className}
      onHero={onHero}
    />
  ) : (
    <LabelBadge
      caption={caption}
      colorVariant={colorVariant}
      className={className}
      onHero={onHero}
    />
  );
};

export const SpaceModeLabel = ({
  isSandbox,
  isDemo,
  isArchived,
  configPath,
  lang,
  spaceSlug,
  web3SpaceId,
  onHeroBackground = false,
  className,
}: SpaceModeLabelProps) => {
  const t = useTranslations('Spaces');
  const pathname = usePathname();
  const { isAuthenticated } = useAuthentication();
  const resolvedConfigPath =
    lang && spaceSlug
      ? spaceConfigurationHref(lang, spaceSlug, pathname)
      : configPath;
  const isLive = !isSandbox && !isDemo && !isArchived;
  if (isLive) {
    return null;
  }
  const caption = isSandbox
    ? t('sandbox')
    : isDemo
    ? t('pilot')
    : isArchived
    ? t('archived')
    : '';
  const colorVariant = isArchived ? 'error' : 'accent';
  const labelClassName = onHeroBackground ? HERO_LABEL_CLASS : undefined;
  return (
    <div className={clsx('flex', className)}>
      {isAuthenticated &&
      !!resolvedConfigPath &&
      Number.isFinite(web3SpaceId) ? (
        <MemberLabel
          caption={caption}
          web3SpaceId={web3SpaceId as number}
          configPath={resolvedConfigPath}
          colorVariant={colorVariant}
          className={labelClassName}
          onHero={onHeroBackground}
        />
      ) : (
        <LabelBadge
          caption={caption}
          colorVariant={colorVariant}
          className={labelClassName}
          onHero={onHeroBackground}
        />
      )}
    </div>
  );
};

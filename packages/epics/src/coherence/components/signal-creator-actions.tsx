'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Archive, Pencil } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
} from '@hypha-platform/ui';
import {
  revalidateCoherences,
  useCoherenceMutationsWeb2Rsc,
  useJwt,
} from '@hypha-platform/core/client';
import { useSpaceAccentPortalStyles } from '../../spaces/components/space-accent-portal-context';
import { useIsSignalCreator } from '../hooks/use-is-signal-creator';

type SignalCreatorActionsProps = {
  lang: string;
  spaceSlug: string;
  slug: string;
  creatorId?: number | null;
  archived?: boolean;
  className?: string;
  /** Sits between Edit and Archive. Still shown when the viewer is not the creator. */
  children?: React.ReactNode;
};

/**
 * Edit and Archive for the person who raised the signal. Everyone else sees
 * only `children`. Archiving keeps the signal and removes it from the list.
 */
export function SignalCreatorActions({
  lang,
  spaceSlug,
  slug,
  creatorId,
  archived = false,
  className,
  children,
}: SignalCreatorActionsProps) {
  const t = useTranslations('CoherenceTab');
  const router = useRouter();
  const spaceAccentPortalStyle = useSpaceAccentPortalStyles();
  const isCreator = useIsSignalCreator(creatorId);
  const { jwt } = useJwt();
  const { updateCoherenceBySlug, isUpdatingCoherence } =
    useCoherenceMutationsWeb2Rsc(jwt);
  const [confirmOpen, setConfirmOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  if (!slug) return null;
  if (!isCreator) {
    return children ? <div className={className}>{children}</div> : null;
  }

  const feedHref = `/${lang}/dho/${spaceSlug}/coherence`;

  const handleArchive = async () => {
    setError(null);
    try {
      await updateCoherenceBySlug({ slug, archived: true });
    } catch (archiveError) {
      console.warn('Could not archive signal:', archiveError);
      setError(t('signalArchiveFailed'));
      return;
    }
    setConfirmOpen(false);
    router.push(feedHref);
    void revalidateCoherences(spaceSlug);
  };

  return (
    <div className={className}>
      <Button
        type="button"
        variant="outline"
        colorVariant="neutral"
        onClick={() =>
          router.push(`${feedHref}/edit-signal/${encodeURIComponent(slug)}`)
        }
        data-testid="signal-edit"
      >
        <Pencil className="craft-icon" aria-hidden />
        {t('signalEdit')}
      </Button>
      {children}
      {archived ? null : (
        <Button
          type="button"
          variant="outline"
          colorVariant="neutral"
          onClick={() => {
            setError(null);
            setConfirmOpen(true);
          }}
          data-testid="signal-archive"
        >
          <Archive className="craft-icon" aria-hidden />
          {t('signalArchive')}
        </Button>
      )}

      <AlertDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!isUpdatingCoherence) setConfirmOpen(open);
        }}
      >
        <AlertDialogContent
          style={spaceAccentPortalStyle}
          data-space-accent-scope
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{t('signalArchiveTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t('signalArchiveConfirm')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error ? (
            <p role="alert" className="m-0 text-1 text-error-11">
              {error}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isUpdatingCoherence}>
              {t('signalArchiveCancel')}
            </AlertDialogCancel>
            <Button
              type="button"
              disabled={isUpdatingCoherence}
              onClick={() => void handleArchive()}
              data-testid="signal-archive-confirm"
            >
              {isUpdatingCoherence
                ? t('signalArchiving')
                : t('signalArchiveYes')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

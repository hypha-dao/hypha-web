'use client';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
} from '@hypha-platform/ui';
import type { ScreenshareTakeoverIncoming } from '@hypha-platform/core/client';
import { useTranslations } from 'next-intl';

import { useResolvedMatrixMemberLabel } from './use-resolved-matrix-member-label';

type HumanChatPanelScreenshareTakeoverDialogProps = {
  roomId?: string | null;
  incoming: ScreenshareTakeoverIncoming | null;
  pending: boolean;
  denied: boolean;
  onApprove: (request: ScreenshareTakeoverIncoming) => void;
  onDeny: (request: ScreenshareTakeoverIncoming) => void;
  onCancelPending: () => void;
  onDismissDenied: () => void;
};

function ScreenshareTakeoverIncomingDescription({
  incoming,
  roomId,
}: {
  incoming: ScreenshareTakeoverIncoming;
  roomId?: string | null;
}) {
  const t = useTranslations('HumanChatPanel');
  const name = useResolvedMatrixMemberLabel({
    matrixUserId: incoming.requesterUserId,
    roomId,
    fallbackLabel: incoming.requesterLabel,
  });
  return (
    <AlertDialogDescription>
      {t('callScreenshareTakeoverIncomingBody', {
        name: name || t('unknownMember'),
      })}
    </AlertDialogDescription>
  );
}

export function HumanChatPanelScreenshareTakeoverDialog({
  roomId = null,
  incoming,
  pending,
  denied,
  onApprove,
  onDeny,
  onCancelPending,
  onDismissDenied,
}: HumanChatPanelScreenshareTakeoverDialogProps) {
  const t = useTranslations('HumanChatPanel');

  return (
    <>
      <AlertDialog open={Boolean(incoming)}>
        <AlertDialogContent viewport="full">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('callScreenshareTakeoverIncomingTitle')}
            </AlertDialogTitle>
            {incoming ? (
              <ScreenshareTakeoverIncomingDescription
                incoming={incoming}
                roomId={roomId}
              />
            ) : (
              <AlertDialogDescription>
                {t('callScreenshareTakeoverIncomingBody', {
                  name: t('unknownMember'),
                })}
              </AlertDialogDescription>
            )}
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                if (incoming) onDeny(incoming);
              }}
            >
              {t('callScreenshareTakeoverDeny')}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (incoming) onApprove(incoming);
              }}
            >
              {t('callScreenshareTakeoverApprove')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={pending}>
        <AlertDialogContent viewport="full">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('callScreenshareTakeoverPendingTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('callScreenshareTakeoverPendingBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={onCancelPending}>
              {t('callScreenshareTakeoverCancelRequest')}
            </AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={denied}>
        <AlertDialogContent viewport="full">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('callScreenshareTakeoverDeniedTitle')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('callScreenshareTakeoverDeniedBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button type="button" onClick={onDismissDenied}>
              {t('callScreenshareDismiss')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

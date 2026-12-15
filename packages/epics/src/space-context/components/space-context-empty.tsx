'use client';

import { Button } from '@hypha-platform/ui';
import { Compass } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { SpaceEmptyCard } from '../../common/space-empty-card';
import { useDiscussionEnabled } from '../../common/action-capabilities';

export function SpaceContextEmpty({
  canMutate,
  readOnly = false,
  onStartMission,
}: {
  canMutate: boolean;
  /**
   * Reading only (white label): no description (it promises discussion and
   * agents). Start mission opens the mission's discussion, so it needs one:
   * a member gets it where the delivery's chat engine runs; elsewhere a
   * member restores sections with Add section instead.
   */
  readOnly?: boolean;
  onStartMission: () => void;
}) {
  const t = useTranslations('SpaceContext');
  const discussionEnabled = useDiscussionEnabled();
  const canStart = canMutate && (!readOnly || discussionEnabled);

  return (
    <SpaceEmptyCard
      icon={Compass}
      title={t('empty.title')}
      description={readOnly ? undefined : t('empty.description')}
      action={
        canStart ? (
          <Button type="button" onClick={onStartMission}>
            {t('empty.startMission')}
          </Button>
        ) : null
      }
    />
  );
}

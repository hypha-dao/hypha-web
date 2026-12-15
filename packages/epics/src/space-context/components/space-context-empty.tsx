'use client';

import { Button } from '@hypha-platform/ui';
import { Compass } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { SpaceEmptyCard } from '../../common/space-empty-card';

export function SpaceContextEmpty({
  canMutate,
  readOnly = false,
  onStartMission,
}: {
  canMutate: boolean;
  /**
   * Reading only (white label): no description (it promises discussion and
   * agents) and no start mission, also where the client enabled `compass`
   * or the discussion runs: with no sections the mission is not there to
   * open. A member restores sections with Add section instead.
   */
  readOnly?: boolean;
  onStartMission: () => void;
}) {
  const t = useTranslations('SpaceContext');

  return (
    <SpaceEmptyCard
      icon={Compass}
      title={t('empty.title')}
      description={readOnly ? undefined : t('empty.description')}
      action={
        canMutate && !readOnly ? (
          <Button type="button" onClick={onStartMission}>
            {t('empty.startMission')}
          </Button>
        ) : null
      }
    />
  );
}

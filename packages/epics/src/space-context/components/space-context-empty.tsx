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
  /** Reading only (white label): the description promises discussion and agents. */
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
        canMutate ? (
          <Button type="button" onClick={onStartMission}>
            {t('empty.startMission')}
          </Button>
        ) : null
      }
    />
  );
}

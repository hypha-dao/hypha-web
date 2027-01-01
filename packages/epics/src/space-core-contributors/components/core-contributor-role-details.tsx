'use client';

import {
  coreContributorDisplayName,
  displayCoreContributorToken,
  isCoreContributorCompensationPeriod,
  isCoreContributorTimeCommitmentPercent,
  type CoreContributorRecord,
} from '@hypha-platform/core/client';
import { PersonAvatar } from '../../people/components/person-avatar';
import { useTokens } from '../../treasury/hooks/use-tokens';
import { useFormatter, useTranslations } from 'next-intl';

export function CoreContributorRoleFields({
  role,
}: {
  role: CoreContributorRecord;
}) {
  const t = useTranslations('CoreContributor');
  const format = useFormatter();
  const { tokens } = useTokens({ spaceSlug: role.spaceSlug });
  const startsAt = role.startsAt ? new Date(role.startsAt) : null;
  const endsAt = role.endsAt ? new Date(role.endsAt) : null;
  // Roles saved before time commitment existed have none: the field is left
  // out, never shown as 0% or a placeholder.
  const timeCommitmentPercent = isCoreContributorTimeCommitmentPercent(
    role.timeCommitmentPercent,
  )
    ? role.timeCommitmentPercent
    : null;
  // Both are optional: a role that states none shows no row for it.
  const compensationPeriod = isCoreContributorCompensationPeriod(
    role.compensationPeriod,
  )
    ? role.compensationPeriod
    : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <p className="text-1 text-neutral-11">{t('roleTitle')}</p>
        <p className="text-3 font-medium text-foreground">{role.roleTitle}</p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <p className="text-1 text-neutral-11">{t('duration')}</p>
          <p className="text-2 text-foreground">
            {t('durationValue', {
              value: role.durationValue,
              unit: t(`durationUnits.${role.durationUnit}`),
            })}
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <p className="text-1 text-neutral-11">{t('term')}</p>
          <p className="text-2 text-foreground">
            {startsAt && endsAt
              ? t('termRange', {
                  start: format.dateTime(startsAt, {
                    dateStyle: 'medium',
                  }),
                  end: format.dateTime(endsAt, { dateStyle: 'medium' }),
                })
              : t('termPending')}
          </p>
        </div>
        {timeCommitmentPercent !== null ? (
          <div
            className="flex flex-col gap-1"
            data-testid="core-contributor-time-commitment"
          >
            <p className="text-1 text-neutral-11">{t('timeCommitment')}</p>
            <p className="whitespace-nowrap text-2 text-foreground">
              {t('timeCommitmentValue', { value: timeCommitmentPercent })}
            </p>
          </div>
        ) : null}
        {compensationPeriod !== null ? (
          <div
            className="flex flex-col gap-1"
            data-testid="core-contributor-compensation-period"
          >
            <p className="text-1 text-neutral-11">{t('compensationPeriod')}</p>
            <p className="text-2 text-foreground">
              {t(`periods.${compensationPeriod}`)}
            </p>
          </div>
        ) : null}
      </div>
      {role.payouts.length > 0 ? (
        <div
          className="flex flex-col gap-2"
          data-testid="core-contributor-compensation"
        >
          <p className="text-1 text-neutral-11">{t('compensation')}</p>
          <ul className="flex flex-col gap-1">
            {role.payouts.map((payout) => (
              <li
                key={`${payout.token}-${payout.amount}`}
                className="text-2 text-foreground"
              >
                {t('payoutRow', {
                  amount: payout.amount,
                  token: displayCoreContributorToken(payout.token, tokens),
                })}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="flex flex-col gap-2">
        <p className="text-1 text-neutral-11">{t('responsibilities')}</p>
        <ul className="list-disc space-y-1 pl-5">
          {role.responsibilities.map((item) => (
            <li key={item} className="text-2 text-foreground">
              {item}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function CoreContributorPersonHeader({
  person,
}: {
  person: CoreContributorRecord['person'];
}) {
  const name = coreContributorDisplayName(person);
  return (
    <div className="flex min-w-0 items-center gap-3">
      <PersonAvatar
        size="lg"
        shape="circle"
        showPresence={false}
        avatarSrc={person.avatarUrl ?? undefined}
        userName={name}
        personId={person.id}
      />
      <div className="min-w-0">
        <h1
          className="truncate text-4 font-medium text-foreground"
          style={{ fontFamily: 'var(--font-family-heading)' }}
        >
          {name}
        </h1>
      </div>
    </div>
  );
}

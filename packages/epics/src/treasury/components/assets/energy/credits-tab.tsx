'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { Card, CardContent, CardHeader, CardTitle } from '@hypha-platform/ui';
import { EnergyPersonCard, GridOperatorCard } from './shared';
import { ENERGY_PALETTE } from './energy-palette';
import {
  formatStablecoinMicro,
  UNAVAILABLE,
  resolveEnergyParticipantDisplay,
  resolveEnergyPersonId,
} from './format';
import type { EnergyTabProps } from './energy-tab-props';
import { energyAvatarLoading } from './energy-tab-props';
import {
  EnergyListRevealButton,
  useEnergyListReveal,
} from './energy-list-reveal';

/** `null` amounts failed to load on-chain; they are not zero. */
type Row = {
  address: string;
  toSettleMicro: bigint | null;
  creditMicro: bigint | null;
};

const toBigInt = (value: string | null | undefined) => {
  if (value === null) return null;
  if (!value) return 0n;
  try {
    return BigInt(value);
  } catch {
    return 0n;
  }
};

const toSignedBigInt = (value: string | null | undefined) => {
  if (value === null || value === undefined || value === '') return 0n;
  try {
    return BigInt(value);
  } catch {
    return 0n;
  }
};

const internalToStablecoinMicro = (internal: bigint) => {
  const abs = internal < 0n ? -internal : internal;
  return abs * 10000n;
};

const sortRows = (a: Row, b: Row) => {
  const rank = (row: Row) =>
    (row.toSettleMicro ?? 0n) > 0n ? 2 : (row.creditMicro ?? 0n) > 0n ? 1 : 0;
  const rankDiff = rank(b) - rank(a);
  if (rankDiff !== 0) return rankDiff;

  const magnitude = (row: Row) =>
    (row.toSettleMicro ?? 0n) > 0n
      ? row.toSettleMicro ?? 0n
      : row.creditMicro ?? 0n;
  const aMag = magnitude(a);
  const bMag = magnitude(b);
  if (aMag > bMag) return -1;
  if (aMag < bMag) return 1;
  return 0;
};

export const CreditsTab = ({ data, people, peopleLoading }: EnergyTabProps) => {
  const t = useTranslations('Energy.credits');
  const tShared = useTranslations('Energy.shared');
  const rosterUnavailable = data.memberAddressesOk === false;
  const details = data.memberDetails ?? [];
  const participantProfiles = data.participantProfiles;
  const gridOperator = data.roles?.gridOperator ?? null;
  const gridBalanceUnavailable = data.overview?.gridBalance === null;
  const gridBalanceInternal = toSignedBigInt(data.overview?.gridBalance);

  const rows = React.useMemo(() => {
    const rows: Row[] = details.map((member) => ({
      address: member.address,
      toSettleMicro: toBigInt(member.debtInStablecoin),
      creditMicro: toBigInt(member.creditInStablecoin),
    }));
    rows.sort(sortRows);
    return rows;
  }, [details]);
  const memberList = useEnergyListReveal(rows);

  const gridToSettleMicro =
    gridBalanceInternal > 0n
      ? internalToStablecoinMicro(gridBalanceInternal)
      : 0n;
  const gridReceivableMicro =
    gridBalanceInternal < 0n
      ? internalToStablecoinMicro(gridBalanceInternal)
      : 0n;

  const rosterUnavailableMessage = (
    <p className="text-2 text-muted-foreground">
      {tShared('memberListUnavailable')}
    </p>
  );

  if (rosterUnavailable && !gridOperator) {
    return rosterUnavailableMessage;
  }

  if (!details.length && !gridOperator) {
    return <p className="text-2 text-muted-foreground">{t('noBalances')}</p>;
  }

  // A partial sum would understate what is owed, so any missing amount (or
  // roster) makes the totals unavailable.
  const sumOrNull = (values: (bigint | null)[]) =>
    rosterUnavailable || values.some((value) => value === null)
      ? null
      : values.reduce<bigint>((acc, value) => acc + (value ?? 0n), 0n);
  const totalToSettle = sumOrNull(rows.map((r) => r.toSettleMicro));
  const totalCredit = sumOrNull(rows.map((r) => r.creditMicro));

  const eurcAmount = (micro: bigint) =>
    `${formatStablecoinMicro(micro.toString())} EURC`;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="craft-card border-border/50 p-3 sm:p-4">
          <p className="craft-meta">{t('outstandingToSettle')}</p>
          <p
            className="mt-1 text-[22px] font-light leading-none sm:text-5 sm:font-semibold"
            style={{
              color: ENERGY_PALETTE[4],
              fontFamily: 'var(--font-family-heading)',
            }}
          >
            {formatStablecoinMicro(totalToSettle?.toString())}
          </p>
        </div>
        <div className="craft-card border-border/50 p-3 sm:p-4">
          <p className="craft-meta">{t('claimableCredit')}</p>
          <p
            className="mt-1 text-[22px] font-light leading-none sm:text-5 sm:font-semibold"
            style={{
              color: ENERGY_PALETTE[1],
              fontFamily: 'var(--font-family-heading)',
            }}
          >
            {formatStablecoinMicro(totalCredit?.toString())}
          </p>
        </div>
      </div>

      {gridOperator ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('gridOperator')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <GridOperatorCard
              right={
                <div className="text-right">
                  {gridToSettleMicro > 0n ? (
                    <p
                      className="font-medium"
                      style={{ color: ENERGY_PALETTE[4] }}
                    >
                      {t('toSettle', { amount: eurcAmount(gridToSettleMicro) })}
                    </p>
                  ) : null}
                  {gridReceivableMicro > 0n ? (
                    <p
                      className="font-medium"
                      style={{ color: ENERGY_PALETTE[1] }}
                    >
                      {t('receivable', {
                        amount: eurcAmount(gridReceivableMicro),
                      })}
                    </p>
                  ) : null}
                  {gridBalanceUnavailable ? (
                    <p className="font-medium text-neutral-11">{UNAVAILABLE}</p>
                  ) : gridToSettleMicro === 0n && gridReceivableMicro === 0n ? (
                    <p className="font-medium text-neutral-11">
                      {t('balanced')}
                    </p>
                  ) : null}
                </div>
              }
            />
            <p className="text-1 text-neutral-11">{t('gridOperatorHint')}</p>
          </CardContent>
        </Card>
      ) : null}

      {rosterUnavailable ? (
        rosterUnavailableMessage
      ) : rows.length ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('memberSettlement')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2.5 sm:gap-3">
            {memberList.visible.map((row) => {
              const display = resolveEnergyParticipantDisplay(
                row.address,
                people,
                participantProfiles,
              );
              return (
                <div key={row.address}>
                  <EnergyPersonCard
                    address={row.address}
                    person={people[row.address.toLowerCase()]}
                    personId={resolveEnergyPersonId(
                      row.address,
                      people,
                      participantProfiles,
                    )}
                    displayName={display.displayName}
                    avatarUrl={display.avatarUrl}
                    subtitle={display.subtitle}
                    isLoading={energyAvatarLoading(
                      row.address,
                      peopleLoading,
                      participantProfiles,
                    )}
                    right={
                      <div className="min-w-0 text-right">
                        {row.toSettleMicro === null ||
                        row.creditMicro === null ? (
                          <p className="truncate text-[13px] font-medium text-muted-foreground">
                            {UNAVAILABLE}
                          </p>
                        ) : (
                          <>
                            {row.toSettleMicro > 0n ? (
                              <p
                                className="truncate text-[13px] font-medium leading-snug"
                                style={{ color: ENERGY_PALETTE[4] }}
                              >
                                {t('toSettle', {
                                  amount: eurcAmount(row.toSettleMicro),
                                })}
                              </p>
                            ) : null}
                            {row.creditMicro > 0n ? (
                              <p
                                className="truncate text-[13px] font-medium leading-snug"
                                style={{ color: ENERGY_PALETTE[1] }}
                              >
                                {t('receivable', {
                                  amount: eurcAmount(row.creditMicro),
                                })}
                              </p>
                            ) : null}
                            {row.toSettleMicro === 0n &&
                            row.creditMicro === 0n ? (
                              <p className="truncate text-[13px] font-medium text-muted-foreground">
                                {t('zeroEurc')}
                              </p>
                            ) : null}
                          </>
                        )}
                      </div>
                    }
                  />
                </div>
              );
            })}
            {memberList.canToggle ? (
              <EnergyListRevealButton
                hidden={memberList.hidden}
                expanded={memberList.expanded}
                onToggle={memberList.toggle}
              />
            ) : null}
            <p className="text-[12px] text-muted-foreground">
              {t('balancesHint')}
            </p>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
};

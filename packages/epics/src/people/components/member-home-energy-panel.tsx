'use client';

import { useState } from 'react';
import useSWR from 'swr';
import { useTranslations } from 'next-intl';
import { QRCodeSVG } from 'qrcode.react';
import {
  bankQrPayload,
  memberEnergyHomePath,
  walletQrPayload,
  type MemberEnergyHomeCommunity,
  type MemberEnergyHomeRequestOptions,
  type MemberEnergyHomeResponse,
} from '@hypha-platform/core/energy-home';
import { useJwt } from '@hypha-platform/core/use-jwt';
import { Button, Dialog, DialogContent, DialogTitle } from '@hypha-platform/ui';
import { cn, copyToClipboard } from '@hypha-platform/ui-utils';

function formatKwh(value: number | null, missing: string) {
  if (value == null || !Number.isFinite(value)) return missing;
  return value.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

function EnergyPayDialog({
  community,
  open,
  onOpenChange,
}: {
  community: MemberEnergyHomeCommunity;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useTranslations('MemberHome.energy');
  const bankAvailable = community.bank != null;
  const [method, setMethod] = useState<'wallet' | 'bank'>(
    community.treasuryAddress ? 'wallet' : 'bank',
  );
  const amount = community.settleAmount;
  const walletValue = walletQrPayload(community.treasuryAddress);
  const bankValue = bankQrPayload(community.bank, amount, community.spaceTitle);
  const showingBank = method === 'bank' && bankAvailable;
  const qrValue = showingBank ? bankValue : walletValue;
  const detail = showingBank
    ? community.bank?.iban ?? community.bank?.accountNumber
    : community.treasuryAddress;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogTitle
          className="pr-8 text-3"
          style={{ fontFamily: 'var(--font-family-heading)' }}
        >
          {t('payTitle', { space: community.spaceTitle })}
        </DialogTitle>
        <p className="text-1 text-neutral-11">
          {amount && amount !== '0.00' ? t('amount', { amount }) : t('nothing')}
        </p>
        {bankAvailable && walletValue ? (
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant={method === 'wallet' ? 'default' : 'outline'}
              colorVariant="neutral"
              onClick={() => setMethod('wallet')}
            >
              {t('wallet')}
            </Button>
            <Button
              type="button"
              variant={method === 'bank' ? 'default' : 'outline'}
              colorVariant="neutral"
              onClick={() => setMethod('bank')}
            >
              {t('bank')}
            </Button>
          </div>
        ) : null}
        <p className="text-1 text-neutral-11">
          {showingBank ? t('bankHint') : t('walletHint')}
        </p>
        {qrValue ? (
          <div className="flex justify-center bg-white p-4">
            <QRCodeSVG
              value={qrValue}
              size={180}
              bgColor="#ffffff"
              fgColor="#111111"
              level="M"
            />
          </div>
        ) : (
          <p className="text-1 text-neutral-11">{t('missingPay')}</p>
        )}
        {detail ? (
          <button
            type="button"
            className="break-all text-left text-1 text-neutral-11 underline-offset-2 hover:underline"
            onClick={() => copyToClipboard(detail)}
          >
            {detail}
          </button>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function EnergyCommunityCard({
  community,
}: {
  community: MemberEnergyHomeCommunity;
}) {
  const t = useTranslations('MemberHome.energy');
  const [open, setOpen] = useState(false);
  const missing = t('missing');
  const canSettle =
    community.settleAmount != null && community.settleAmount !== '0.00';
  const hasBills =
    community.oweThisMonth != null || community.oweLastMonth != null;
  const money = (amount: string | null) =>
    amount == null ? missing : t('euros', { amount });

  return (
    <section className="border border-border bg-background p-4">
      <div className="flex items-baseline justify-between gap-4">
        <h2
          className="text-3"
          style={{ fontFamily: 'var(--font-family-heading)' }}
        >
          {t('title')}
        </h2>
        <p className="truncate text-1 tracking-[0.12em] text-neutral-11 uppercase">
          {community.spaceTitle}
        </p>
      </div>
      <p className="mt-3 text-1 tracking-[0.12em] text-neutral-11 uppercase">
        {t('thisMonth')}
      </p>
      <dl className="mt-2 grid gap-2">
        <div className="flex items-start justify-between gap-4">
          <dt className="shrink-0 text-1 text-neutral-11">{t('you')}</dt>
          <dd className="text-right text-1 tabular-nums">
            <div>
              {t('consumed', { kwh: formatKwh(community.youUsedKwh, missing) })}
            </div>
            <div>
              {t('produced', { kwh: formatKwh(community.youMadeKwh, missing) })}
            </div>
          </dd>
        </div>
        <div className="flex items-start justify-between gap-4">
          <dt className="shrink-0 text-1 text-neutral-11">{t('community')}</dt>
          <dd className="text-right text-1 tabular-nums">
            <div>
              {t('consumed', {
                kwh: formatKwh(community.communityUsedKwh, missing),
              })}
            </div>
            <div>
              {t('produced', {
                kwh: formatKwh(community.communityMadeKwh, missing),
              })}
            </div>
          </dd>
        </div>
      </dl>
      <p className="mt-4 text-1 tracking-[0.12em] text-neutral-11 uppercase">
        {t('owe')}
      </p>
      <dl className="mt-2 grid gap-2">
        {hasBills ? (
          <>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-1 text-neutral-11">{t('thisMonth')}</dt>
              <dd className="text-1 tabular-nums">
                {money(community.oweThisMonth)}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-4">
              <dt className="text-1 text-neutral-11">{t('lastMonth')}</dt>
              <dd className="text-1 tabular-nums">
                {money(community.oweLastMonth)}
              </dd>
            </div>
          </>
        ) : (
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-1 text-neutral-11">{t('toSettle')}</dt>
            <dd className="text-1 tabular-nums">
              {money(community.settleAmount)}
            </dd>
          </div>
        )}
      </dl>
      <Button
        type="button"
        className="mt-4 w-full"
        disabled={!canSettle}
        onClick={() => setOpen(true)}
      >
        {canSettle
          ? t('settleAmount', { amount: community.settleAmount ?? '' })
          : t('settled')}
      </Button>
      <EnergyPayDialog
        community={community}
        open={open}
        onOpenChange={setOpen}
      />
    </section>
  );
}

/** Above the 8s route deadline so a late but valid body is not aborted. */
const ENERGY_HOME_TIMEOUT_MS = 12_000;

export function useMemberEnergyCommunities(
  personSlug: string | null | undefined,
  options?: MemberEnergyHomeRequestOptions,
) {
  const { jwt } = useJwt();
  const includeTelemetry = options?.includeTelemetry !== false;
  const endpoint = personSlug
    ? memberEnergyHomePath(personSlug, { includeTelemetry })
    : null;
  const { data, error, isLoading, mutate } = useSWR(
    jwt && endpoint ? [endpoint, jwt] : null,
    async ([path, token]) => {
      const response = await fetch(path, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(ENERGY_HOME_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error('Failed to load energy home');
      }
      return (await response.json()) as MemberEnergyHomeResponse;
    },
    {
      refreshInterval: options?.refreshInterval ?? 0,
      revalidateOnFocus: options?.revalidateOnFocus ?? includeTelemetry,
      shouldRetryOnError: false,
    },
  );

  return {
    communities: data?.communities ?? [],
    isLoading: Boolean(endpoint && jwt && isLoading && data == null),
    error,
    refresh: () => mutate(),
  };
}

export function MemberHomeEnergyPanel({
  personSlug,
  className,
}: {
  personSlug: string;
  className?: string;
}) {
  const { communities } = useMemberEnergyCommunities(personSlug);
  if (communities.length === 0) return null;

  return (
    <div className={cn('flex flex-col gap-4', className)}>
      {communities.map((community) => (
        <EnergyCommunityCard key={community.spaceSlug} community={community} />
      ))}
    </div>
  );
}

import { MobileScreenToggles } from '@hypha-platform/epics';
import { Locale } from '@hypha-platform/i18n';
import { Container, Heading } from '@hypha-platform/ui';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

export type WalletPageTitleKey =
  | 'allYourAssets'
  | 'bankTransfers'
  | 'allYourRewards';

export async function WalletPageFrame({
  children,
  titleKey = 'allYourAssets',
}: {
  lang: Locale;
  children: ReactNode;
  titleKey?: WalletPageTitleKey;
}) {
  const t = await getTranslations('MyWallet');

  return (
    <div className="relative isolate w-full min-w-0 overflow-x-hidden overflow-y-auto">
      {/* Mycelium wash is Home + Space Overview only — not this screen. */}
      <Container className="relative z-[1] flex min-w-0 flex-col gap-4 py-3 sm:py-4 lg:py-5 xl:gap-9 xl:pt-3 xl:pb-9">
        <header className="flex items-center justify-between gap-3 xl:hidden">
          <div className="min-w-0">
            <p className="mb-2 text-1 font-bold uppercase text-foreground">
              {t(titleKey)}
            </p>
            <h1
              className="text-7 leading-tight sm:text-8"
              style={{ fontFamily: 'var(--font-family-heading)' }}
            >
              {t('oneWallet')}
            </h1>
          </div>
          <MobileScreenToggles />
        </header>
        <Heading
          size="9"
          color="secondary"
          weight="medium"
          align="center"
          className="hidden flex-col leading-none xl:flex"
        >
          <span>{t(titleKey)}</span>
          <span>{t('oneWallet')}</span>
        </Heading>
        {children}
      </Container>
    </div>
  );
}

import { getLocale, getTranslations } from 'next-intl/server';

/** An unknown event, or a draft: the two look the same. */
export default async function EventNotFound() {
  const [locale, t] = await Promise.all([
    getLocale(),
    getTranslations('Rsvp.notFound'),
  ]);
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-7 font-semibold">{t('title')}</h1>
      <p className="text-3 text-muted-foreground">{t('help')}</p>
      <a className="text-3 font-medium underline" href={`/${locale}`}>
        {t('home')}
      </a>
    </main>
  );
}

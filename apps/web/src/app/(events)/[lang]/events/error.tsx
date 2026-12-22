'use client';

import { useTranslations } from 'next-intl';

/** The event could not be read, such as when the database does not answer. */
export default function EventError({ reset }: { reset: () => void }) {
  const t = useTranslations('Rsvp');
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-7 font-semibold">{t('loadFailed.title')}</h1>
      <p className="text-3 text-muted-foreground">{t('loadFailed.help')}</p>
      <button
        type="button"
        className="text-3 font-medium underline"
        onClick={() => {
          // The failure was on the server, so the page itself is asked for again.
          reset();
          window.location.reload();
        }}
      >
        {t('tryAgain')}
      </button>
    </main>
  );
}

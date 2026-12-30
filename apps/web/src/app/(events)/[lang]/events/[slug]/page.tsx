import { cache, type ReactNode } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getPublicRsvpEvent } from '@hypha-platform/core/server';
import { loadLocaleMessages } from '@hypha-platform/i18n/messages';
import {
  chromeLocale,
  wantedLangs,
} from '@web/components/event-page/event-langs';
import { EventExport } from '@web/components/event-page/event-export';
import { EventRsvp } from '@web/components/event-page/event-rsvp';
import { fillEventTexts } from '@web/components/hosted-page/fill-event-texts';
import { HostedPageView } from '@web/components/hosted-page/hosted-page-view';
import { prepareHostedPage } from '@web/components/hosted-page/prepare-hosted-page';
import { LocalizedIntlProvider } from '@web/components/localized-intl-provider';
import { readEventPage } from '@web/event-pages';
import { rsvpDb } from '@web/lib/rsvp-http';

// The event can open, close or change at any time.
export const dynamic = 'force-dynamic';

type Props = {
  params: Promise<{ lang: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Null for an unknown event, a draft, and an event without a page. Read once per request. */
const readEvent = cache(async (slug: string, langs: string) => {
  const found = await getPublicRsvpEvent(
    { eventSlug: slug, langs: langs.split(',') },
    { db: rsvpDb() },
  );
  if (!found.ok) return null;
  const event = found.value;
  const page = await readEventPage(event.slug, event.lang);
  if (!page) return null;
  return {
    event,
    pageLang: page.lang,
    ...prepareHostedPage(fillEventTexts(page.html, event, page.lang)),
  };
});

async function load({ params, searchParams }: Props) {
  const [{ lang, slug }, query] = await Promise.all([params, searchParams]);
  const langs = wantedLangs(lang, query.lang);
  return { lang, langs, found: await readEvent(slug, langs.join(',')) };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { found } = await load(props);
  if (!found) return {};
  const { event, meta } = found;
  const { description, robots } = meta;
  const image = meta['og:image'];
  return {
    title: event.title,
    description,
    ...(robots ? { robots } : {}),
    openGraph: {
      type: 'website',
      siteName: 'Hypha',
      title: event.title,
      description,
      ...(image ? { images: [{ url: image, width: 1200, height: 630 }] } : {}),
    },
    twitter: { card: image ? 'summary_large_image' : 'summary' },
  };
}

export default async function EventPage(props: Props) {
  const { lang, langs, found } = await load(props);
  if (!found) notFound();
  const locale = chromeLocale(langs);
  const { messages } = await loadLocaleMessages(locale);
  const inFormLanguage = (content: ReactNode) => (
    <LocalizedIntlProvider locale={locale} messages={{ Rsvp: messages.Rsvp }}>
      {content}
    </LocalizedIntlProvider>
  );
  return (
    <HostedPageView
      shadowHtml={found.shadowHtml}
      lang={found.pageLang}
      organiserExport={inFormLanguage(
        <EventExport eventSlug={found.event.slug} />,
      )}
    >
      {inFormLanguage(
        <EventRsvp event={found.event} langs={langs} homeUrl={`/${lang}`} />,
      )}
    </HostedPageView>
  );
}

import { createTranslator, type AbstractIntlMessages } from 'next-intl';
import { eventTimes, type RsvpEmail } from '@hypha-platform/core/server';
import { loadLocaleMessages } from '@hypha-platform/i18n/messages';
import { routing, type Locale } from '@hypha-platform/i18n/routing';
import {
  button,
  escapeHtml,
  layout,
  muted,
  paragraph,
  paragraphHtml,
  safeHref,
  strong,
  SUPPORT_EMAIL,
} from '@hypha-platform/notifications/template';

/** The site's language for a form's language. */
export const siteLocale = (lang: string): Locale =>
  routing.locales.find((own) => own === lang.toLowerCase().split('-')[0]) ??
  routing.defaultLocale;

async function texts(lang: string) {
  const { locale, messages } = await loadLocaleMessages(siteLocale(lang));
  // The catalog has no type here, so neither have its keys: the tests look for missing texts.
  const t = createTranslator({
    locale,
    messages: messages.Rsvp as AbstractIntlMessages,
  }) as (key: string, values?: Record<string, string>) => string;
  return { locale, t };
}

const footer = (
  t: (key: string, values?: Record<string, string>) => string,
) => ({
  supportHtml: escapeHtml(
    t('email.questions', { email: SUPPORT_EMAIL }),
  ).replace(
    SUPPORT_EMAIL,
    `<a href="mailto:${SUPPORT_EMAIL}">${SUPPORT_EMAIL}</a>`,
  ),
  rights: t('email.rights'),
});

/**
 * Asks whoever owns the address to confirm it. They may not know the guest, so it has nothing the
 * guest wrote, and says that it can be ignored.
 */
export async function renderRsvpEmailLink(
  { title, lang, url }: { title: string; lang: string; url: string },
  appUrl: string,
): Promise<{ subject: string; preheader: string; html: string }> {
  const { locale, t } = await texts(lang);
  const subject = t('email.linkSubject', { title });
  const preheader = t('email.linkIntro', { title });
  const html = layout({
    lang: locale,
    title: subject,
    preheader,
    greeting: null,
    contentHtml: [
      paragraph(preheader),
      button(t('email.linkButton'), url),
      muted(`${escapeHtml(t('email.linkCopy'))}<br />${escapeHtml(url)}`),
      paragraph(t('email.linkIgnore')),
    ].join(''),
    signoff: null,
    footer: footer(t),
    appUrl,
  });
  return { subject, preheader, html };
}

/** Underlined, because the layout shows links in the colour of the text. */
const link = (label: string, url: string) =>
  `<a href="${escapeHtml(
    safeHref(url),
  )}" style="text-decoration:underline">${escapeHtml(label)}</a>`;

/**
 * An RSVP email in the guest's language, with the words of the event page. `guestZone` is the time
 * zone of their browser, if it said one. English for an event in a language the site does not have.
 */
export async function renderRsvpEmail(
  email: RsvpEmail,
  guestZone: string | null,
  appUrl: string,
): Promise<{ subject: string; preheader: string; html: string }> {
  const { locale, t } = await texts(email.lang);
  const { title, firstName: name, calendar } = email;
  const isConfirmation = email.kind === 'confirmation';

  const times = eventTimes(email, guestZone, locale);
  const timeHtml =
    escapeHtml(t('time.event', { date: times.event })) +
    (times.guest ? ` (<i>${escapeHtml(times.guest)}</i>)` : '');

  const joinHtml = email.joinUrl
    ? button(t('saved.join'), email.joinUrl)
    : paragraph(
        t(
          email.attendance === 'recording'
            ? 'email.recordingOnly'
            : 'email.noLink',
        ),
      );
  const calendarHtml = calendar
    ? paragraphHtml(
        [
          escapeHtml(t('calendar.label')),
          link(t('calendar.google'), calendar.googleUrl),
          '·',
          link(t('calendar.other'), calendar.icsUrl),
        ].join(' '),
      )
    : '';

  const subject = t(
    isConfirmation ? 'email.confirmationSubject' : 'email.joinLinkSubject',
    { title },
  );
  const preheader = times.guest
    ? `${times.event} (${times.guest})`
    : times.event;
  const html = layout({
    lang: locale,
    title: subject,
    preheader,
    greeting: isConfirmation
      ? t('saved.title', { name })
      : t('email.joinLinkIntro', { name }),
    contentHtml: [
      paragraphHtml(`${strong(title)}<br />${timeHtml}`),
      isConfirmation
        ? paragraph(t(`saved.attendance.${email.attendance}`))
        : '',
      joinHtml,
      calendarHtml,
      paragraphHtml(link(t('email.page'), email.pageUrl)),
    ].join(''),
    signoff: null,
    footer: footer(t),
    appUrl,
  });
  return { subject, preheader, html };
}

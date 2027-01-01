'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Mail, XCircle } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { RSVP_TIME_ZONE_HEADER } from '@hypha-platform/core/rsvp';
import { Button, Container } from '@hypha-platform/ui';

type Shown = { title: string; email: string; contactConsent: boolean };
type State =
  | { status: 'loading' }
  | ({ status: 'ready' | 'confirming' | 'done' } & Shown)
  | { status: 'error'; reason: 'expired' | 'invalid' | 'failed' };

const ICONS = {
  loading: Loader2,
  confirming: Loader2,
  ready: Mail,
  done: CheckCircle2,
  error: XCircle,
};

/**
 * Where the link in the confirmation email leads. Opening it saves nothing, because mail scanners
 * open links too: the owner of the address presses the button.
 */
export function VerifyEventEmail({
  eventSlug,
  token,
}: {
  eventSlug: string;
  token: string;
}) {
  const t = useTranslations('Rsvp.confirmEmail');
  const lang = useLocale();
  const [state, setState] = useState<State>({ status: 'loading' });

  const ask = useCallback(
    async (confirm: boolean): Promise<State> => {
      if (!eventSlug || !token) return { status: 'error', reason: 'invalid' };
      try {
        const response = await fetch(
          `/api/v1/rsvp/${encodeURIComponent(eventSlug)}/email-confirmation`,
          {
            method: 'POST',
            cache: 'no-store',
            headers: {
              'Content-Type': 'application/json',
              [RSVP_TIME_ZONE_HEADER]:
                Intl.DateTimeFormat().resolvedOptions().timeZone ?? '',
            },
            body: JSON.stringify({ token, lang, confirm }),
          },
        );
        const body = await response.json();
        if (body.ok)
          return {
            status: body.state,
            title: body.title,
            email: body.email,
            contactConsent: body.contactConsent,
          };
        const known = body.reason === 'expired' || body.reason === 'invalid';
        return { status: 'error', reason: known ? body.reason : 'failed' };
      } catch {
        return { status: 'error', reason: 'failed' };
      }
    },
    [eventSlug, lang, token],
  );

  useEffect(() => {
    let left = false;
    void ask(false).then((next) => {
      if (!left) setState(next);
    });
    return () => {
      left = true;
    };
  }, [ask]);

  const confirm = async (shown: Shown) => {
    setState({ ...shown, status: 'confirming' });
    setState(await ask(true));
  };

  const { status } = state;
  const Icon = ICONS[status];
  const busy = status === 'loading' || status === 'confirming';
  const title =
    state.status === 'error'
      ? t(`${state.reason}Title`)
      : t(status === 'done' ? 'doneTitle' : 'title');
  return (
    <Container className="flex min-h-[60vh] flex-col items-center justify-center gap-4 py-16 text-center">
      <Icon
        aria-hidden="true"
        className={`h-10 w-10 ${
          busy
            ? 'animate-spin text-muted-foreground'
            : status === 'done'
            ? 'text-success-11'
            : status === 'error'
            ? 'text-destructive'
            : 'text-muted-foreground'
        }`}
      />
      <div role="status" className="flex flex-col items-center gap-4">
        <h1 className="text-3 font-semibold text-foreground">{title}</h1>
        <p className="max-w-md break-words text-2 text-muted-foreground">
          {state.status === 'loading'
            ? t('loading')
            : state.status === 'error'
            ? t(state.reason)
            : t(status === 'done' ? 'done' : 'question', {
                title: state.title,
                email: state.email,
              })}
        </p>
        {'contactConsent' in state && state.contactConsent ? (
          <p className="max-w-md text-2 text-muted-foreground">
            {t('consent')}
          </p>
        ) : null}
      </div>
      {state.status === 'ready' || state.status === 'confirming' ? (
        <Button
          type="button"
          colorVariant="accent"
          disabled={busy}
          onClick={() => void confirm(state)}
        >
          {t('confirm')}
        </Button>
      ) : null}
      {eventSlug && (status === 'done' || status === 'error') ? (
        <a
          className="text-2 text-accent-11 underline"
          href={`/${lang}/events/${encodeURIComponent(eventSlug)}`}
        >
          {t('eventPage')}
        </a>
      ) : null}
    </Container>
  );
}

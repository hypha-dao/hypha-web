'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Info,
} from 'lucide-react';
import { Button } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import {
  APP_HINT_KEYS,
  APP_NAMES,
  CHATGPT_APP_NAME,
  CONNECT_AGENT_APPS,
  manageAppsLink,
  stepsFor,
  type ConnectAgentAppId,
  type StepAction,
} from './builders';
import { ConnectAgentMark } from './connect-agent-mark';
import { copyText } from './copy-text';

/** Where the person is: the app list, or one card of one app. */
export type ConnectAgentView =
  | { kind: 'pick' }
  | { kind: 'step'; app: ConnectAgentAppId; index: number };

export const CONNECT_AGENT_PICK: ConnectAgentView = { kind: 'pick' };

/** How long "Copied" shows before the next card slides in. */
const ADVANCE_MS = 700;

/**
 * "Connect your agent": pick an AI app, then one card per step, each with one action (copy, or open
 * a link) that moves on to the next card. Back goes to the previous one. The view lives in the
 * parent so it survives closing and reopening the panel. TEMPORARY pilot feature (#2717).
 */
export function ConnectAgentPanel({
  mcpUrl,
  authUrl,
  lang,
  view,
  onViewChange,
}: {
  mcpUrl: string;
  authUrl: string;
  lang?: string;
  view: ConnectAgentView;
  onViewChange: (view: ConnectAgentView) => void;
}) {
  const t = useTranslations('ConnectAgent');
  const [direction, setDirection] = React.useState<'forward' | 'back'>(
    'forward',
  );
  const [infoOpen, setInfoOpen] = React.useState(false);
  /** The action that was just done: `copied`, or `failed` when the browser refused to copy. */
  const [feedback, setFeedback] = React.useState<{
    key: string;
    state: 'copied' | 'failed';
  } | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const heading = React.useRef<HTMLHeadingElement>(null);
  const viewKey = view.kind === 'pick' ? 'pick' : `${view.app}-${view.index}`;
  // A copy can finish after the person moved on or closed the panel; it must then change nothing.
  const mounted = React.useRef(true);
  const currentKey = React.useRef(viewKey);
  currentKey.current = viewKey;
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(timer.current);
    };
  }, []);
  React.useEffect(() => {
    setFeedback(null);
    // After a card slides in, a screen reader starts reading at its title.
    heading.current?.focus({ preventScroll: true });
  }, [viewKey]);

  const go = (next: ConnectAgentView, dir: 'forward' | 'back') => {
    clearTimeout(timer.current);
    setDirection(dir);
    onViewChange(next);
  };

  const steps = view.kind === 'step' ? stepsFor(view.app, mcpUrl) : [];
  const last = view.kind === 'step' && view.index >= steps.length - 1;
  const advance = () => {
    if (view.kind !== 'step' || last) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () =>
        go({ kind: 'step', app: view.app, index: view.index + 1 }, 'forward'),
      ADVANCE_MS,
    );
  };

  const doCopy = async (key: string, value: string) => {
    const startedOn = viewKey;
    const ok = await copyText(value);
    if (!mounted.current || currentKey.current !== startedOn) return;
    setFeedback({ key, state: ok ? 'copied' : 'failed' });
    if (ok) advance();
  };

  const manage = (
    <a
      href={manageAppsLink(authUrl, lang)}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
    >
      {t('manage')}
      <ArrowUpRight className="size-3.5" strokeWidth={1.5} aria-hidden />
    </a>
  );

  /** Bottom strip: the connected apps link, and (on a step) a way to skip ahead. */
  const footer = (right?: React.ReactNode) => (
    <div className="flex items-center justify-between gap-3 border-t border-border/70 bg-background px-4 py-2.5">
      {manage}
      {right}
    </div>
  );

  const slide = cn(
    'flex flex-col animate-in fade-in-0 duration-200 motion-reduce:animate-none',
    direction === 'forward' ? 'slide-in-from-right-4' : 'slide-in-from-left-4',
  );

  if (view.kind === 'pick') {
    return (
      <div key={viewKey} className={slide}>
        <div className="flex items-start gap-3 px-4 pb-3 pt-4">
          <ConnectAgentMark className="mt-0.5 h-6 w-6" />
          <div className="min-w-0 flex-1">
            <h2
              ref={heading}
              tabIndex={-1}
              className="text-3 font-medium leading-tight tracking-[-0.02em] outline-none [font-family:var(--font-family-heading)]"
            >
              {t('title')}
            </h2>
            <p className="mt-1 text-1 leading-snug text-muted-foreground">
              {t('subtitle')}
            </p>
          </div>
          <button
            type="button"
            aria-label={t('moreInfo')}
            aria-expanded={infoOpen}
            onClick={() => setInfoOpen((open) => !open)}
            className="-mr-1 -mt-0.5 inline-flex size-7 shrink-0 items-center justify-center text-neutral-10 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <Info className="size-4" strokeWidth={1.5} aria-hidden />
          </button>
        </div>
        {infoOpen ? (
          <p className="mx-4 mb-3 border border-border bg-background p-3 text-1 leading-snug text-muted-foreground">
            {t('info')}
          </p>
        ) : null}
        <ul className="border-t border-border/70">
          {CONNECT_AGENT_APPS.map((app) => {
            const name = app === 'other' ? t('apps.other') : APP_NAMES[app];
            return (
              <li
                key={app}
                className="border-b border-border/70 last:border-b-0"
              >
                <button
                  type="button"
                  onClick={() => go({ kind: 'step', app, index: 0 }, 'forward')}
                  className="flex h-10 w-full items-center gap-3 px-4 text-left transition-colors hover:bg-background-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="min-w-0 flex-1 truncate text-2 font-medium">
                    {name}
                  </span>
                  <span className="shrink-0 text-1 text-muted-foreground">
                    {t(APP_HINT_KEYS[app])}
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-neutral-10"
                    strokeWidth={1.5}
                    aria-hidden
                  />
                </button>
              </li>
            );
          })}
        </ul>
        {footer()}
      </div>
    );
  }

  const step = steps[view.index]!;
  const appName = view.app === 'other' ? t('apps.other') : APP_NAMES[view.app];
  const actionKey = (kind: string) => `${viewKey}-${kind}`;
  const fb = (key: string) => (feedback?.key === key ? feedback.state : null);

  /** A card text: `{name}` is the fixed app name, `<b>` marks what to type or look for. */
  const rich = (key: string) =>
    t.rich(key, {
      name: CHATGPT_APP_NAME,
      b: (chunks) => (
        <strong className="font-medium text-foreground">{chunks}</strong>
      ),
    });

  const copyValue = (action: Extract<StepAction, { kind: 'copy' }>) =>
    action.valueKey ? t(action.valueKey) : action.value;

  const renderAction = (action: StepAction) => {
    if (action.kind === 'next') {
      return (
        <Button
          type="button"
          onClick={() =>
            go(
              { kind: 'step', app: view.app, index: view.index + 1 },
              'forward',
            )
          }
        >
          {t(action.labelKey)}
        </Button>
      );
    }
    if (action.kind === 'link') {
      const external = /^https?:/.test(action.href);
      return (
        <Button asChild>
          <a
            href={action.href}
            {...(external
              ? { target: '_blank', rel: 'noopener noreferrer' }
              : {})}
            onClick={advance}
          >
            {t(action.labelKey)}
            {external ? (
              <ArrowUpRight
                className="size-3.5"
                strokeWidth={1.5}
                aria-hidden
              />
            ) : null}
          </a>
        </Button>
      );
    }
    const key = actionKey('copy');
    const state = fb(key);
    return (
      <Button type="button" onClick={() => void doCopy(key, copyValue(action))}>
        {state === 'copied' ? (
          <>
            <Check className="size-3.5" strokeWidth={2} aria-hidden />
            {t('copied')}
          </>
        ) : (
          t(action.labelKey)
        )}
      </Button>
    );
  };

  const shown =
    step.action.kind === 'copy'
      ? step.action.display === 'text'
        ? { value: copyValue(step.action), mono: false }
        : { value: copyValue(step.action), mono: true }
      : null;

  const canSkip = !last && step.action.kind !== 'next';

  return (
    <div key={viewKey} className={slide}>
      <div className="flex items-center justify-between gap-2 px-4 pt-3">
        <button
          type="button"
          onClick={() =>
            go(
              view.index === 0
                ? CONNECT_AGENT_PICK
                : { kind: 'step', app: view.app, index: view.index - 1 },
              'back',
            )
          }
          className="-ml-1 inline-flex items-center gap-0.5 text-1 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <ChevronLeft className="size-4" strokeWidth={1.5} aria-hidden />
          {t('back')}
        </button>
        <span className="sr-only">
          {t('stepOf', { current: view.index + 1, total: steps.length })}
        </span>
        <div className="flex items-center gap-1" aria-hidden>
          {steps.map((_, i) => (
            <span
              key={i}
              className={cn(
                'h-[3px] w-6',
                i <= view.index ? 'bg-foreground' : 'bg-border',
              )}
            />
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-2.5 px-4 pb-4 pt-3">
        <p className="text-1 font-medium uppercase tracking-[0.1em] text-muted-foreground">
          {appName}
        </p>
        <h2
          ref={heading}
          tabIndex={-1}
          className="text-3 font-medium leading-tight tracking-[-0.02em] outline-none [font-family:var(--font-family-heading)]"
        >
          {t(step.titleKey)}
        </h2>
        <p className="text-2 leading-snug text-muted-foreground">
          {rich(step.bodyKey)}
        </p>
        {step.listKeys ? (
          <ol className="list-decimal space-y-1 pl-5 text-2 leading-snug text-muted-foreground">
            {step.listKeys.map((key) => (
              <li key={key}>{rich(key)}</li>
            ))}
          </ol>
        ) : null}
        {shown ? (
          <div className="relative">
            <pre
              tabIndex={0}
              className={cn(
                'max-h-32 overflow-auto whitespace-pre-wrap break-words border border-border bg-background p-2.5 text-1 leading-snug text-foreground',
                shown.mono ? 'pr-9 [font-family:var(--font-family-code)]' : '',
              )}
            >
              {shown.value}
            </pre>
            {shown.mono ? (
              <Copy
                className="absolute right-2.5 top-2.5 size-3.5 text-neutral-10"
                strokeWidth={1.5}
                aria-hidden
              />
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-col gap-2" aria-live="polite">
          {renderAction(step.action)}
          {step.alternative ? (
            <Button
              type="button"
              variant="outline"
              onClick={() =>
                void doCopy(actionKey('alt'), step.alternative!.value)
              }
            >
              {fb(actionKey('alt')) === 'copied'
                ? t('copied')
                : t(step.alternative.labelKey)}
            </Button>
          ) : null}
          {fb(actionKey('copy')) === 'failed' ||
          fb(actionKey('alt')) === 'failed' ? (
            <>
              <p role="alert" className="text-1 text-warning-11">
                {t('copyFailed')}
              </p>
              {step.alternative && fb(actionKey('alt')) === 'failed' ? (
                <pre
                  tabIndex={0}
                  className="max-h-32 overflow-auto whitespace-pre-wrap break-words border border-border bg-background p-2.5 text-1 leading-snug text-foreground [font-family:var(--font-family-code)]"
                >
                  {step.alternative.value}
                </pre>
              ) : null}
            </>
          ) : null}
        </div>
        {last ? (
          <p className="text-1 text-muted-foreground">{t('afterTry')}</p>
        ) : null}
      </div>
      {footer(
        canSkip ? (
          <button
            type="button"
            onClick={() =>
              go(
                { kind: 'step', app: view.app, index: view.index + 1 },
                'forward',
              )
            }
            className="text-1 text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            {t('skip')}
          </button>
        ) : undefined,
      )}
    </div>
  );
}

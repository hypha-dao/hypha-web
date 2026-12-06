'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { Check, ChevronDown, UserPlus } from 'lucide-react';
import { localeMetadata } from '@hypha-platform/i18n/client';
import {
  shareInvitePath,
  SPACE_INVITE_LOCALES,
  type SpaceInviteLayout,
  type SpaceInviteLocale,
  type SpaceInviteTheme,
} from '@hypha-platform/core/space/invite-link';
import { useJwt, useSpaceBySlug } from '@hypha-platform/core/client';
import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';

import {
  LayoutModeMenuContent,
  LayoutModeValue,
} from '../../common/layout-context-switch';
import { ActionGate } from '../../common/action-capabilities';
import { useSpaceMember } from '../../spaces';
import { PersonAvatar } from './person-avatar';

type PersonHit = {
  id: number;
  name: string | null;
  surname: string | null;
  nickname: string | null;
  avatarUrl: string | null;
};

function personLabel(person: PersonHit) {
  const full = [person.name, person.surname].filter(Boolean).join(' ').trim();
  return full || person.nickname || String(person.id);
}

function InviteField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="grid gap-1">
      <span className="text-1 text-neutral-11">{label}</span>
      {children}
    </label>
  );
}

export function SpaceMemberInviteButton({
  spaceSlug,
  lang,
  web3SpaceId,
  variant = 'default',
  open: openProp,
  onOpenChange,
  hideTrigger = false,
}: {
  spaceSlug: string;
  lang: string;
  web3SpaceId?: number;
  /** `hero` and `chrome` sit in the space header. `default` is the members screen. */
  variant?: 'default' | 'hero' | 'chrome';
  /** Controlled dialog. The profile menu opens this after the menu closes. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Dialog only. The profile menu supplies its own row. */
  hideTrigger?: boolean;
}) {
  const t = useTranslations('MembersTab');
  const { jwt } = useJwt();
  const { resolvedTheme } = useTheme();
  const { space } = useSpaceBySlug(spaceSlug);
  const { isMember, isMemberLoading } = useSpaceMember({
    spaceId: typeof web3SpaceId === 'number' ? web3SpaceId : undefined,
  });
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = openProp ?? uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (openProp === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  const [origin, setOrigin] = useState('');
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [copyError, setCopyError] = useState(false);
  const [layout, setLayout] = useState<SpaceInviteLayout>('focus');
  const [language, setLanguage] = useState<SpaceInviteLocale>('en');
  const [appearance, setAppearance] = useState<SpaceInviteTheme>('dark');
  const openedRef = useRef(false);
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<PersonHit[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [searching, setSearching] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [messageError, setMessageError] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (open && !openedRef.current) {
      setLayout('focus');
      const nextLang = SPACE_INVITE_LOCALES.find((code) => code === lang);
      setLanguage(nextLang ?? 'en');
      setAppearance(resolvedTheme === 'light' ? 'light' : 'dark');
    }
    openedRef.current = open;
  }, [open, lang, resolvedTheme]);

  useEffect(() => {
    if (!copiedUrl) return;
    const handle = window.setTimeout(() => setCopiedUrl(null), 2000);
    return () => window.clearTimeout(handle);
  }, [copiedUrl]);

  useEffect(() => {
    if (!open || !jwt || query.trim().length < 2) {
      setPeople([]);
      setSearching(false);
      return;
    }
    const handle = window.setTimeout(() => {
      const term = query.trim();
      setSearching(true);
      void fetch(`/api/v1/people/search?q=${encodeURIComponent(term)}`, {
        headers: { Authorization: `Bearer ${jwt}` },
      })
        .then(async (response) => {
          if (!response.ok) return [];
          const body = (await response.json()) as { people?: PersonHit[] };
          return body.people ?? [];
        })
        .then((next) => {
          setPeople(next);
          setSelectedId((current) => {
            if (next.length === 1) return next[0]?.id ?? null;
            if (
              current != null &&
              next.some((person) => person.id === current)
            ) {
              return current;
            }
            return null;
          });
        })
        .catch(() => {
          setPeople([]);
          setSelectedId(null);
        })
        .finally(() => {
          setSearching(false);
        });
    }, 250);
    return () => window.clearTimeout(handle);
  }, [jwt, open, query]);

  function closeDialog(next: boolean) {
    setOpen(next);
    if (next) return;
    setQuery('');
    setPeople([]);
    setSelectedId(null);
    setSearching(false);
    setMessage(null);
    setMessageError(false);
    setCopiedUrl(null);
    setCopyError(false);
  }

  function changeDefaults(update: () => void) {
    update();
    setCopiedUrl(null);
    setCopyError(false);
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(url);
      setCopyError(false);
    } catch {
      setCopiedUrl(null);
      setCopyError(true);
    }
  }

  async function sendInvite() {
    if (!jwt || selectedId == null) return;
    setSending(true);
    setMessage(null);
    try {
      const response = await fetch(
        `/api/v1/spaces/${encodeURIComponent(spaceSlug)}/member-invites`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${jwt}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            personId: selectedId,
            lang: language,
            layout,
            theme: appearance,
          }),
        },
      );
      if (response.ok) {
        setMessageError(false);
        setMessage(t('inviteSent'));
        setSelectedId(null);
        setQuery('');
        setPeople([]);
        return;
      }
      const body = (await response.json().catch(() => null)) as {
        reason?: string;
      } | null;
      setMessageError(true);
      if (body?.reason === 'already-member') {
        setMessage(t('inviteAlreadyMember'));
      } else if (body?.reason === 'self') {
        setMessage(t('inviteSelf'));
      } else if (body?.reason === 'not-member') {
        setMessage(t('inviteNotMember'));
      } else {
        setMessage(t('inviteError'));
      }
    } catch {
      setMessageError(true);
      setMessage(t('inviteError'));
    } finally {
      setSending(false);
    }
  }

  if (
    (hideTrigger || variant !== 'default') &&
    (isMemberLoading || !isMember)
  ) {
    return null;
  }

  const spaceTitle = space?.title?.trim() || spaceSlug;
  const sharePath = shareInvitePath({
    spaceSlug,
    layout,
    lang: language,
    theme: appearance,
  });
  const shareUrl = origin ? `${origin}${sharePath}` : '';
  const copied = copiedUrl != null && copiedUrl === shareUrl;
  const showEmpty =
    !searching && query.trim().length >= 2 && people.length === 0 && !message;

  const trigger =
    variant === 'default' ? (
      <Button
        type="button"
        variant="outline"
        colorVariant="neutral"
        onClick={() => setOpen(true)}
      >
        {t('inviteMember')}
      </Button>
    ) : (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          'inline-flex h-4 shrink-0 items-center gap-1.5 bg-transparent p-0 text-1 font-medium leading-4 me-3 transition-opacity hover:opacity-80',
          variant === 'hero' ? 'text-white' : 'text-foreground',
        )}
      >
        <UserPlus className="size-4" strokeWidth={1.75} aria-hidden />
        <span className="max-sm:sr-only">{t('inviteMember')}</span>
      </button>
    );

  return (
    <>
      {hideTrigger ? null : (
        <ActionGate
          kind="member-action"
          fullAppPath={`/${lang}/dho/${spaceSlug}/members`}
          label={t('inviteMember')}
        >
          {trigger}
        </ActionGate>
      )}
      <Dialog open={open} onOpenChange={closeDialog}>
        <DialogContent className="gap-5 sm:max-w-lg">
          <DialogTitle
            className="pr-8 text-3"
            style={{ fontFamily: 'var(--font-family-heading)' }}
          >
            {t('inviteLinkTitle', { space: spaceTitle })}
          </DialogTitle>
          <p className="text-1 text-neutral-11">{t('inviteLinkHelp')}</p>
          {shareUrl ? (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <Input
                readOnly
                value={shareUrl}
                aria-label={t('inviteLinkLabel')}
                className="min-w-0"
                onFocus={(event) => event.currentTarget.select()}
              />
              <Button
                type="button"
                className="w-full shrink-0 sm:w-auto"
                onClick={() => {
                  void copyLink(shareUrl);
                }}
              >
                {copied ? t('inviteLinkCopied') : t('inviteLinkCopy')}
              </Button>
            </div>
          ) : null}
          {copyError ? (
            <p className="text-1 text-error-11" role="alert">
              {t('inviteLinkCopyError')}
            </p>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <InviteField label={t('inviteLinkLayout')}>
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={t('inviteLinkLayout')}
                    className="flex h-10 w-full items-center justify-between gap-2 rounded-md border border-border bg-neutral-1 px-3 py-2 text-2 focus-visible:border-foreground focus-visible:outline-none data-[state=open]:border-foreground"
                  >
                    <LayoutModeValue mode={layout} />
                    <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  side="bottom"
                  sideOffset={6}
                  collisionPadding={12}
                  className="z-[120] min-w-[10.5rem] border border-border/90 bg-popover px-1 py-1 text-popover-foreground shadow-xl"
                >
                  <LayoutModeMenuContent
                    mode={layout}
                    onSelect={(item) => changeDefaults(() => setLayout(item))}
                  />
                </DropdownMenuContent>
              </DropdownMenu>
            </InviteField>
            <InviteField label={t('inviteLinkLanguage')}>
              <Select
                value={language}
                onValueChange={(value) =>
                  changeDefaults(() => setLanguage(value as SpaceInviteLocale))
                }
              >
                <SelectTrigger aria-label={t('inviteLinkLanguage')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SPACE_INVITE_LOCALES.map((code) => (
                    <SelectItem key={code} value={code}>
                      {localeMetadata[code].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </InviteField>
            <InviteField label={t('inviteLinkAppearance')}>
              <Select
                value={appearance}
                onValueChange={(value) =>
                  changeDefaults(() => setAppearance(value as SpaceInviteTheme))
                }
              >
                <SelectTrigger aria-label={t('inviteLinkAppearance')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="light">{t('inviteLinkLight')}</SelectItem>
                  <SelectItem value="dark">{t('inviteLinkDark')}</SelectItem>
                </SelectContent>
              </Select>
            </InviteField>
          </div>
          <div className="h-px w-full bg-border" role="separator" />
          <p className="text-1 text-neutral-11">{t('inviteExisting')}</p>
          <Input
            type="search"
            value={query}
            placeholder={t('inviteSearch')}
            aria-label={t('inviteSearch')}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedId(null);
              setMessage(null);
            }}
          />
          {searching ? (
            <p className="text-1 text-neutral-11">{t('loading')}</p>
          ) : null}
          {people.length > 0 ? (
            <ul className="grid max-h-64 gap-1 overflow-y-auto">
              {people.map((person) => {
                const selected = person.id === selectedId;
                const label = personLabel(person);
                return (
                  <li key={person.id}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => {
                        setSelectedId(person.id);
                        setMessage(null);
                      }}
                      className={cn(
                        'flex w-full items-center gap-3 px-2 py-2 text-left',
                        selected ? 'bg-accent-2' : 'hover:bg-accent-2',
                      )}
                    >
                      <PersonAvatar
                        avatarSrc={person.avatarUrl ?? undefined}
                        userName={label}
                        size="sm"
                        shape="circle"
                        personId={person.id}
                      />
                      <span className="min-w-0 flex-1 truncate text-2">
                        {label}
                      </span>
                      <Check
                        aria-hidden
                        className={cn(
                          'size-4 shrink-0',
                          selected ? 'opacity-100' : 'opacity-0',
                        )}
                      />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {showEmpty ? (
            <p className="text-1 text-neutral-11">{t('inviteNone')}</p>
          ) : null}
          <Button
            type="button"
            className="w-full"
            disabled={selectedId == null || sending || !jwt}
            onClick={() => {
              void sendInvite();
            }}
          >
            {t('inviteSend')}
          </Button>
          {people.length > 1 && selectedId == null ? (
            <p className="text-1 text-neutral-11">{t('invitePick')}</p>
          ) : null}
          {message ? (
            <p
              className={
                messageError ? 'text-1 text-error-11' : 'text-1 text-neutral-11'
              }
              role={messageError ? 'alert' : 'status'}
            >
              {message}
            </p>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

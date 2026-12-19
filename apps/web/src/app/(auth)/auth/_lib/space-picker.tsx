'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { Search } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage, Input } from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { MAX_SPACE_GRANTS } from '@hypha-platform/auth-server/client';
import { ChoiceTile } from './choice';
import { Info } from './info';

export type PickerSpace = {
  id: number;
  title: string;
  slug: string;
  logoUrl: string | null;
};

/** Above this many spaces the list gets a filter. */
const FILTER_FROM = 6;

/**
 * Which spaces an app may use. "All my spaces" (spaces joined later included) is a tile on top of
 * the person's spaces; while it is on, the list shows what "all" covers and is locked. Turning it
 * off lets the person pick spaces one by one. Used by the consent page and the connected-apps page;
 * the caller owns the state. `pickerSpaces` null = the person's spaces could not be loaded; turning
 * "all" off then stays possible only when a stored list is being kept (`keptUnlisted`).
 */
export function SpacePicker({
  title,
  name,
  pickerSpaces,
  mode,
  onModeChange,
  chosen,
  onChosenChange,
  keptUnlisted,
}: {
  title: string;
  /** Unique per picker on the page (labels the list). */
  name: string;
  pickerSpaces: PickerSpace[] | null;
  mode: 'all' | 'spaces';
  onModeChange: (mode: 'all' | 'spaces') => void;
  chosen: Set<number>;
  onChosenChange: (chosen: Set<number>) => void;
  keptUnlisted: boolean;
}) {
  const t = useTranslations('AuthServer');
  const [filter, setFilter] = React.useState('');
  const all = mode === 'all';
  const overLimit = (pickerSpaces?.length ?? 0) > MAX_SPACE_GRANTS;
  const canChooseSpaces = Boolean(pickerSpaces) || keptUnlisted;
  const needle = filter.trim().toLowerCase();
  const visibleSpaces = (pickerSpaces ?? []).filter(
    (x) =>
      !needle ||
      x.title.toLowerCase().includes(needle) ||
      x.slug.toLowerCase().includes(needle),
  );
  const toggleSpace = (id: number, on: boolean) => {
    if (on && chosen.size >= MAX_SPACE_GRANTS) return;
    const next = new Set(chosen);
    if (on) next.add(id);
    else next.delete(id);
    onChosenChange(next);
  };
  const titleId = `${name}-title`;

  return (
    <section className="flex flex-col gap-2" aria-labelledby={titleId}>
      <div className="flex items-center justify-between gap-2">
        <h2 id={titleId} className="text-3 font-medium text-foreground">
          {title}
        </h2>
        <Info className="-mr-1.5" subject={title}>
          {/* Only the two options are a list; the rest reads as short paragraphs. */}
          <div className="flex flex-col gap-2">
            <ul className="flex list-disc flex-col gap-1.5 pl-4 marker:text-neutral-9">
              <li>
                <span className="font-medium">
                  {t('consent.spaces.all.title')}:
                </span>{' '}
                {t('consent.spaces.all.detail')}
              </li>
              <li>
                <span className="font-medium">
                  {t('consent.spaces.explicit.title')}:
                </span>{' '}
                {t('consent.spaces.explicit.meaning')}
              </li>
            </ul>
            <p>{t('consent.spaces.explicit.publicDetails')}</p>
            <p>{t('consent.spaces.note')}</p>
          </div>
        </Info>
      </div>

      <ChoiceTile
        checked={all}
        // With nothing to choose from, "all" cannot be turned off.
        disabled={all && !canChooseSpaces}
        onCheckedChange={(on) => onModeChange(on ? 'all' : 'spaces')}
      >
        <span className="text-3 font-medium text-foreground">
          {t('consent.spaces.all.title')}
        </span>
      </ChoiceTile>

      {pickerSpaces ? (
        pickerSpaces.length === 0 ? (
          <p className="text-2 text-neutral-11">{t('consent.spaces.none')}</p>
        ) : (
          <div className="flex flex-col gap-2 pl-4">
            {pickerSpaces.length > FILTER_FROM ? (
              <Input
                type="search"
                value={filter}
                disabled={all}
                onChange={(e) => setFilter(e.target.value)}
                placeholder={t('consent.spaces.filter')}
                aria-label={t('consent.spaces.filter')}
                leftIcon={<Search className="size-4" aria-hidden />}
              />
            ) : null}
            {!all ? (
              <div className="flex flex-wrap items-center gap-4 text-2">
                <button
                  type="button"
                  className="text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
                  onClick={() =>
                    onChosenChange(
                      new Set(
                        pickerSpaces
                          .slice(0, MAX_SPACE_GRANTS)
                          .map((x) => x.id),
                      ),
                    )
                  }
                >
                  {t('consent.spaces.selectAll')}
                </button>
                <button
                  type="button"
                  className="text-neutral-11 underline-offset-4 hover:text-foreground hover:underline"
                  onClick={() => onChosenChange(new Set())}
                >
                  {t('consent.spaces.selectNone')}
                </button>
              </div>
            ) : null}
            {!all && overLimit ? (
              <p role="note" className="text-2 text-warning-11">
                {t('consent.spaces.limit', { max: MAX_SPACE_GRANTS })}
              </p>
            ) : null}
            <div
              role="group"
              aria-labelledby={titleId}
              className="flex max-h-60 flex-col gap-1.5 overflow-y-auto"
            >
              {visibleSpaces.map((space) => (
                <ChoiceTile
                  key={space.id}
                  compact
                  // "All" covers every space: shown ticked, locked.
                  checked={all || chosen.has(space.id)}
                  disabled={all}
                  onCheckedChange={(on) => toggleSpace(space.id, on)}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Avatar className="size-6 rounded-none">
                      {space.logoUrl ? (
                        <AvatarImage src={space.logoUrl} alt="" />
                      ) : null}
                      <AvatarFallback className="rounded-none text-1">
                        {(space.title || '?').slice(0, 1).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <span
                      className={cn(
                        'truncate text-2 text-foreground',
                        !all && !chosen.has(space.id) && 'text-neutral-11',
                      )}
                    >
                      {space.title}
                    </span>
                  </span>
                </ChoiceTile>
              ))}
            </div>
          </div>
        )
      ) : (
        <p role="note" className="text-2 text-neutral-11">
          {keptUnlisted && !all
            ? t('consent.spaces.unavailableKept')
            : t('consent.spaces.unavailable')}
        </p>
      )}

      {/* The choice adds access and does not hide what is public: said without opening Details. */}
      {!all ? (
        <p className="text-2 text-neutral-11">
          {t('consent.spaces.explicit.detail')}{' '}
          {t('consent.spaces.explicit.publicToo')}
        </p>
      ) : null}
    </section>
  );
}

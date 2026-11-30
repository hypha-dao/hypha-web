'use client';

import * as React from 'react';
import { useTranslations } from 'next-intl';
import { Search } from 'lucide-react';
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  Checkbox,
  Input,
  RadioGroup,
  RadioGroupItem,
} from '@hypha-platform/ui';
import { cn } from '@hypha-platform/ui-utils';
import { MAX_SPACE_GRANTS } from '@hypha-platform/auth-server/client';
import { Info } from './info';

export type PickerSpace = {
  id: number;
  title: string;
  slug: string;
  logoUrl: string | null;
};

/**
 * Which spaces an app may use: "All my spaces" (spaces joined later included) or only the spaces
 * ticked. Used by the consent page and the connected-apps page; the caller owns the state.
 * `pickerSpaces` null = the person's spaces could not be loaded; the explicit choice then stays
 * available only when a stored list is being kept (`keptUnlisted`).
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
  /** Radio group name: unique per picker on the page. */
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
  const legendId = `${name}-legend`;

  const option = (
    value: 'all' | 'spaces',
    label: string,
    detail: string,
    disabled = false,
  ) => (
    <label
      className={cn(
        'flex items-start gap-3 border p-3 transition-colors',
        disabled
          ? 'cursor-not-allowed opacity-60'
          : 'cursor-pointer hover:border-border',
        mode === value
          ? 'border-foreground/50 bg-background-2'
          : 'border-border/70',
      )}
    >
      <RadioGroupItem value={value} disabled={disabled} className="mt-0.5" />
      <span className="flex flex-col gap-0.5">
        <span className="text-3 font-medium text-foreground">{label}</span>
        <span className="text-2 text-neutral-11">{detail}</span>
      </span>
    </label>
  );

  return (
    <section className="flex flex-col gap-3" aria-labelledby={legendId}>
      <div className="flex items-center gap-1">
        <h2 id={legendId} className="text-3 font-medium text-foreground">
          {title}
        </h2>
        <Info>{t('consent.spaces.note')}</Info>
      </div>
      <RadioGroup
        name={name}
        value={mode}
        onValueChange={(value) => onModeChange(value as 'all' | 'spaces')}
        aria-labelledby={legendId}
        className="gap-2"
      >
        {option(
          'all',
          t('consent.spaces.all.title'),
          t('consent.spaces.all.detail'),
        )}
        {option(
          'spaces',
          t('consent.spaces.explicit.title'),
          t('consent.spaces.explicit.detail'),
          !canChooseSpaces,
        )}
      </RadioGroup>
      {mode === 'spaces' && pickerSpaces ? (
        <div className="flex flex-col gap-3 border border-border/70 bg-background-2/60 p-3">
          {pickerSpaces.length === 0 ? (
            <p className="text-2 text-neutral-11">{t('consent.spaces.none')}</p>
          ) : (
            <>
              <Input
                type="search"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder={t('consent.spaces.filter')}
                aria-label={t('consent.spaces.filter')}
                leftIcon={<Search className="size-4" aria-hidden />}
              />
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
              {overLimit ? (
                <p role="note" className="text-2 text-warning-11">
                  {t('consent.spaces.limit', { max: MAX_SPACE_GRANTS })}
                </p>
              ) : null}
              <ul className="flex max-h-64 flex-col overflow-y-auto">
                {visibleSpaces.map((space) => (
                  <li key={space.id}>
                    <label
                      htmlFor={`${name}-space-${space.id}`}
                      className="flex cursor-pointer items-center gap-3 px-1 py-2 hover:bg-background-2"
                    >
                      <Checkbox
                        id={`${name}-space-${space.id}`}
                        checked={chosen.has(space.id)}
                        onCheckedChange={(v) =>
                          toggleSpace(space.id, v === true)
                        }
                      />
                      <Avatar className="size-7 rounded-none">
                        {space.logoUrl ? (
                          <AvatarImage src={space.logoUrl} alt="" />
                        ) : null}
                        <AvatarFallback className="rounded-none text-1">
                          {(space.title || '?').slice(0, 1).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate text-2 text-foreground">
                          {space.title}
                        </span>
                        <span className="truncate text-1 text-neutral-11">
                          {space.slug}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : null}
      {!pickerSpaces ? (
        <p role="note" className="text-2 text-neutral-11">
          {keptUnlisted && mode === 'spaces'
            ? t('consent.spaces.unavailableKept')
            : t('consent.spaces.unavailable')}
        </p>
      ) : null}
    </section>
  );
}

'use client';

import React from 'react';
import {
  currencyForCountry,
  DEAL_PRIORITIES,
  DEAL_STATUSES,
  getDealProbability,
  isGrantOrTenderSwimlane,
  resolveRegionForSpace,
  resolveStatusAfterTrackChange,
  DEAL_NOTE_MARKDOWN_MAX,
  canonicalDealNote,
  packDealNote,
  unpackDealNote,
  useDealMutations,
  useDeals,
  usePipelineConfig,
  usePipelineSettings,
  type Deal,
  type DealContact,
  type DealPriority,
  type DealStatus,
  type PipelineStatus,
  type PipelineSwimlane,
  type Region,
  type UpdateDealInput,
} from '@hypha-platform/core/client';
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  Separator,
} from '@hypha-platform/ui';
import { useTranslations } from 'next-intl';
import type { UseMembers } from '../../spaces';
import { CountrySelect } from './country-select';
import { DealNoteEditor } from './deal-note-editor';
import { SpaceMemberSelect } from './space-member-select';

type DealPanelProps = {
  spaceSlug: string;
  dealId: number;
  useMembers: UseMembers;
  onDeleted?: () => void;
};

function useDebouncedSave(
  dealId: number,
  patchDeal: (id: number, patch: UpdateDealInput) => Promise<Deal>,
) {
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // Accumulate edits made within the debounce window so quick successive
  // field changes are merged into one patch instead of overwriting each other.
  const pendingRef = React.useRef<UpdateDealInput>({});
  const [saving, setSaving] = React.useState(false);
  const [savedAt, setSavedAt] = React.useState<Date | null>(null);

  const schedule = React.useCallback(
    (patch: UpdateDealInput) => {
      pendingRef.current = { ...pendingRef.current, ...patch };
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(async () => {
        const merged = pendingRef.current;
        pendingRef.current = {};
        setSaving(true);
        try {
          await patchDeal(dealId, merged);
          setSavedAt(new Date());
        } finally {
          setSaving(false);
        }
      }, 400);
    },
    [dealId, patchDeal],
  );

  React.useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      // Flush edits still waiting on the debounce timer so closing the panel
      // within the window does not silently drop them. No state updates here —
      // the component is unmounting.
      const pending = pendingRef.current;
      pendingRef.current = {};
      if (Object.keys(pending).length > 0) {
        // patchDeal revalidates the SWR cache on failure, so the board falls
        // back to server state; log so the lost flush is observable.
        void patchDeal(dealId, pending).catch((err) => {
          console.error('[DealPanel] failed to flush pending edits', err);
        });
      }
    },
    [dealId, patchDeal],
  );

  return { schedule, saving, savedAt };
}

export function DealPanel({
  spaceSlug,
  dealId,
  useMembers,
  onDeleted,
}: DealPanelProps) {
  const t = useTranslations('Pipeline');
  const { deals, isLoading } = useDeals({ spaceSlug });
  const { patchDeal, deleteDeal, isDeleting } = useDealMutations(spaceSlug);
  const { countryFocus } = usePipelineSettings(spaceSlug);
  const {
    regions,
    defaultRegion,
    tracks,
    stages,
    probabilities,
    itemSingular,
    itemPlural,
  } = usePipelineConfig(spaceSlug);
  const itemLabels = { item: itemSingular, items: itemPlural };
  const { persons } = useMembers({ spaceSlug, paginationDisabled: true });
  const members = persons?.data ?? [];
  const deal = deals.find((d) => d.id === dealId) ?? null;
  const { schedule, saving, savedAt } = useDebouncedSave(dealId, patchDeal);

  if (isLoading && !deal) {
    return (
      <div className="p-4 text-2 text-neutral-11">
        {t('loading', itemLabels)}
      </div>
    );
  }
  if (!deal) {
    return (
      <div className="p-4 text-2 text-neutral-11">
        {t('notFound', itemLabels)}
      </div>
    );
  }

  const grantTender = isGrantOrTenderSwimlane(deal.pipelineSwimlane);

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex items-start justify-between gap-3">
        <Input
          className="text-3 font-medium"
          defaultValue={deal.title}
          onBlur={(e) => {
            const title = e.target.value.trim();
            if (title && title !== deal.title) schedule({ title });
          }}
        />
        <div className="shrink-0 text-1 text-neutral-11">
          {saving ? t('saving') : savedAt ? t('saved') : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label={t('fields.swimlane')}>
          <Select
            value={deal.pipelineSwimlane}
            onValueChange={(v) =>
              schedule({
                pipelineSwimlane: v as PipelineSwimlane,
                pipelineStatus: resolveStatusAfterTrackChange({
                  stages,
                  currentStatus: deal.pipelineStatus,
                }),
              })
            }
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {tracks.map((track) => (
                <SelectItem key={track.slug} value={track.slug}>
                  {track.name}
                </SelectItem>
              ))}
              {!tracks.some((track) => track.slug === deal.pipelineSwimlane) ? (
                <SelectItem value={deal.pipelineSwimlane}>
                  {deal.pipelineSwimlane}
                </SelectItem>
              ) : null}
            </SelectContent>
          </Select>
        </Field>
        <Field label={t('fields.status')}>
          <Select
            value={deal.pipelineStatus}
            onValueChange={(v) =>
              schedule({ pipelineStatus: v as PipelineStatus })
            }
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {stages.map((stage) => (
                <SelectItem key={stage.slug} value={stage.slug}>
                  {stage.name}
                </SelectItem>
              ))}
              {!stages.some((stage) => stage.slug === deal.pipelineStatus) ? (
                <SelectItem value={deal.pipelineStatus}>
                  {deal.pipelineStatus}
                </SelectItem>
              ) : null}
            </SelectContent>
          </Select>
        </Field>
        <Field label={t('fields.country')}>
          <CountrySelect
            value={deal.country}
            countryFocus={countryFocus}
            popoverModal
            placeholder={t('fields.noCountry')}
            noneLabel={t('fields.noCountry')}
            onChange={(country) => {
              schedule({
                country,
                region: resolveRegionForSpace(country, regions, defaultRegion),
                currency: currencyForCountry(country),
              });
            }}
          />
        </Field>
        <Field label={t('fields.region')}>
          <Select
            value={
              regions.includes(deal.region) ? deal.region : regions[0] ?? ''
            }
            onValueChange={(v) => schedule({ region: v as Region })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {/* Keep legacy region visible if it was removed from config */}
              {!regions.includes(deal.region) && deal.region ? (
                <SelectItem value={deal.region}>{deal.region}</SelectItem>
              ) : null}
              {regions.map((r) => (
                <SelectItem key={r} value={r}>
                  {r}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={t('fields.value')}>
          <Input
            type="number"
            min={0}
            defaultValue={deal.value}
            onBlur={(e) => {
              const value = Number(e.target.value);
              if (Number.isFinite(value) && value !== deal.value) {
                schedule({ value });
              }
            }}
          />
        </Field>
        <Field label={t('fields.currency')}>
          <Input
            defaultValue={deal.currency}
            onBlur={(e) => {
              const currency = e.target.value.trim();
              if (currency && currency !== deal.currency) {
                schedule({ currency });
              }
            }}
          />
        </Field>
        <Field label={t('fields.priority')}>
          <Select
            value={deal.priority}
            onValueChange={(v) => schedule({ priority: v as DealPriority })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DEAL_PRIORITIES.map((p) => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={t('fields.dealStatus', itemLabels)}>
          <Select
            value={deal.status}
            onValueChange={(v) => schedule({ status: v as DealStatus })}
          >
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DEAL_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label={t('fields.accountManager')}>
          <SpaceMemberSelect
            members={members}
            value={
              deal.accountManagerId != null
                ? String(deal.accountManagerId)
                : null
            }
            onChange={(id) =>
              schedule({ accountManagerId: id ? Number(id) : null })
            }
            unassignedLabel={t('newDeal.accountManagerUnassigned')}
            searchPlaceholder={t('newDeal.memberSearch')}
            emptyListMessage={t('newDeal.noMembers')}
            unknownLabel={t('newDeal.unknownMember')}
          />
        </Field>
        <Field label={t('fields.teamMembers')}>
          <SpaceMemberSelect
            mode="multi"
            members={members}
            value={deal.teamMemberIds.map(String)}
            onChange={(ids) => schedule({ teamMemberIds: ids.map(Number) })}
            placeholder={t('newDeal.teammatesPlaceholder')}
            searchPlaceholder={t('newDeal.memberSearch')}
            emptyListMessage={t('newDeal.noMembers')}
            unknownLabel={t('newDeal.unknownMember')}
          />
        </Field>
        <Field label={t('fields.successRate')}>
          <Input
            key={`success-rate-${deal.pipelineSwimlane}-${
              deal.pipelineStatus
            }-${deal.successRate ?? 'default'}`}
            type="number"
            min={0}
            max={100}
            defaultValue={deal.successRate ?? ''}
            placeholder={String(
              getDealProbability(
                deal.pipelineSwimlane,
                deal.pipelineStatus,
                probabilities,
                stages,
              ),
            )}
            onBlur={(e) => {
              const raw = e.target.value.trim();
              if (!raw) {
                if (deal.successRate != null) schedule({ successRate: null });
                return;
              }
              const n = Math.min(100, Math.max(0, Math.round(Number(raw))));
              if (Number.isFinite(n) && n !== deal.successRate) {
                schedule({ successRate: n });
              }
            }}
          />
          <span className="text-1 text-neutral-10">
            {deal.successRate != null
              ? t('fields.successRateOverride', itemLabels)
              : t('fields.successRateDefault', {
                  rate: getDealProbability(
                    deal.pipelineSwimlane,
                    deal.pipelineStatus,
                    probabilities,
                    stages,
                  ),
                })}
          </span>
        </Field>
      </div>

      <Separator />
      <ContactsEditor
        contacts={deal.contacts}
        onChange={(contacts) => schedule({ contacts })}
      />

      <Separator />
      <Field label={t('fields.nextAction')}>
        <Input
          defaultValue={deal.nextAction ?? ''}
          onBlur={(e) => {
            const nextAction = e.target.value.trim() || null;
            if (nextAction !== deal.nextAction) schedule({ nextAction });
          }}
        />
      </Field>
      <Field label={t('fields.nextActionDate')}>
        <Input
          type="date"
          defaultValue={deal.nextActionDate ?? ''}
          onBlur={(e) => {
            const nextActionDate = e.target.value || null;
            if (nextActionDate !== deal.nextActionDate) {
              schedule({ nextActionDate });
            }
          }}
        />
      </Field>
      <Field label={t('fields.notes')}>
        <NotesField
          key={deal.id}
          notes={deal.notes}
          onCommit={(notes) => patchDeal(deal.id, { notes })}
        />
      </Field>
      <Field label={t('fields.tags')}>
        <Input
          defaultValue={deal.tags.join(', ')}
          placeholder={t('fields.tagsPlaceholder')}
          onBlur={(e) => {
            const tags = e.target.value
              .split(',')
              .map((tag) => tag.trim())
              .filter(Boolean);
            schedule({ tags });
          }}
        />
      </Field>

      {grantTender ? (
        <>
          <Separator />
          <div className="text-2 font-medium">{t('grantTender.title')}</div>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('fields.submissionDeadline')}>
              <Input
                type="date"
                defaultValue={deal.submissionDeadline ?? ''}
                onBlur={(e) =>
                  schedule({ submissionDeadline: e.target.value || null })
                }
              />
            </Field>
            <Field label={t('fields.fundingRateSme')}>
              <Input
                type="number"
                defaultValue={deal.fundingRateSme ?? ''}
                onBlur={(e) => {
                  const n = e.target.value ? Number(e.target.value) : null;
                  schedule({ fundingRateSme: n });
                }}
              />
            </Field>
            <Field label={t('fields.maxProjectSize')}>
              <Input
                type="number"
                defaultValue={deal.maxProjectSize ?? ''}
                onBlur={(e) => {
                  const n = e.target.value ? Number(e.target.value) : null;
                  schedule({ maxProjectSize: n });
                }}
              />
            </Field>
            <Field label={t('fields.callReference')}>
              <Input
                defaultValue={deal.callReference ?? ''}
                onBlur={(e) =>
                  schedule({ callReference: e.target.value.trim() || null })
                }
              />
            </Field>
            <Field label={t('fields.programme')}>
              <Input
                defaultValue={deal.programme ?? ''}
                onBlur={(e) =>
                  schedule({ programme: e.target.value.trim() || null })
                }
              />
            </Field>
            <Field label={t('fields.expectedPartners')}>
              <Input
                defaultValue={deal.expectedPartners ?? ''}
                onBlur={(e) =>
                  schedule({ expectedPartners: e.target.value.trim() || null })
                }
              />
            </Field>
          </div>
          <Field label={t('fields.eligibilityNotes')}>
            <Textarea
              defaultValue={deal.eligibilityNotes ?? ''}
              onBlur={(e) =>
                schedule({ eligibilityNotes: e.target.value.trim() || null })
              }
            />
          </Field>
        </>
      ) : null}

      <Separator />
      <Button
        type="button"
        variant="outline"
        disabled={isDeleting}
        onClick={async () => {
          await deleteDeal({ id: deal.id });
          onDeleted?.();
        }}
      >
        {t('delete', itemLabels)}
      </Button>
    </div>
  );
}

function NotesField({
  notes,
  onCommit,
}: {
  notes: string | null;
  onCommit: (notes: string | null) => Promise<unknown>;
}) {
  const t = useTranslations('Pipeline');
  const [draft, setDraft] = React.useState(
    () => unpackDealNote(notes).markdown,
  );
  const [error, setError] = React.useState<string | null>(null);
  const draftRef = React.useRef(draft);
  const dirtyRef = React.useRef(false);
  const leaveTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  React.useEffect(() => {
    if (dirtyRef.current) return;
    const saved = unpackDealNote(notes).markdown;
    // Saving trims the note. Putting the trimmed text back would reset the caret.
    if (saved.trim() === draftRef.current.trim()) return;
    draftRef.current = saved;
    setDraft(saved);
  }, [notes]);

  const commit = async () => {
    const markdown = draftRef.current;
    if (markdown.trim().length > DEAL_NOTE_MARKDOWN_MAX) {
      setError(t('fields.notesTooLong', { max: DEAL_NOTE_MARKDOWN_MAX }));
      return;
    }
    setError(null);
    const { images, documents, videoUrl } = unpackDealNote(notes);
    const next = packDealNote(markdown, { images, documents, videoUrl });
    if (next === canonicalDealNote(notes)) {
      dirtyRef.current = false;
      return;
    }
    try {
      await onCommit(next);
      // Text typed while the save was in flight is still unsaved.
      if (draftRef.current === markdown) dirtyRef.current = false;
    } catch {
      dirtyRef.current = true;
    }
  };
  const commitRef = React.useRef(commit);
  React.useEffect(() => {
    commitRef.current = commit;
  });

  const cancelLeave = () => {
    if (leaveTimerRef.current === null) return false;
    clearTimeout(leaveTimerRef.current);
    leaveTimerRef.current = null;
    return true;
  };

  React.useEffect(
    () => () => {
      if (cancelLeave()) void commitRef.current();
    },
    [],
  );

  return (
    <div
      className="flex flex-col gap-1 text-2"
      data-testid="deal-panel-notes"
      // Save when focus leaves the whole field. The toolbar and its link popover
      // belong to the field: React bubbles the popover's focus here even though
      // it renders in a portal, which cancels the pending save.
      onFocus={() => {
        cancelLeave();
      }}
      onBlur={() => {
        cancelLeave();
        leaveTimerRef.current = setTimeout(() => {
          leaveTimerRef.current = null;
          void commitRef.current();
        }, 0);
      }}
    >
      <DealNoteEditor
        markdown={draft}
        onChange={(markdown) => {
          dirtyRef.current = true;
          draftRef.current = markdown;
          setDraft(markdown);
        }}
      />
      {error ? (
        <p className="m-0 text-1 text-red-11" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1 text-1 text-neutral-11">
      <span>{label}</span>
      {children}
    </div>
  );
}

function ContactsEditor({
  contacts,
  onChange,
}: {
  contacts: DealContact[];
  onChange: (contacts: DealContact[]) => void;
}) {
  const t = useTranslations('Pipeline');
  const list = contacts.length ? contacts : [{}];

  return (
    <div className="flex flex-col gap-3">
      <div className="text-2 font-medium">{t('contacts.title')}</div>
      {list.map((contact, index) => (
        <div
          key={index}
          className="grid grid-cols-2 gap-2 rounded-lg border border-neutral-5 p-3"
        >
          <Input
            placeholder={t('contacts.firstName')}
            defaultValue={contact.firstName ?? ''}
            onBlur={(e) => {
              const next = [...list];
              next[index] = { ...next[index], firstName: e.target.value };
              onChange(next);
            }}
          />
          <Input
            placeholder={t('contacts.lastName')}
            defaultValue={contact.lastName ?? ''}
            onBlur={(e) => {
              const next = [...list];
              next[index] = { ...next[index], lastName: e.target.value };
              onChange(next);
            }}
          />
          <Input
            placeholder={t('contacts.email')}
            defaultValue={contact.email ?? ''}
            onBlur={(e) => {
              const next = [...list];
              next[index] = { ...next[index], email: e.target.value };
              onChange(next);
            }}
          />
          <Input
            placeholder={t('contacts.role')}
            defaultValue={contact.role ?? ''}
            onBlur={(e) => {
              const next = [...list];
              next[index] = { ...next[index], role: e.target.value };
              onChange(next);
            }}
          />
          <label className="col-span-2 flex items-center gap-2 text-1">
            <input
              type="checkbox"
              checked={Boolean(contact.isPrimary)}
              onChange={(e) => {
                const next = list.map((c, i) => ({
                  ...c,
                  isPrimary: i === index ? e.target.checked : false,
                }));
                onChange(next);
              }}
            />
            {t('contacts.primary')}
          </label>
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onChange([...list, {}])}
      >
        {t('contacts.add')}
      </Button>
    </div>
  );
}

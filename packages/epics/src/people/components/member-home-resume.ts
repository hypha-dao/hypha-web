import type { UIMessage } from 'ai';
import {
  memberHomeThreadItemKey,
  type MemberHomeThreadItem,
} from '@hypha-platform/core/member-home-thread';

const THREAD_KEY = 'hypha-member-home-thread-v2';
const RETURN_KEY = 'hypha-member-home-return';
const ACTED_KEY = 'hypha-member-home-acted';
const CHOICES_KEY = 'hypha-member-home-choices';
/** Cards already shown in the thread. Kept after the live queue moves on. */
const SHOWN_KEY = 'hypha-member-home-shown-items';
/** Last time this member opened home in this browser. */
const LAST_SEEN_KEY = 'hypha-member-home-last-seen';

/** After this long away, home greets them as a returning friend. */
export const HOME_WELCOME_BACK_AFTER_MS = 2 * 60 * 60 * 1000;

export type HomePartOfDay = 'morning' | 'afternoon' | 'evening' | 'night';

/** Local part of day for a welcome-back line. */
export function homePartOfDay(at: Date = new Date()): HomePartOfDay {
  const hour = at.getHours();
  if (hour < 5) return 'night';
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  if (hour < 21) return 'evening';
  return 'night';
}

/** The signed-in member. Storage is per person so a shared browser does not mix threads. */
let boundPerson = '';

export function bindHomePerson(slug: string) {
  boundPerson = slug.trim();
}

function scoped(base: string) {
  return boundPerson ? `${base}:${boundPerson}` : '';
}

function readStored(base: string): string | null {
  const key = scoped(base);
  if (!key || typeof window === 'undefined') return null;
  try {
    const current = window.localStorage.getItem(key);
    if (current) return current;
    const fromSession = window.sessionStorage.getItem(base);
    const fromLegacy = window.localStorage.getItem(base);
    const raw = fromSession || fromLegacy;
    if (!raw) return null;
    window.localStorage.setItem(key, raw);
    window.sessionStorage.removeItem(base);
    if (fromLegacy) window.localStorage.removeItem(base);
    return raw;
  } catch {
    return null;
  }
}

function writeStored(base: string, value: string) {
  const key = scoped(base);
  if (!key || typeof window === 'undefined') return;
  window.localStorage.setItem(key, value);
}

function removeStored(base: string) {
  const key = scoped(base);
  if (!key || typeof window === 'undefined') return;
  window.localStorage.removeItem(key);
  window.sessionStorage.removeItem(base);
}

export function readHomeLastSeen(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = readStored(LAST_SEEN_KEY);
    if (!raw) return null;
    const at = Number(raw);
    return Number.isFinite(at) && at > 0 ? at : null;
  } catch {
    return null;
  }
}

export function touchHomeLastSeen(at: number = Date.now()) {
  if (typeof window === 'undefined') return;
  try {
    writeStored(LAST_SEEN_KEY, String(at));
  } catch {
    // The visit still runs without a lasting stamp.
  }
}

/**
 * True when home should open with a welcome-back (or first) greeting —
 * never seen here, or away longer than HOME_WELCOME_BACK_AFTER_MS.
 */
export function shouldWelcomeHomeReturn(
  at: number = Date.now(),
  lastSeen: number | null = readHomeLastSeen(),
): boolean {
  if (lastSeen == null) return true;
  return at - lastSeen >= HOME_WELCOME_BACK_AFTER_MS;
}

/** Same-tab signal. Storage events do not fire in the tab that wrote them. */
export const HOME_QUEUE_EVENT = 'hypha-member-home-queue';
/** Ask the home to load again after the member acts. */
export const HOME_REFRESH_EVENT = 'hypha-member-home-refresh';

function notifyHomeQueue() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(HOME_QUEUE_EVENT));
}

export function requestHomeRefresh() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(HOME_REFRESH_EVENT));
}

/** Hidden line. The member never sees it. The assistant continues from it. */
export function homeReturnText(title: string) {
  const name = title.trim() || 'that';
  return `I carried out the recommended action on "${name}". Continue with the next.`;
}

function readList(key: string) {
  if (typeof window === 'undefined') return [];
  try {
    const raw = readStored(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed
          .filter((item): item is string => typeof item === 'string')
          .slice(0, 80)
      : [];
  } catch {
    return [];
  }
}

/** They acted on this item and stayed. Coming back should not continue twice. */
export function markHomeActed(key: string) {
  if (typeof window === 'undefined') return;
  const itemKey = key.trim();
  if (!itemKey) return;
  try {
    const acted = readList(ACTED_KEY);
    if (!acted.includes(itemKey)) acted.push(itemKey);
    writeStored(ACTED_KEY, JSON.stringify(acted.slice(-80)));
    notifyHomeQueue();
    requestHomeRefresh();
  } catch {
    // The next message still has the transcript when storage is blocked.
  }
}

/** The member left to do this item. Coming back continues the thread. */
export function rememberHomeAction(key: string, title: string) {
  if (typeof window === 'undefined') return;
  const itemKey = key.trim();
  if (!itemKey) return;
  try {
    const acted = readList(ACTED_KEY);
    if (!acted.includes(itemKey)) acted.push(itemKey);
    writeStored(ACTED_KEY, JSON.stringify(acted.slice(-80)));
    writeStored(RETURN_KEY, JSON.stringify({ title: title.trim() }));
    notifyHomeQueue();
    requestHomeRefresh();
  } catch {
    // The next visit still has the transcript when storage is blocked.
  }
}

export function readHomeActed() {
  return readList(ACTED_KEY);
}

function isStoredThreadItem(value: unknown): value is MemberHomeThreadItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<MemberHomeThreadItem>;
  return (
    (item.kind === 'proposal' || item.kind === 'signal') &&
    typeof item.slug === 'string' &&
    item.slug.trim().length > 0 &&
    typeof item.title === 'string' &&
    typeof item.spaceSlug === 'string' &&
    typeof item.spaceTitle === 'string' &&
    typeof item.documentKind === 'string' &&
    typeof item.authoredByMember === 'boolean' &&
    (item.action === 'decision' ||
      item.action === 'validate' ||
      item.action === 'outcome')
  );
}

/** Cards that already appeared in chat. The live catalog may have moved on. */
export function readHomeShownItems(): MemberHomeThreadItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = readStored(SHOWN_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isStoredThreadItem).slice(-40);
  } catch {
    return [];
  }
}

/** Keep a shown card so the thread can confirm it after the member acts. */
export function rememberHomeShownItem(item: MemberHomeThreadItem) {
  if (typeof window === 'undefined') return;
  const key = memberHomeThreadItemKey(item);
  if (!key) return;
  try {
    const current = readHomeShownItems();
    // Already last with this key — rewriting would only reshuffle storage and
    // wake queue listeners for no reason.
    const last = current[current.length - 1];
    if (last && memberHomeThreadItemKey(last) === key) return;
    const next = current.filter(
      (shown) => memberHomeThreadItemKey(shown) !== key,
    );
    next.push(item);
    writeStored(SHOWN_KEY, JSON.stringify(next.slice(-40)));
  } catch {
    // The open catalog still carries the card for this visit.
  }
}

export function readHomeChoices(): {
  passed: string[];
  deferred: string[];
  settled: string[];
} {
  if (typeof window === 'undefined') {
    return { passed: [], deferred: [], settled: [] };
  }
  try {
    const raw = readStored(CHOICES_KEY);
    if (!raw) return { passed: [], deferred: [], settled: [] };
    const parsed = JSON.parse(raw) as {
      passed?: unknown;
      deferred?: unknown;
      settled?: unknown;
    };
    const list = (value: unknown) =>
      Array.isArray(value)
        ? value
            .filter((item): item is string => typeof item === 'string')
            .slice(0, 80)
        : [];
    return {
      passed: list(parsed.passed),
      deferred: list(parsed.deferred),
      settled: list(parsed.settled),
    };
  } catch {
    return { passed: [], deferred: [], settled: [] };
  }
}

export function writeHomeChoices(choices: {
  passed: string[];
  deferred: string[];
  settled: string[];
}) {
  if (typeof window === 'undefined') return;
  try {
    const serialized = JSON.stringify(choices);
    // Same payload must not notify — listeners setState and can loop with
    // the chat effect that writes choices on every homeMessages change.
    if (readStored(CHOICES_KEY) === serialized) return;
    writeStored(CHOICES_KEY, serialized);
    notifyHomeQueue();
  } catch {
    // The conversation still carries the choice when storage is blocked.
  }
}

/** One return, then the flag is gone so a later visit does not continue twice. */
export function consumeHomeReturn() {
  if (typeof window === 'undefined') return null;
  try {
    const raw = readStored(RETURN_KEY);
    removeStored(RETURN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { title?: unknown };
    return typeof parsed.title === 'string' ? parsed.title : '';
  } catch {
    return null;
  }
}

const GUIDANCE_FLAGS = [
  'requires_setup_journey_picker',
  'requires_activation_picker',
  'requires_transparency_picker',
  'requires_transparency_discoverability_picker',
  'requires_transparency_activity_picker',
  'requires_entry_method_picker',
  'requires_location_picker',
] as const;

function isGuidancePart(part: { type?: unknown; toolName?: unknown }) {
  if (part.type === 'tool-onboarding_guidance') return true;
  return (
    part.type === 'dynamic-tool' && part.toolName === 'onboarding_guidance'
  );
}

/** Keep the picker flags. The full tool payload is too large for the thread store. */
function guidancePartForStorage(part: UIMessage['parts'][number]) {
  if (!isGuidancePart(part)) return null;
  const record = part as {
    state?: unknown;
    output?: unknown;
  };
  if (record.state !== 'output-available') return null;
  const output = record.output;
  if (!output || typeof output !== 'object') return null;
  const row = output as Record<string, unknown>;
  if (row.ok !== true) return null;
  const slim: Record<string, unknown> = { ok: true };
  if (typeof row.next_field === 'string') slim.next_field = row.next_field;
  if (
    row.transparency_picker_step === 'discoverability' ||
    row.transparency_picker_step === 'activity'
  ) {
    slim.transparency_picker_step = row.transparency_picker_step;
  }
  for (const flag of GUIDANCE_FLAGS) {
    if (row[flag] === true) slim[flag] = true;
  }
  if (typeof row.answered_activation_method === 'string') {
    slim.answered_activation_method = row.answered_activation_method;
  }
  if (
    typeof row.answered_transparency_discoverability === 'number' &&
    Number.isInteger(row.answered_transparency_discoverability)
  ) {
    slim.answered_transparency_discoverability =
      row.answered_transparency_discoverability;
  }
  return {
    type: 'tool-onboarding_guidance' as const,
    state: 'output-available' as const,
    output: slim,
  };
}

function isHttpImageUrl(value: unknown): value is string {
  return typeof value === 'string' && /^https?:\/\//i.test(value.trim());
}

function isVisualPart(part: { type?: unknown; toolName?: unknown }) {
  if (part.type === 'tool-generate_space_visual_assets') return true;
  if (part.type === 'tool-create_space_from_onboarding') return true;
  return (
    part.type === 'dynamic-tool' &&
    part.toolName === 'generate_space_visual_assets'
  );
}

function imageUrl(record: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    if (isHttpImageUrl(record[key])) return record[key].trim();
  }
  return null;
}

/** Keep the hosted logo and banner. Drop everything else from the tool payload. */
function visualPartForStorage(part: UIMessage['parts'][number]) {
  if (!isVisualPart(part)) return null;
  const record = part as { state?: unknown; output?: unknown };
  if (record.state !== 'output-available') return null;
  if (!record.output || typeof record.output !== 'object') return null;
  const output = record.output as Record<string, unknown> & {
    preview?: Record<string, unknown>;
    create_payload?: Record<string, unknown>;
  };
  if (output.ok === false) return null;
  const roots = [output, output.preview, output.create_payload].filter(
    (root): root is Record<string, unknown> =>
      Boolean(root) && typeof root === 'object',
  );
  let logoUrl: string | null = null;
  let bannerUrl: string | null = null;
  for (const root of roots) {
    logoUrl = logoUrl ?? imageUrl(root, ['logo_url', 'logoUrl']);
    bannerUrl =
      bannerUrl ??
      imageUrl(root, ['lead_image_url', 'leadImageUrl', 'leadImage']);
  }
  if (!logoUrl && !bannerUrl) return null;
  return {
    type: 'tool-generate_space_visual_assets' as const,
    state: 'output-available' as const,
    output: {
      ok: true,
      ...(logoUrl ? { logo_url: logoUrl } : {}),
      ...(bannerUrl ? { lead_image_url: bannerUrl } : {}),
    },
  };
}

type StoredThreadPart =
  | { type: 'text'; text: string }
  | NonNullable<ReturnType<typeof guidancePartForStorage>>
  | NonNullable<ReturnType<typeof visualPartForStorage>>
  | NonNullable<ReturnType<typeof homeItemPartForStorage>>;

/** One array type. A union of arrays is not a valid `flatMap` result. */
function isHomeItemPart(part: { type?: unknown; toolName?: unknown }) {
  if (part.type === 'tool-show_member_home_item') return true;
  return (
    part.type === 'dynamic-tool' && part.toolName === 'show_member_home_item'
  );
}

function homeItemRef(value: unknown): { kind: string; slug: string } | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as { kind?: unknown; slug?: unknown };
  if (row.kind !== 'proposal' && row.kind !== 'signal') return null;
  if (typeof row.slug !== 'string' || !row.slug.trim()) return null;
  return { kind: row.kind, slug: row.slug.trim() };
}

/** Keep the card kind and slug. The full tool payload is not needed to restore it. */
function homeItemPartForStorage(part: UIMessage['parts'][number]) {
  if (!isHomeItemPart(part)) return null;
  const record = part as {
    state?: unknown;
    output?: unknown;
    input?: unknown;
    args?: unknown;
  };
  if (record.state === 'input-streaming') return null;
  const ref =
    homeItemRef(record.output) ??
    homeItemRef(record.input) ??
    homeItemRef(record.args);
  if (!ref) return null;
  return {
    type: 'tool-show_member_home_item' as const,
    state: 'output-available' as const,
    input: ref,
    output: ref,
  };
}

function storedThreadParts(
  part: UIMessage['parts'][number] | object,
): StoredThreadPart[] {
  const text = part as { type?: unknown; text?: unknown };
  if (text.type === 'text' && typeof text.text === 'string') {
    return [{ type: 'text', text: text.text }];
  }
  const messagePart = part as UIMessage['parts'][number];
  const guidance = guidancePartForStorage(messagePart);
  if (guidance) return [guidance];
  const visuals = visualPartForStorage(messagePart);
  if (visuals) return [visuals];
  const homeItem = homeItemPartForStorage(messagePart);
  return homeItem ? [homeItem] : [];
}

export function readHomeThread(): UIMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = readStored(THREAD_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((message) => {
      if (!message || typeof message !== 'object') return [];
      const row = message as {
        id?: unknown;
        role?: unknown;
        parts?: unknown;
        metadata?: unknown;
      };
      if (
        (row.role !== 'user' && row.role !== 'assistant') ||
        typeof row.id !== 'string' ||
        !Array.isArray(row.parts)
      ) {
        return [];
      }
      const parts = row.parts.flatMap((part) =>
        part && typeof part === 'object' ? storedThreadParts(part) : [],
      );
      if (parts.length === 0) return [];
      return [
        {
          id: row.id,
          role: row.role,
          parts,
          metadata:
            row.metadata && typeof row.metadata === 'object'
              ? (row.metadata as UIMessage['metadata'])
              : undefined,
        } as UIMessage,
      ];
    });
  } catch {
    return [];
  }
}

function isHomeErrorMessage(message: { metadata?: unknown }) {
  const metadata = message.metadata;
  return (
    metadata != null &&
    typeof metadata === 'object' &&
    'homeError' in metadata &&
    (metadata as { homeError?: unknown }).homeError === true
  );
}

export function writeHomeThread(messages: readonly UIMessage[]) {
  const persistable = messages.filter(
    (message) => !isHomeErrorMessage(message),
  );
  if (typeof window === 'undefined' || persistable.length === 0) return;
  try {
    const stored = persistable.slice(-40).map((message) => ({
      id: message.id,
      role: message.role,
      metadata: message.metadata,
      parts: (message.parts ?? []).flatMap((part) => storedThreadParts(part)),
    }));
    writeStored(THREAD_KEY, JSON.stringify(stored));
  } catch {
    // The live thread still shows for this visit.
  }
}

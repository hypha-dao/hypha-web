import type { MatrixClient, RoomMember } from 'matrix-js-sdk';

/**
 * Prod and preview share one Dendrite. These org-bot MXIDs stay trusted even
 * when `NEXT_PUBLIC_HYPHA_MATRIX_ADDITIONAL_BOT_USER_IDS` was not baked into
 * the browser bundle. Localparts still have to match `hypha-bot` / `hypha_bot`
 * on these homeservers — this is not an any-homeserver match.
 */
const SHARED_DENDRITE_HYPHA_BOT_USER_IDS = [
  '@hypha_bot_prod:matrix.hypha.earth',
  '@hypha_bot_preview:matrix.hypha.earth',
] as const;

/** This env's bot plus any extra bot MXIDs (prod/preview share one Dendrite). */
export function configuredHyphaBotUserIds(): string[] {
  const primary = process.env.NEXT_PUBLIC_MATRIX_BOT_USER_ID?.trim();
  // Browser bundles only see NEXT_PUBLIC_* ; the unprefixed name stays for server.
  const additional = [
    process.env.NEXT_PUBLIC_HYPHA_MATRIX_ADDITIONAL_BOT_USER_IDS,
    process.env.HYPHA_MATRIX_ADDITIONAL_BOT_USER_IDS,
  ]
    .filter((value): value is string => Boolean(value))
    .join(',')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  return [
    ...new Set(
      [primary, ...additional, ...SHARED_DENDRITE_HYPHA_BOT_USER_IDS].filter(
        (id): id is string => Boolean(id),
      ),
    ),
  ];
}

function matrixIdServerName(userId: string): string | null {
  const trimmed = userId.trim();
  const colon = trimmed.lastIndexOf(':');
  if (!trimmed.startsWith('@') || colon <= 1 || colon === trimmed.length - 1) {
    return null;
  }
  return trimmed.slice(colon + 1);
}

/**
 * Trusted Hypha bots only: configured MXIDs (`NEXT_PUBLIC_MATRIX_BOT_USER_ID`
 * / extra bot IDs from #2569) plus `hypha-bot` / `hypha_bot` localparts on
 * those homeservers. A matching name on any other server is a person.
 * The optional label is accepted for existing call sites and is not a
 * trust signal.
 */
export function isHyphaBotMatrixIdentity(
  userId?: string | null,
  label?: string | null,
): boolean {
  void label;
  const id = userId?.trim();
  if (!id) return false;
  const configured = configuredHyphaBotUserIds();
  if (configured.includes(id)) return true;
  const local = id.replace(/^@/, '').split(':')[0] ?? '';
  if (!/hypha[_-]bot/i.test(local)) return false;
  const server = matrixIdServerName(id);
  if (!server) return false;
  const homeServers = new Set(
    configured
      .map((bot) => matrixIdServerName(bot)?.toLowerCase())
      .filter((value): value is string => Boolean(value)),
  );
  return homeServers.has(server.toLowerCase());
}

/** Joined humans only — configured bots, extra bots, and Hypha bot identities. */
export function countHumanMatrixMembers(
  memberIds: readonly (string | null | undefined)[],
  labels?: Readonly<Record<string, string | null | undefined>>,
): number {
  void labels;
  let count = 0;
  for (const raw of memberIds) {
    const id = raw?.trim();
    if (!id) continue;
    if (isHyphaBotMatrixIdentity(id)) continue;
    count += 1;
  }
  return count;
}

/** Matrix often prefixes displaynames with `@` — strip for localpart-style checks. */
function displayNameStem(label: string): string {
  const t = label.trim();
  return t.startsWith('@') ? t.slice(1) : t;
}

/**
 * Bridged Privy / Hypha locals: preview (`prev_privy…`), production (`prod_…`),
 * and generic `prod_*` prefixes used on some homeservers for prod Matrix users.
 */
function stemLooksLikeBridgedPrivyLocalpart(stem: string): boolean {
  const s = stem.trim();
  if (/^prev_privy/i.test(s) || /^prod_privy/i.test(s)) return true;
  if (/^prod_/i.test(s)) return true;
  return false;
}

/**
 * "Unknown" / "Unknown member" (and `@Unknown`) is a stand-in while a profile
 * is missing, not a person's name. Pass the caller's `t('unknownMember')` so
 * locale copies (Unbekannt, Onbekend, Inconnu, …) are missing too.
 */
export function looksLikePlaceholderMemberLabel(
  label: string | undefined | null,
  localizedPlaceholder?: string,
): boolean {
  const text = label?.trim() ?? '';
  if (!text) return true;
  const localized = localizedPlaceholder?.trim() ?? '';
  if (localized && text === localized) return true;
  const stem = displayNameStem(text);
  return /^unknown(?: member)?$/i.test(stem);
}

/**
 * First label safe to show in UI for a Matrix member.
 * Never returns bridged Privy slugs, raw MXIDs, or synthetic shortened locals.
 */
export function pickUserVisibleMemberLabel(
  matrixUserId: string,
  ...candidates: Array<string | undefined | null>
): string | null {
  const id = matrixUserId.trim();
  if (!id) return null;
  for (const candidate of candidates) {
    const label = candidate?.trim();
    if (!label) continue;
    if (looksLikePlaceholderMemberLabel(label)) continue;
    if (!looksLikeTechnicalMatrixDisplayName(label, id)) return label;
  }
  return null;
}

/**
 * Hypha profile or Matrix display name, then a shortened id.
 * Bridged Privy locals stay hidden — return empty so callers can show
 * "Unknown member" instead of `@prod_privy…`.
 */
export function visibleMatrixMemberName(
  matrixUserId: string,
  ...candidates: Array<string | undefined | null>
): string {
  const picked = pickUserVisibleMemberLabel(matrixUserId, ...candidates);
  if (picked) return picked;
  const shortened = shortenMatrixIdForDisplay(matrixUserId);
  if (needsHyphaProfileResolutionForMatrixLabel(shortened)) {
    return '';
  }
  return shortened;
}

/** Matrix `m.room.member` displayname can mirror the ugly localpart — treat as absent. */
export function looksLikeTechnicalMatrixDisplayName(
  label: string | undefined,
  matrixUserId: string,
): boolean {
  const l = label?.trim() ?? '';
  if (!l || l === matrixUserId) return true;
  if (isHyphaBotMatrixIdentity(matrixUserId)) return true;
  const stem = displayNameStem(l);
  if (/^did:privy:/i.test(stem) || /^did:privy:/i.test(l)) return true;
  if (stemLooksLikeBridgedPrivyLocalpart(stem)) return true;
  if (/privy_did_privy/i.test(l)) return true;
  return false;
}

/**
 * Timeline header: trigger Hypha profile resolution when the Matrix-derived label still
 * looks like a bridged Privy slug (often `@prev_privy_…` or MXID).
 */
export function needsHyphaProfileResolutionForMatrixLabel(
  label: string | undefined,
): boolean {
  const l = label?.trim() ?? '';
  if (!l) return true;
  if (looksLikePlaceholderMemberLabel(l)) return true;
  const stem = displayNameStem(l);
  if (/^did:privy:/i.test(stem) || /^did:privy:/i.test(l)) return true;
  if (stemLooksLikeBridgedPrivyLocalpart(stem)) return true;
  if (/privy_did_privy/i.test(l)) return true;
  return false;
}

/**
 * Map bridged Matrix `@prod_privy_did_privy_*:hs` locals to Hypha roster `did:privy:*` subs.
 */
export function matrixUserIdToCanonicalPrivySub(userId: string): string | null {
  const trimmed = userId.trim();
  if (!trimmed.startsWith('@')) return null;
  const colon = trimmed.indexOf(':');
  if (colon <= 1) return null;
  const localpart = trimmed.slice(1, colon).trim();
  if (!localpart) return null;
  if (localpart.startsWith('did:privy:')) return localpart;
  const bridged = localpart.match(/^(?:dev|prev|prod)_privy_did_privy_(.+)$/i);
  if (bridged?.[1]) return `did:privy:${bridged[1]}`;
  return null;
}

/** Deduped `did:privy:*` subs from bridged Matrix user ids. */
export function uniqueCanonicalPrivySubsFromMxids(
  userIds: readonly (string | null | undefined)[],
): string[] {
  const subs = new Set<string>();
  for (const id of userIds) {
    const sub = id ? matrixUserIdToCanonicalPrivySub(id) : null;
    if (sub) subs.add(sub);
  }
  return [...subs];
}

/**
 * `@prod_privy_did_privy_…` without a homeserver still names a bridged user.
 * Prefer a joined member with that localpart; otherwise synthesize an MXID so
 * person lookup can run from the localpart.
 */
export function resolveBridgedLocalHandleToMxid(
  handle: string,
  memberUserIds: readonly string[] = [],
  fallbackHomeserver = 'matrix',
): string | null {
  const local = handle.trim().replace(/^@/, '');
  if (!local || local.includes(':')) return null;
  if (!speakerLabelToCanonicalPrivySub(local)) return null;
  const wanted = local.toLowerCase();
  for (const id of memberUserIds) {
    const trimmed = id.trim();
    const memberLocal = trimmed.replace(/^@/, '').split(':')[0]?.toLowerCase();
    if (memberLocal === wanted) return trimmed;
  }
  const domain = fallbackHomeserver.trim() || 'matrix';
  return `@${local}:${domain}`;
}

/** Resolve Hypha `did:privy:*` from a transcript speaker label (MXID or bare localpart). */
export function speakerLabelToCanonicalPrivySub(label: string): string | null {
  const trimmed = label.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('@')) return matrixUserIdToCanonicalPrivySub(trimmed);
  if (trimmed.startsWith('did:privy:')) return trimmed;
  const bridged = trimmed.match(/^(?:dev|prev|prod)_privy_did_privy_(.+)$/i);
  if (bridged?.[1]) return `did:privy:${bridged[1]}`;
  return null;
}

/**
 * Split a speaker-labeled transcript line (`speaker: body`).
 * When the speaker is a full Matrix id (`@local:domain: body`), split after the MXID,
 * not on the first colon inside the localpart/domain.
 */
export function splitSpeakerLabeledTranscriptLine(
  line: string,
): { speaker: string; body: string } | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('@')) {
    const domainColon = trimmed.indexOf(':', 1);
    if (domainColon > 1) {
      const bodyColon = trimmed.indexOf(':', domainColon + 1);
      if (bodyColon > domainColon) {
        const speaker = trimmed.slice(0, bodyColon).trim();
        const body = trimmed.slice(bodyColon + 1);
        if (speaker && body.trim()) {
          return { speaker, body };
        }
      }
    }
  }
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx <= 0) return null;
  const speaker = trimmed.slice(0, colonIdx).trim();
  const body = trimmed.slice(colonIdx + 1);
  if (!speaker || !body.trim()) return null;
  return { speaker, body };
}

/** True when a call-transcript speaker prefix still looks like a bridged Privy slug. */
export function looksLikeTechnicalSpeakerLabel(label: string): boolean {
  const l = label.trim();
  if (!l) return false;
  if (l.startsWith('@')) {
    return needsHyphaProfileResolutionForMatrixLabel(l);
  }
  const stem = displayNameStem(l);
  if (stemLooksLikeBridgedPrivyLocalpart(stem)) return true;
  if (/privy_did_privy/i.test(l)) return true;
  return false;
}

/** Shorten ugly synthetic MXIDs for UI when no display name exists. */
export function shortenMatrixIdForDisplay(mxid: string): string {
  if (isHyphaBotMatrixIdentity(mxid)) return '';
  if (!mxid.startsWith('@')) return mxid;
  const rest = mxid.slice(1);
  const colonIdx = rest.indexOf(':');
  if (colonIdx <= 0) return mxid;
  const local = rest.slice(0, colonIdx);
  const domain = rest.slice(colonIdx + 1);
  const looksSynthetic =
    /privy|_did_|^prod_|^prev_privy|^prod_privy/i.test(local) ||
    local.length > 28;
  if (!looksSynthetic) return mxid;
  const shortLocal =
    local.length <= 18 ? local : `${local.slice(0, 10)}…${local.slice(-6)}`;
  return `@${shortLocal}:${domain}`;
}

export function matrixMemberDisplayLabel(
  member: RoomMember,
  fallbackUserId: string,
): string {
  const roomName = member.name?.trim();
  if (
    roomName &&
    !looksLikeTechnicalMatrixDisplayName(roomName, fallbackUserId)
  ) {
    return roomName;
  }
  const profileName = member.user?.displayName?.trim();
  if (
    profileName &&
    !looksLikeTechnicalMatrixDisplayName(profileName, fallbackUserId)
  ) {
    return profileName;
  }
  const raw = member.rawDisplayName?.trim();
  if (raw && !looksLikeTechnicalMatrixDisplayName(raw, fallbackUserId)) {
    return raw;
  }
  return shortenMatrixIdForDisplay(fallbackUserId);
}

/** Resolve a human-readable label for an MXID using joined room state. */
export function matrixMemberDisplayLabelFromRoom(
  client: MatrixClient | null,
  roomId: string | null | undefined,
  userId: string,
): string {
  if (!userId.trim()) return userId;
  if (!client || !roomId) return shortenMatrixIdForDisplay(userId);
  const member = client.getRoom(roomId)?.getMember(userId);
  if (!member) return shortenMatrixIdForDisplay(userId);
  return matrixMemberDisplayLabel(member, userId);
}

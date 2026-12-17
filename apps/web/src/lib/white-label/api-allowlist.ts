import { isSpaceContextSectionKey } from '@hypha-platform/core/space-context/constants';

import { RESERVED_PERSON_SLUGS } from './person';
import { RESERVED_QUEST_SLUGS } from './quest';
import type { CreateAction } from './types';

/**
 * `/api` reads a mapped host may call (A1). Everything else under `/api` is
 * refused on a mapped host: the read-only sections need these and nothing more.
 * Widen per endpoint when writes arrive.
 *
 * Patterns are decoded path segments; `:name` matches exactly one segment.
 * Only GET and HEAD are ever allowed.
 */
export const WL_API_READ_ALLOWLIST: readonly string[] = [
  // Measured: requested by the section pages of a Space (browser run on a
  // mapped host); a missing entry shows as a 404 on that call.
  '/api/v1/spaces/:slug',
  '/api/v1/spaces/:slug/energy',
  '/api/v1/spaces/:slug/coherences',
  '/api/v1/spaces/:slug/members',
  '/api/v1/spaces/:slug/assets',
  '/api/v1/spaces/:slug/assets-without-balances',
  '/api/v1/spaces/:slug/transfers',
  '/api/v1/spaces/:slug/vaults',
  '/api/v1/spaces/:slug/org-memory',
  '/api/v1/spaces/:slug/scheduled-items',
  // Measured on a mapped host after A1 shipped: Agreements, Overview and
  // Treasury returned 404 on these until listed.
  '/api/v1/spaces/:slug/documents',
  '/api/v1/spaces/:slug/documents/all',
  '/api/v1/spaces/:slug/overview-activity',
  '/api/v1/spaces/:slug/token-holdings',
  '/api/v1/currency-rates',
  '/api/v1/tokens/:address/supply',
  // Scoped to the host's own Space inside the handler (not in this path rule):
  // they answer on a mapped host only for that Space, via the Space header
  // middleware sets. `:documentSlug` is a document slug, not the Space slug.
  '/api/v1/events',
  '/api/v1/spaces',
  '/api/v1/documents/:documentSlug/voters',
  // The same, for several proposals at once (`?slugs=`); a separate path so no
  // document slug can clash with it. Own Space's proposals only on a host.
  '/api/v1/proposal-voters',
  // `documents/:documentSlug` (a proposal's own row): own Space's documents only
  // on a host (guard in the route); the row has no email or sub.
  '/api/v1/documents/:documentSlug',
  // The token registry (rows belong to Spaces). Not guarded: shareable registry
  // data, answered the same as on the main app.
  '/api/v1/tokens',
  // A person by wallet (beneficiary names in proposals): members of the host's
  // own Space only on a host, without email or sub (guard in the route).
  '/api/v1/people/by-web3-address/:address',
  // Read from the hooks of sections not exercised by that run (pipeline is
  // off for the test Space): kept until they are measured, then confirm or drop.
  '/api/v1/spaces/:slug/pipeline/config',
  '/api/v1/spaces/:slug/deals',
  '/api/v1/spaces/:slug/energy/telemetry',
  // Quests section (list and detail, #2895). Both handlers run
  // `authorizeQuestRead` (`checkSpaceAccess`: a private Space needs a member's
  // token), `:slug` is the host's own Space, and the detail is looked up in
  // that Space's quests only. `:questSlug` never takes the names of the draft
  // routes beside it (see `RESERVED_QUEST_SLUGS`).
  '/api/v1/spaces/:slug/quests',
  '/api/v1/spaces/:slug/quests/:questSlug',
  // The Space's signal-workflow config (domains, statuses): the quests list
  // and detail request it signed out too, for domain names and the Domain
  // filter (without it they fall back to the default domains). The handler
  // runs `checkSpaceAccess` (a private Space needs a member's token); a public
  // Space's config is readable without one, as on the main app.
  '/api/v1/spaces/:slug/signal-workflow',
  // Compass section (#2901): the overview (`context`, which lists the sections)
  // and one section (official text and shared draft). Both handlers run `authorizeContextRead`
  // (`checkSpaceAccess`: a private Space needs a member's token), `:slug` is
  // the host's own Space. `:contextSectionKey` matches only a real section key
  // (`isSpaceContextSectionKey`), so the static routes beside it (`sections`,
  // `propose`, write-only) never match.
  '/api/v1/spaces/:slug/context',
  '/api/v1/spaces/:slug/context/:contextSectionKey',
];

/**
 * Signed-in reads (login on a mapped host). Only a host registered WITH login
 * settings gets these; a read-only host refuses them (404) like any other path
 * off the base list. The list only makes a route reachable: each handler
 * applies its own access policy. Most require a bearer token (profile,
 * Banking). Two serve public Space data without one, as on the main app:
 * signal workflow (access is checked for a private Space) and organisation
 * (no check; filtered to PUBLIC Spaces on a host). They are listed here
 * because the sections request them only once a token exists, not because the
 * route authenticates.
 */
export const WL_API_SIGNED_IN_READ_ALLOWLIST: readonly string[] = [
  // From the hooks of the twelve sections, plus calls seen on a real host with
  // login (the first read missed those that fire only once signed in): the
  // profile (`useMe`, used by Banking, Overview, Members), the four Banking
  // listings (`transfers` also answers `?mode=transfer-options`) and the
  // organisation's Spaces. (The signal-workflow config moved to the base list.) The rest of the
  // signed-in calls the sections can make stay refused on purpose.
  '/api/v1/people/me',
  '/api/v1/spaces/:slug/banking/bank-customers',
  '/api/v1/spaces/:slug/banking/accounts',
  '/api/v1/spaces/:slug/banking/payout-accounts',
  '/api/v1/spaces/:slug/banking/transfers',
  // The organisation's Spaces (parent and siblings), used to count membership in
  // any of them as access. The handler checks no token; on a host it returns only
  // the own Space and PUBLIC Spaces (`keepPublicSpaces`, interim until #2652
  // enforces visibility on the route for everyone). The main app is unchanged.
  '/api/v1/spaces/:slug/organisation',
  // The Wallet tab (#2939): the visitor's own balances of the tokens, and the
  // energy bill. Both handlers answer a host request (the Space header set by
  // middleware) only when the token's person is `:personSlug`: another
  // person's slug is a 403. On a host the energy home also lists the host's
  // own Space only, without bank details. A request without the header (the
  // main app) is answered as before. `:personSlug` never takes the names of the static
  // routes beside it (see `RESERVED_PERSON_SLUGS`).
  '/api/v1/people/:personSlug/assets',
  '/api/v1/people/:personSlug/energy/home',
  // Messages (#2670): the visitor's member summary, which the Messages list
  // reads for their own name, their signal rooms and their connections (the
  // same data as on the main app).
  '/api/v1/people/me/intelligence',
  // Item discussions (#2670): one task of a quest, read when its page opens
  // the task's discussion room (created with the task's first read, as on
  // the main app). `:slug` is the host's own Space; `:questSlug` never takes
  // the static route names (`RESERVED_QUEST_SLUGS`).
  '/api/v1/spaces/:slug/quests/:questSlug/tasks/:taskSlug',
  // Calls (#2670): the Space or the signal a Matrix room belongs to, read to
  // name a call in another room ("call elsewhere", the dock's title, the
  // dock's way back to the call's Space). Both handlers answer only for a
  // Space the token may read (`checkSpaceAccess`). `:roomId` is a Matrix
  // room id (see `ROOM_ID_SEGMENT`).
  '/api/v1/matrix/rooms/:roomId/space',
  '/api/v1/matrix/rooms/:roomId/signal',
];

/**
 * Calls a host with login may make by GET only (no HEAD): the handler sets up
 * the signed-in person's own account on first use, so only the app's own
 * request method is let through.
 */
export const WL_API_SIGNED_IN_GET_ONLY_ALLOWLIST: readonly string[] = [
  // Messages (#2670): the visitor's Matrix session. The route answers the
  // signed-in person only, with their own account.
  '/api/matrix/token',
];

/**
 * POST reads a host with login may call: the request sends its input in the
 * body and changes nothing. Only POST is added; a GET of these paths is
 * refused unless a read list has it.
 */
export const WL_API_SIGNED_IN_POST_READ_ALLOWLIST: readonly string[] = [
  // Messages (#2670): names for the rooms the visitor already has, the room
  // ids in the body. Answers the signed-in person only; creates nothing.
  '/api/v1/people/me/message-inbox-context',
];

/**
 * AI agent replies (#2670): a host with login whose client turned
 * `agentReplies` on may POST here; every other host gets the 404. The route
 * also refuses a host request unless the switch is on (see `agent-replies.ts`).
 * It verifies the bearer and posts one reply as the agent in the room named
 * in the body (in a Compass section room the agent may save the section's
 * draft when the member asks it to).
 */
export const WL_API_AGENT_REPLY_ALLOWLIST: readonly string[] = [
  '/api/matrix/agent-reply',
];

/**
 * Whether a host may make this agent-reply POST. Both values come from the
 * host's own registration (resolved server side from config), never from the
 * request.
 */
export function isApiAgentReplyAllowed(
  method: string | undefined,
  segments: readonly string[],
  loginEnabled: boolean,
  agentReplies: boolean,
): boolean {
  if (!loginEnabled || !agentReplies) return false;
  if ((method ?? 'GET').toUpperCase() !== 'POST') return false;
  return WL_API_AGENT_REPLY_ALLOWLIST.some((pattern) =>
    matches(pattern, segments, undefined),
  );
}

/**
 * Calls (#2670): a host with login whose client turned `calls` on may POST
 * here; every other host gets the 404. Both routes also refuse a host request
 * unless the switch is on (see `calls.ts`). Recording has its own switch and
 * list (`WL_API_CALL_RECORDING_ALLOWLIST`).
 * - `livekit/rejoin`: "Refresh call" removes the signed-in person's own
 *   stale call sessions from the call room in the body (never anyone else's).
 * - `room-call-permissions`: lets the Space's call events through in its
 *   chat room when a Space admin's call cannot start (the handler checks the
 *   room is that Space's and that the caller may change the room's
 *   permissions); on a host only for the host's own Space.
 */
export const WL_API_CALL_ALLOWLIST: readonly string[] = [
  '/api/matrix/livekit/rejoin',
  '/api/matrix/room-call-permissions',
];

/**
 * Whether a host may make this call POST. Both values come from the host's
 * own registration (resolved server side from config), never from the
 * request.
 */
export function isApiCallAllowed(
  method: string | undefined,
  segments: readonly string[],
  loginEnabled: boolean,
  calls: boolean,
): boolean {
  if (!loginEnabled || !calls) return false;
  if ((method ?? 'GET').toUpperCase() !== 'POST') return false;
  return WL_API_CALL_ALLOWLIST.some((pattern) =>
    matches(pattern, segments, undefined),
  );
}

/**
 * Call recording (#2670): a host with login whose client turned `calls` and
 * `callRecording` on may POST here; every other host gets the 404. The route
 * also refuses a host request unless the switch is on (see `calls.ts`).
 * - `call-artifacts/upload`: adds a call's recording and transcript to the
 *   Space's memory. The path names no Space, so the handler compares the
 *   `spaceSlug` query with the host's own Space. The recording file itself
 *   goes through the upload route (`WL_API_SIGNED_IN_UPLOAD_ALLOWLIST`).
 */
export const WL_API_CALL_RECORDING_ALLOWLIST: readonly string[] = [
  '/api/matrix/call-artifacts/upload',
];

/**
 * Whether a host may make this recording POST. The values come from the
 * host's own registration (resolved server side from config), never from the
 * request.
 */
export function isApiCallRecordingAllowed(
  method: string | undefined,
  segments: readonly string[],
  loginEnabled: boolean,
  calls: boolean,
  callRecording: boolean,
): boolean {
  if (!loginEnabled || !calls || !callRecording) return false;
  if ((method ?? 'GET').toUpperCase() !== 'POST') return false;
  return WL_API_CALL_RECORDING_ALLOWLIST.some((pattern) =>
    matches(pattern, segments, undefined),
  );
}

/**
 * The upload route of the create forms (UploadThing): GET for the route config,
 * POST for the presigned URLs. The only non-`/api/v1` path and the only write
 * a host with login may call under `/api`; everything else a form writes is a
 * Server Action (a page POST). The route verifies the bearer itself: it
 * authenticates the person (a signed-in user of the app, as on the main app),
 * not Space membership.
 */
export const WL_API_SIGNED_IN_UPLOAD_ALLOWLIST: readonly string[] = [
  '/api/uploadthing',
];

/**
 * REST writes (and the reads that belong to them) a host with login may call,
 * by method and path. The only method-scoped write list under `/api`: every
 * other write a host makes is a Server Action (a page POST) or the upload POST.
 *
 * A rule applies only to a host that has login AND, when the rule names a
 * `createActions` value, whose client enabled it (so a client without `quest`
 * or `compass` cannot reach that value's routes even by calling them
 * directly). A rule without one (item discussions) applies to every host
 * with login. `:slug` is
 * pinned to the host's own Space. The list only makes a route reachable: every
 * handler runs `authorizeQuestWrite` or `authorizeContextWrite` (a bearer token
 * that verifies, and a member of that Space) and answers 401 or 403 otherwise.
 */
export const WL_API_WRITE_ALLOWLIST: readonly {
  methods: readonly string[];
  pattern: string;
  /** The `createActions` value the rule needs; absent: every host with login. */
  needs?: CreateAction;
}[] = [
  // Quest drafts (space members; delete stays author-only in the handler).
  {
    methods: ['GET', 'POST'],
    pattern: '/api/v1/spaces/:slug/quests/drafts',
    needs: 'quest',
  },
  {
    methods: ['GET', 'DELETE'],
    pattern: '/api/v1/spaces/:slug/quests/drafts/:draftId',
    needs: 'quest',
  },
  {
    methods: ['POST'],
    pattern: '/api/v1/spaces/:slug/quests/drafts/:draftId/room',
    needs: 'quest',
  },
  // The draft helper (an LLM call). The route itself refuses a host unless the
  // `WHITE_LABEL_QUEST_HELPER=on` switch is set (see `quest-helper.ts`).
  {
    methods: ['POST'],
    pattern: '/api/v1/spaces/:slug/quests/draft-assist',
    needs: 'quest',
  },
  // Submit: create the proposed quest, then link it to its proposal.
  { methods: ['POST'], pattern: '/api/v1/spaces/:slug/quests', needs: 'quest' },
  // PATCH links the quest to its proposal; DELETE rolls a quest back when the
  // proposal fails. Both keep the main app's rules in the core: PATCH by
  // field (members, lead-only fields, archived read-only), DELETE by the
  // lead or the creator of a still-proposed quest, never once ratified.
  // Wider than the create flow on purpose: hosts match the main app (the
  // quest edit screens on a host, #2910).
  {
    methods: ['PATCH', 'DELETE'],
    pattern: '/api/v1/spaces/:slug/quests/:questSlug',
    needs: 'quest',
  },
  // Item discussions (#2670), on every host with login (the chat panel
  // opens them; Messages lists them): open a quest's discussion room, creating
  // and linking it when it has none. The handler admits a member of the Space
  // only and finds the quest among that Space's quests.
  {
    methods: ['POST'],
    pattern: '/api/v1/spaces/:slug/quests/:questSlug/room',
  },
  // Store a Compass section's discussion room while it has none (the member's
  // chat client creates it). The handler admits a member of the Space only.
  {
    methods: ['POST'],
    pattern: '/api/v1/spaces/:slug/context/:contextSectionKey/room',
  },
  // Post a quest update (the Updates tab form). The core checks that the
  // actor may post on that quest; `:questSlug` never takes the static route
  // names (`RESERVED_QUEST_SLUGS`).
  {
    methods: ['POST'],
    pattern: '/api/v1/spaces/:slug/quests/:questSlug/updates',
    needs: 'quest',
  },
  {
    methods: ['POST'],
    pattern: '/api/v1/spaces/:slug/quests/:questSlug/tasks',
    needs: 'quest',
  },
  {
    methods: ['PATCH'],
    pattern: '/api/v1/spaces/:slug/quests/:questSlug/tasks/:taskSlug',
    needs: 'quest',
  },
  // Compass (#2901). PATCH: save a section's draft, suggest or cancel its
  // removal (the route refuses a discussion room from a host, which stores it
  // through the section's `room` route). DELETE: withdraw a suggested section
  // that is not on voting (the core refuses anything else). `:contextSectionKey` is a
  // real section key only, so `sections` and `propose` never match it.
  {
    methods: ['PATCH', 'DELETE'],
    pattern: '/api/v1/spaces/:slug/context/:contextSectionKey',
    needs: 'compass',
  },
  // Suggest a new section (or restoring a removed one).
  {
    methods: ['POST'],
    pattern: '/api/v1/spaces/:slug/context/sections',
    needs: 'compass',
  },
  // Link the chosen sections to the ratify proposal just created (the
  // proposal is the Space's own document; the core checks it).
  {
    methods: ['POST'],
    pattern: '/api/v1/spaces/:slug/context/propose',
    needs: 'compass',
  },
];

/**
 * Whether a host WITH login may make this REST write. `createActions` is the
 * client's enabled list (from the host's registration, never the request).
 * GET and HEAD reads of these paths that are also on a read list stay
 * allowed there; this only adds the methods listed on the rule.
 */
export function isApiWriteAllowed(
  method: string | undefined,
  segments: readonly string[],
  ownSlug: string | undefined,
  loginEnabled: boolean,
  createActions: readonly string[] | undefined,
): boolean {
  if (!loginEnabled || ownSlug === undefined) return false;
  const upper = (method ?? 'GET').toUpperCase();
  const enabled = createActions ?? [];
  return WL_API_WRITE_ALLOWLIST.some(
    (rule) =>
      (rule.needs === undefined || enabled.includes(rule.needs)) &&
      rule.methods.includes(upper) &&
      matches(rule.pattern, segments, ownSlug),
  );
}

/**
 * The allowlist for one host: the base list, plus the signed-in list when the
 * host has login. `loginEnabled` comes from the host's own registration
 * (resolved server side from config), never from the request.
 */
export function apiAllowlistFor(loginEnabled: boolean): readonly string[] {
  return loginEnabled
    ? [...WL_API_READ_ALLOWLIST, ...WL_API_SIGNED_IN_READ_ALLOWLIST]
    : WL_API_READ_ALLOWLIST;
}

/**
 * Whether a host WITH login may make this POST read (`loginEnabled` from the
 * host's own registration, as for `apiAllowlistFor`).
 */
export function isApiPostReadAllowed(
  method: string | undefined,
  segments: readonly string[],
  loginEnabled: boolean,
): boolean {
  if (!loginEnabled) return false;
  if ((method ?? 'GET').toUpperCase() !== 'POST') return false;
  return WL_API_SIGNED_IN_POST_READ_ALLOWLIST.some((pattern) =>
    matches(pattern, segments, undefined),
  );
}

/**
 * Whether a host WITH login may make this GET-only call (`loginEnabled` from
 * the host's own registration, as for `apiAllowlistFor`).
 */
export function isApiGetOnlyAllowed(
  method: string | undefined,
  segments: readonly string[],
  loginEnabled: boolean,
): boolean {
  if (!loginEnabled) return false;
  if ((method ?? 'GET').toUpperCase() !== 'GET') return false;
  return WL_API_SIGNED_IN_GET_ONLY_ALLOWLIST.some((pattern) =>
    matches(pattern, segments, undefined),
  );
}

/**
 * Whether a host WITH login may call this upload path (`loginEnabled` from the
 * host's own registration, as for `apiAllowlistFor`).
 */
export function isApiUploadAllowed(
  method: string | undefined,
  segments: readonly string[],
  loginEnabled: boolean,
): boolean {
  if (!loginEnabled) return false;
  const upper = (method ?? 'GET').toUpperCase();
  if (upper !== 'GET' && upper !== 'HEAD' && upper !== 'POST') return false;
  return WL_API_SIGNED_IN_UPLOAD_ALLOWLIST.some((pattern) =>
    matches(pattern, segments, undefined),
  );
}

const PARAM_SEGMENT = /^[A-Za-z0-9_.-]{1,200}$/;
// Stored person slugs come from free-text nicknames, so they may hold non-ASCII
// letters; separators, control characters and dot segments are still refused.
// eslint-disable-next-line no-control-regex
const PERSON_SEGMENT = /^[^/\\\x00-\x1f\x7f]{1,200}$/;
/** Document slugs come from `slugify` and may hold a few more characters. */
const DOCUMENT_SLUG_SEGMENT = /^[A-Za-z0-9_.~+*$()'!:@-]{1,255}$/;
/**
 * A Matrix room id: `!` and an opaque part, then the server name and an
 * optional port (older room versions), or the opaque part alone (room version
 * 12). At most 255 characters, as the Matrix spec allows.
 */
const ROOM_ID_SEGMENT =
  /^![A-Za-z0-9._~+=-]{1,254}(?::[A-Za-z0-9.-]{1,253}(?::[0-9]{1,5})?)?$/;
const ALLOWED_METHODS = new Set(['GET', 'HEAD']);

function matches(
  pattern: string,
  segments: readonly string[],
  ownSlug: string | undefined,
): boolean {
  const expected = pattern.split('/').filter(Boolean);
  if (expected.length !== segments.length) return false;
  return expected.every((part, index) => {
    const actual = segments[index] as string;
    // `:slug` is the Space slug: only the host's own Space is allowed.
    if (part === ':slug') {
      return (
        ownSlug !== undefined &&
        actual === ownSlug &&
        PARAM_SEGMENT.test(actual)
      );
    }
    // A draft id: digits only (`drafts/:draftId`).
    if (part === ':draftId') return /^[1-9][0-9]{0,14}$/.test(actual);
    if (part === ':documentSlug') return DOCUMENT_SLUG_SEGMENT.test(actual);
    if (part === ':roomId') {
      return actual.length <= 255 && ROOM_ID_SEGMENT.test(actual);
    }
    if (part === ':questSlug') {
      return (
        // Static routes beside `quests/[questSlug]` (drafts, draft helper,
        // create page) are not quest slugs and are not served on a host.
        PARAM_SEGMENT.test(actual) && !RESERVED_QUEST_SLUGS.includes(actual)
      );
    }
    if (part === ':personSlug') {
      return (
        PERSON_SEGMENT.test(actual) &&
        actual !== '.' &&
        actual !== '..' &&
        !RESERVED_PERSON_SLUGS.includes(actual)
      );
    }
    if (part === ':contextSectionKey') {
      // Built-in keys or `custom-…`; the write-only routes beside
      // `context/[sectionKey]` are not section keys.
      return PARAM_SEGMENT.test(actual) && isSpaceContextSectionKey(actual);
    }
    return part.startsWith(':') ? PARAM_SEGMENT.test(actual) : part === actual;
  });
}

/**
 * Whether a mapped host may call this API path with this method. `segments`
 * are the decoded path segments, `api` first (already validated by `splitPath`).
 * `ownSlug` is the host's Space: a Space-scoped (`:slug`) path is allowed for
 * that slug only, and fails closed when it is not given.
 */
export function isApiReadAllowed(
  method: string | undefined,
  segments: readonly string[],
  ownSlug?: string,
  allowlist: readonly string[] = WL_API_READ_ALLOWLIST,
): boolean {
  if (!ALLOWED_METHODS.has((method ?? 'GET').toUpperCase())) return false;
  return allowlist.some((pattern) => matches(pattern, segments, ownSlug));
}

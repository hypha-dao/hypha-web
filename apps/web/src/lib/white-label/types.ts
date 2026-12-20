/**
 * White-label types. Pure: no Next or React imports, so the resolver can be
 * unit-tested and reused by middleware, layouts and (later) a registry loader.
 */
import type { CREATE_ACTIONS, WL_TABS } from './constants';

/**
 * Where a card for a detail page (proposal, person) opens: `embedded` serves
 * the page read-only inside the white-label tree (default); `full-app` leaves
 * to the full app in a new tab, as before the details were served.
 */
export type DetailView = 'embedded' | 'full-app';

/**
 * What a visitor sees for an action the delivery cannot perform (create flows,
 * Claim, Join, ...): `hide` (default) shows nothing; `full-app` shows the
 * control as a link to the same Space in the full app (new tab).
 */
export type UnsupportedActions = 'hide' | 'full-app';

/** A create flow a host with login may offer (see `CREATE_ACTIONS`). */
export type CreateAction = (typeof CREATE_ACTIONS)[number];

/** A tab of the Space menu a client may show (see `WL_TABS`). */
export type Tab = (typeof WL_TABS)[number];

/** One Space a client may show in an iframe, with the origins allowed to frame it. */
export type WhiteLabelSpaceRecord = {
  /** Space slug as in the main app. */
  slug: string;
  /** Normalised origins (`https://host[:port]`) allowed to frame this Space. */
  framingOrigins: string[];
};

/** A client record of the iframe delivery. Same shape the future registry will return. */
export type WhiteLabelClientRecord = {
  id: string;
  /** Absent means `embedded`; an invalid value was parsed to `full-app`. */
  detailView?: DetailView;
  /** Absent means `hide`; an invalid value was parsed to `hide`. */
  unsupportedActions?: UnsupportedActions;
  /** Absent means none; unknown values were dropped by the parser. */
  createActions?: CreateAction[];
  /**
   * Tabs to show, in this order (the first is the landing). Absent means all
   * tabs in product order; an invalid, empty or all-unknown value was parsed to
   * absent (fail open: hiding is presentation, not access control).
   */
  tabs?: Tab[];
  spaces: WhiteLabelSpaceRecord[];
};

/**
 * Login settings of a mapped host. Public values only (they reach the browser).
 * Parsed and carried to the layout in PR 1; used by the Privy provider in PR 2.
 */
export type WhiteLabelAuthConfig = {
  /** Privy app-client id of this host (never a `NEXT_PUBLIC_*` build value). */
  privyClientId: string;
  /** Verified cookie domain of that client: this host or a parent of it. */
  cookieDomain: string;
};

/** One host a client has mapped, serving exactly one Space at its root. */
export type WhiteLabelHostRecord = {
  /** Normalised host (`partner.example`; `localhost` forms may carry a port). */
  host: string;
  spaceSlug: string;
  authConfig?: WhiteLabelAuthConfig;
};

/** A client record of the host delivery (A1). */
export type WhiteLabelHostClientRecord = {
  id: string;
  /** Absent means `embedded`; an invalid value was parsed to `full-app`. */
  detailView?: DetailView;
  /** Absent means `hide`; an invalid value was parsed to `hide`. */
  unsupportedActions?: UnsupportedActions;
  /** Absent means none; unknown values were dropped by the parser. */
  createActions?: CreateAction[];
  /**
   * Tabs to show, in this order (the first is the landing). Absent means all
   * tabs in product order; an invalid, empty or all-unknown value was parsed to
   * absent (fail open: hiding is presentation, not access control).
   */
  tabs?: Tab[];
  /**
   * AI agent replies (@AI Agents in chat and item discussions) on this
   * client's hosts with login. Only `true` turns them on; absent or anything
   * else is off (each reply is a paid model call).
   */
  agentReplies?: boolean;
  /**
   * Voice and video calls on this client's hosts with login whose Space shows
   * Messages. Only `true` turns them on; absent or anything else is off
   * (calls use media servers and send notifications).
   */
  calls?: boolean;
  /**
   * Recording and transcripts in those calls. Only `true` turns them on, and
   * only where `calls` is on; absent or anything else is off (recordings are
   * stored in the Space's memory).
   */
  callRecording?: boolean;
  hosts: WhiteLabelHostRecord[];
};

export type WhiteLabelConfig = {
  /** Iframe delivery (`/embed`). */
  clients: WhiteLabelClientRecord[];
  /** Host delivery (A1). Empty means no host is mapped. */
  hostClients: WhiteLabelHostClientRecord[];
  /**
   * Hosts the main app is served on. With hosts mapped, any other host is not
   * served (a name attached to the project but not mapped must not show the app).
   */
  mainHosts: string[];
};

export type ResolveOptions = {
  /** Locale codes accepted as the optional segment after the Space slug. */
  locales: readonly string[];
  defaultLocale: string;
  /**
   * Raw `Accept-Language` header. Used only when the path carries no locale
   * (a cookie is not an option in the iframe: cross-site frames do not send
   * `SameSite=Lax`).
   */
  acceptLanguage?: string | null;
  /**
   * Value of the `client` query parameter (embed only). Names the client when
   * several approve the same Space; ignored on a mapped host.
   */
  clientParam?: string | null;
  /**
   * Raw `Referer` header (embed only). Used only when the parameter is absent
   * and several clients approve the Space: a best guess of the client from the
   * embedding page's origin.
   */
  referer?: string | null;
  /** Value of the locale cookie. Used when the path names no locale. */
  localeCookie?: string | null;
  /** HTTP method; the `/api` allowlist of a mapped host is GET and HEAD only. */
  method?: string;
};

/** Iframe delivery (`/embed`). */
export type ResolvedSpace = {
  mode: 'embed';
  /** Client ids that approved this Space (config order). */
  clientIds: string[];
  /**
   * Embed: the client whose settings apply (named by the `client` parameter,
   * or the only approving client). Absent when several approve the Space and
   * none was named: defaults apply. Host: see `ResolvedHost.clientId`.
   */
  clientId?: string;
  spaceSlug: string;
  locale: string;
  /**
   * Embed: the selected client's framing origins for this Space; with several
   * approving clients and none selected, their union (so the page can load).
   */
  framingOrigins: string[];
  /**
   * Embed: the selected client's value (`embedded` when none is selected).
   * Host: the owning client's value.
   */
  detailView: DetailView;
  /**
   * Embed: the selected client's value (`hide` when none is selected).
   * Host: the owning client's value, `hide` when unset.
   */
  unsupportedActions: UnsupportedActions;
  /**
   * Create flows on offer. Embed: the selected client's list (none when no
   * client is selected); the iframe has no login, so nothing uses it yet.
   * Host: the owning client's list, and only when the host has login settings.
   */
  createActions: CreateAction[];
  /**
   * The tabs the selected client lists, in its order. Absent when it lists none
   * (or none is selected): the Space's screen settings decide the menu.
   */
  tabs?: Tab[];
  /** True when the path named no tab: the visitor lands on the first tab. */
  landing: boolean;
};

/** Host delivery: the one client that owns the host, and its Space. */
export type ResolvedHost = Omit<ResolvedSpace, 'mode'> & {
  mode: 'host';
  clientId: string;
  spaces: string[];
  authConfig?: WhiteLabelAuthConfig;
  /** True when the locale came from the path: middleware remembers it in a cookie. */
  localeFromPath: boolean;
  /** The client turned agent replies on and the host has login. */
  agentReplies: boolean;
  /** The client turned calls on and the host has login. */
  calls: boolean;
  /** The client turned call recording on, and `calls` is on. */
  callRecording: boolean;
};

export type NotFoundReason =
  | 'internal-prefix'
  | 'unapproved-space'
  | 'malformed-path'
  | 'api-not-served'
  | 'unknown-host'
  | 'api-not-allowed'
  | 'embed-not-served'
  | 'method-not-allowed'
  | 'tab-hidden';

export type ResolveDecision =
  /** Not white label: handled by the existing middleware chain. */
  | { kind: 'pass' }
  /** Serve the internal tree. `pathname` is the internal `/wl/...` path. */
  | ({ kind: 'rewrite'; pathname: string } & (ResolvedSpace | ResolvedHost))
  /**
   * An `/api` read a mapped host may call. The route runs; `spaceSlug` is the
   * host's Space, passed on so handlers can scope what they return to it.
   */
  | {
      kind: 'api-allow';
      spaceSlug: string;
      /** The host's client turned agent replies on (host with login only). */
      agentReplies?: true;
      /** The host's client turned calls on (host with login only). */
      calls?: true;
      /** The host's client turned call recording on (with `calls` only). */
      callRecording?: true;
    }
  /** Not served: unapproved slug, internal prefix reached from outside, odd path. */
  | { kind: 'not-found'; reason: NotFoundReason };

/** Public prefix of the iframe delivery. */
export const EMBED_PREFIX = 'embed';
/**
 * Query parameter that names the client in the iframe delivery (`/embed`). It
 * picks one client's settings when several approve the same Space.
 */
export const WL_CLIENT_PARAM = 'client';
/** Internal prefix of the white-label tree. Never served to outside requests. */
export const INTERNAL_PREFIX = 'wl';
/** First path segment of the app's own API. */
export const API_PREFIX = 'api';

/** How a request reaches the white-label tree. */
export type WhiteLabelMode = 'embed' | 'host';

/** Request headers set by middleware after resolving. Stripped on the way in. */
export const WL_SPACE_HEADER = 'x-hypha-wl-space';
export const WL_MODE_HEADER = 'x-hypha-wl-mode';
/** Resolved client id (host mode). */
export const WL_CLIENT_HEADER = 'x-hypha-wl-client';
/** JSON of the host's auth config (host mode, when configured). Public values only. */
export const WL_AUTH_HEADER = 'x-hypha-wl-auth';
/** How a card opens a detail page: `embedded` (overlay on the host) or `full-app`. */
export const WL_DETAIL_VIEW_HEADER = 'x-hypha-wl-detail-view';
/** What a visitor sees for an action the delivery cannot perform: `hide` or `full-app`. */
export const WL_UNSUPPORTED_ACTIONS_HEADER = 'x-hypha-wl-unsupported-actions';
/** Create flows the host may offer (comma-joined known values), host with login only. */
export const WL_CREATE_ACTIONS_HEADER = 'x-hypha-wl-create-actions';
/**
 * Tabs the client lists, in its order (comma-joined known ids). Absent when the
 * client lists none: the Space's screen settings decide (see `spaceTabs`).
 */
export const WL_TABS_HEADER = 'x-hypha-wl-tabs';
/**
 * `on` when the host's client turned agent replies on (host with login only).
 * Set on page requests and on the `/api` requests of that host; absent: off.
 */
export const WL_AGENT_REPLIES_HEADER = 'x-hypha-wl-agent-replies';
/**
 * `on` when the host's client turned calls on (host with login only). Set on
 * page requests and on the call `/api` requests of that host; absent: off.
 */
export const WL_CALLS_HEADER = 'x-hypha-wl-calls';
/**
 * `on` when the host's client turned call recording on and its calls are on.
 * Set on page requests and on the recording `/api` request of that host;
 * absent: off.
 */
export const WL_CALL_RECORDING_HEADER = 'x-hypha-wl-call-recording';
/** `1` when the request path named no tab (the visitor is on the bare path). */
export const WL_LANDING_HEADER = 'x-hypha-wl-landing';
/**
 * URL fragment the server adds when it sends the bare path to the Space's first
 * tab: the landing guard then treats that URL as the landing (energy and the
 * pipeline are only known in the browser) and removes the fragment.
 */
export const WL_LANDING_HASH = 'wl-landing';
/** Set on requests middleware sends to the white-label 404 (see global-not-found). */
export const WL_NOT_FOUND_HEADER = 'x-hypha-wl-not-found';
export const WL_REQUEST_HEADERS = [
  WL_SPACE_HEADER,
  WL_MODE_HEADER,
  WL_CLIENT_HEADER,
  WL_AUTH_HEADER,
  WL_DETAIL_VIEW_HEADER,
  WL_UNSUPPORTED_ACTIONS_HEADER,
  WL_CREATE_ACTIONS_HEADER,
  WL_TABS_HEADER,
  WL_AGENT_REPLIES_HEADER,
  WL_CALLS_HEADER,
  WL_CALL_RECORDING_HEADER,
  WL_LANDING_HEADER,
  WL_NOT_FOUND_HEADER,
] as const;

/**
 * Create flows a client may enable on a host with login. Two proposal types
 * are separate values on purpose: a single `proposal` value would widen for
 * every client when a type is added. New types get new values. `compass`
 * covers the Compass section writes (edit a draft, suggest or withdraw a
 * section, suggest a removal) and its ratify proposal. `wallet` covers the
 * Wallet tab's transfers signed by the visitor (send to an address, withdraw
 * to an address, pay the Space's treasury); it adds no page and no `/api`
 * route, and `WHITE_LABEL_WALLET_ACTIONS=off` turns it off on every host (see
 * `wallet.ts`). List it only for a client whose Space shows its Wallet screen.
 */
export const CREATE_ACTIONS = [
  'signal',
  'agreement',
  'contribution',
  'quest',
  'compass',
  'wallet',
] as const;

/** Section shown when `/embed/<slug>` or the host root has no section segment. */
export const LANDING_SECTION = 'overview';

/**
 * The sections the `(wl)` tree serves (one page each under `wl/[id]/[lang]`).
 * Disjoint from the locale codes (tested): in host mode the first path segment
 * is a locale or a section.
 */
export const WL_SECTIONS = [
  'overview',
  'agreements',
  'banking',
  'calendar',
  'coherence',
  'compass',
  'ecosystem-navigation',
  'energy',
  'members',
  'memory',
  'messages',
  'pipeline',
  'quests',
  'rewards',
  'treasury',
  'wallet',
] as const;

/**
 * The tabs white-label can serve: what a client's `tabs` may list, and the
 * limit of the default menu, which follows the Space's own order and hidden
 * screens (see `spaceTabs`). A tab joins the list when its page is built.
 * `banking` and `rewards` are sections but not tabs: Banking is reached from
 * Treasury and Rewards from the Overview dashboard, as in the main app, and
 * each follows its parent (see `isTabVisible`). A client's `tabs` that lists
 * either drops it when parsed. `compass` is the Space's `context` screen: the
 * tab id is the URL segment (see `tabOfScreen`). `wallet` is the Space's
 * Wallet screen under the same key and segment; it needs login (see
 * `WL_LOGIN_ONLY_TABS`). `messages` is the Space's Messages screen, also
 * login only.
 */
export const WL_TABS = [
  'overview',
  'energy',
  'compass',
  'agreements',
  'quests',
  'members',
  'treasury',
  'coherence',
  'pipeline',
  'memory',
  'calendar',
  'ecosystem-navigation',
  'wallet',
  'messages',
] as const;

/**
 * Tabs served only on a host with login: the page reads the signed-in
 * visitor's own data. Everywhere else (a read-only host, the frame) they are
 * the white-label 404 and out of the menu. See `withoutLoginOnlyTabs`.
 */
export const WL_LOGIN_ONLY_TABS: readonly string[] = ['wallet', 'messages'];

/** Cookie next-intl uses for the chosen locale. */
export const WL_LOCALE_COOKIE = 'NEXT_LOCALE';

/**
 * Internal path for white-label 404s. It matches no route on purpose, so Next
 * renders the single global-not-found, which picks the bare shell from the
 * `WL_NOT_FOUND_HEADER` set alongside it.
 */
export const INTERNAL_NOT_FOUND_PATH = `/${INTERNAL_PREFIX}/_`;

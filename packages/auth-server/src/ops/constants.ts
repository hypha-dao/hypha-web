/**
 * Closed lists and patterns the ops commands check before they write. They mirror the CHECK
 * constraints of migrations 0108, 0113 and 0135 (the database refuses anything else); a test compares
 * them with the Drizzle schema files, so the two cannot drift apart.
 */
export const CHANNEL_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}$/;
/** No channel may have these slugs: in a request, `all` means every channel (#2785). */
export const RESERVED_CHANNEL_SLUGS = ['all'] as const;
export const SOURCE_ENVIRONMENT_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
export const DEFAULT_SOURCE_ENVIRONMENT = 'production';
/** What a source is for (`channel_sources.purpose`, migration 0116): `main` is the one requests read. */
export const SOURCE_PURPOSE_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
export const MAIN_SOURCE_PURPOSE = 'main';

/** Any other host is not on this computer, and needs `--yes`. */
export const LOCAL_HOSTS: ReadonlySet<string> = new Set([
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
]);

export const CHANNEL_STATUSES = [
  'pending',
  'active',
  'suspended',
  'revoked',
] as const;
export type ChannelStatus = (typeof CHANNEL_STATUSES)[number];

export const CLIENT_PROFILE_KINDS = [
  'first_party',
  'integrator',
  'mcp_host',
  'white_label',
] as const;
export type ClientProfileKind = (typeof CLIENT_PROFILE_KINDS)[number];

export const CLIENT_PROFILE_STATUSES = [
  'pending',
  'active',
  'suspended',
  'revoked',
] as const;
export type ClientProfileStatus = (typeof CLIENT_PROFILE_STATUSES)[number];

export const SOURCE_LEVELS = ['L0', 'L1', 'L2'] as const;
export type SourceLevel = (typeof SOURCE_LEVELS)[number];
export const SOURCE_PROVIDERS = ['neon'] as const;
export type SourceProvider = (typeof SOURCE_PROVIDERS)[number];
/** A source can be added as `provisioning` (database being made) or `active` (ready). */
export const ADD_SOURCE_STATUSES = ['provisioning', 'active'] as const;
export type AddSourceStatus = (typeof ADD_SOURCE_STATUSES)[number];

/** The two states of a share or an inclusion between channels (#2785). */
export const CHANNEL_SHARE_STATUSES = ['active', 'ended'] as const;
export type ChannelShareStatus = (typeof CHANNEL_SHARE_STATUSES)[number];
/** The ceiling every share gets: read only until writes across channels exist (#2805). */
export const SHARE_CEILING_SCOPES = ['spaces:read'] as const;

/** Display names, as the CHECKs: 1-120 characters after trimming. */
export const DISPLAY_NAME_MAX = 120;

/**
 * SQL test, on a `channel_sources` row aliased `s`: a source the request path can read. An `env:`
 * reference must pass the same name rules as the secret store (`@hypha-platform/core/secrets/server`:
 * an upper-case name ending in `_DB_URL` or `_DATABASE_URL`); an `enc:` one must be an app-tier
 * secret. It does not prove the deployed app holds the key or the variable (the script cannot see
 * them). Used by channel activation and by `reconcile`, so both agree.
 */
export const REQUEST_READABLE_SOURCE_SQL = `(
  (s.secret_ref ~ '^env:[A-Z][A-Z0-9_]{0,127}$' and s.secret_ref ~ '_(DB|DATABASE)_URL$')
  or exists (select 1 from control_plane_secrets k
              where 'enc:' || k.id::text = s.secret_ref and k.tier = 'app'))`;

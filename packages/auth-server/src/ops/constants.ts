/**
 * Closed lists and patterns the ops commands check before they write. They mirror the CHECK
 * constraints of migrations 0108 and 0113 (the database refuses anything else); a test compares
 * them with the Drizzle schema files, so the two cannot drift apart.
 */
export const CHANNEL_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}$/;
export const SOURCE_ENVIRONMENT_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
export const DEFAULT_SOURCE_ENVIRONMENT = 'production';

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

/** Display names, as the CHECKs: 1-120 characters after trimming. */
export const DISPLAY_NAME_MAX = 120;

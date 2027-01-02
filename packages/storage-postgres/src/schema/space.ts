import {
  InferInsertModel,
  InferSelectModel,
  relations,
  sql,
} from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import { commonDateFields } from './shared';
import { categories } from './categories';
import { spaceFlags } from './flags';
import { AnyPgColumn } from 'drizzle-orm/pg-core';

export const spaces = pgTable(
  'spaces',
  {
    id: serial('id').primaryKey(),
    logoUrl: text('logo_url'),
    ecosystemLogoUrlLight: text('ecosystem_logo_url_light'),
    ecosystemLogoUrlDark: text('ecosystem_logo_url_dark'),
    leadImage: text('lead_image'),
    title: text('title').notNull(),
    description: text('description').notNull().default('SHOULD NOT BE EMPTY'),
    slug: text('slug').notNull().unique(),
    web3SpaceId: integer('web3_space_id'),
    links: jsonb('links').$type<string[]>().notNull().default([]),
    categories: jsonb('categories')
      .$type<Array<(typeof categories.enumValues)[number]>>()
      .notNull()
      .default([]),
    parentId: integer('parent_id').references((): AnyPgColumn => spaces.id),
    address: text('web3_address'),
    isArchived: boolean('is_archived').notNull().default(false),
    flags: jsonb('flags')
      .$type<Array<(typeof spaceFlags.enumValues)[number]>>()
      .notNull()
      .default([]),
    /** Canonical Matrix room id for space-level chat (!id:server). */
    chatRoomId: text('chat_room_id'),
    latitude: doublePrecision('latitude'),
    longitude: doublePrecision('longitude'),
    locationLabel: text('location_label'),
    locationSource: text('location_source'),
    locatedAt: timestamp('located_at'),
    signalWorkflow: jsonb('signal_workflow')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    /** When true, Pipeline tab and APIs are available for this space. */
    pipelineEnabled: boolean('pipeline_enabled').notNull().default(false),
    /** When true, the Task Board tab and API are available for this space. */
    taskBoardEnabled: boolean('task_board_enabled').notNull().default(false),
    /**
     * Screen order, hidden screens, overview sections, and custom names.
     * `{}` keeps the default order. Pipeline visibility is `pipelineEnabled`
     * and Task Board visibility is `taskBoardEnabled`.
     * Custom names live in `labels` as screen, then locale, then text.
     */
    screenLayout: jsonb('screen_layout')
      .$type<{
        order?: string[];
        hidden?: string[];
        /** Web-on screens omitted from the mobile bottom nav. */
        hiddenMobile?: string[];
        showBanner?: boolean;
        /** False hides the banner below xl when showBanner is on. */
        showBannerMobile?: boolean;
        overview?: {
          order?: string[];
          hidden?: string[];
          rail?: string[];
          /** Web-on sections omitted below xl (mobile menu). */
          hiddenMobile?: string[];
          /** Custom section titles: section key, then locale, then the title. */
          labels?: Record<string, Record<string, string>>;
        };
        /** Custom screen names: screen key, then locale, then the label. */
        labels?: Record<string, Record<string, string>>;
      }>()
      .notNull()
      .default({}),
    /**
     * Saved look. Null keeps the default: Energy when the space has energy
     * enabled, otherwise Hypha (accent sampled from the images).
     */
    theme: jsonb('theme').$type<{
      template: 'hypha' | 'energy' | 'brand';
      accent?: string;
      accentDeep?: string;
      paper?: string;
      ink?: string;
      button: 'square' | 'soft' | 'pill';
      fontHeading?: string;
      fontBody?: string;
      card?: 'square' | 'soft';
      labelCase?: 'upper' | 'sentence';
      paperDark?: string;
      inkDark?: string;
      accentEnd?: string;
      selection?: string;
      note?: string;
    } | null>(),
    /** Space-scoped pipeline settings (e.g. configurable regions). */
    pipelineConfig: jsonb('pipeline_config')
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    ...commonDateFields,
  },
  (table) => [
    index('search_index_spaces').using(
      'gin',
      sql`(
          setweight(to_tsvector('english', ${table.title}), 'A') ||
          setweight(to_tsvector('english', ${table.description}), 'B')
      )`,
    ),
    // Lookup indexes (migration 0153).
    index('spaces_parent_id_idx').on(table.parentId),
    index('spaces_web3_space_id_idx').on(table.web3SpaceId),
  ],
);

export type Space = InferSelectModel<typeof spaces>;
export type NewSpace = InferInsertModel<typeof spaces>;

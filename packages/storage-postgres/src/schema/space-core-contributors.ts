import {
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  index,
  unique,
} from 'drizzle-orm/pg-core';
import { InferInsertModel, InferSelectModel } from 'drizzle-orm';
import { commonDateFields } from './shared';
import { originChecks, originColumns } from './origin';
import { spaces } from './space';
import { people } from './people';
import { documents } from './document';

export type CoreContributorPayout = {
  amount: string;
  token: string;
};

export const spaceCoreContributors = pgTable(
  'space_core_contributors',
  {
    id: serial('id').primaryKey(),
    spaceId: integer('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    personId: integer('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    documentId: integer('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    roleTitle: text('role_title').notNull(),
    durationValue: integer('duration_value').notNull(),
    durationUnit: text('duration_unit').notNull(),
    /**
     * Share of full time the role takes, a whole percent from 1 to 100
     * (CHECK in migration 0145). Null on roles saved before the field existed.
     */
    timeCommitmentPercent: integer('time_commitment_percent'),
    frequency: text('frequency').notNull(),
    /** Optional (NOT NULL dropped in migration 0148): null when not stated. */
    compensationPeriod: text('compensation_period'),
    payouts: jsonb('payouts')
      .$type<CoreContributorPayout[]>()
      .notNull()
      .default([]),
    responsibilities: jsonb('responsibilities')
      .$type<string[]>()
      .notNull()
      .default([]),
    status: text('status').notNull().default('proposed'),
    startsAt: timestamp('starts_at', { withTimezone: true }),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    creatorPersonId: integer('creator_person_id').references(() => people.id, {
      onDelete: 'set null',
    }),
    ...originColumns,
    ...commonDateFields,
  },
  (table) => [
    ...originChecks(table, 'space_core_contributors'),
    unique('space_core_contributors_document_id_unique').on(table.documentId),
    index('space_core_contributors_space_id_idx').on(table.spaceId),
    index('space_core_contributors_person_id_idx').on(table.personId),
    index('space_core_contributors_document_id_idx').on(table.documentId),
    index('space_core_contributors_space_status_idx').on(
      table.spaceId,
      table.status,
    ),
  ],
);

export type SpaceCoreContributor = InferSelectModel<
  typeof spaceCoreContributors
>;
export type NewSpaceCoreContributor = InferInsertModel<
  typeof spaceCoreContributors
>;

export type CoreContributorUpdateLinkItem = {
  label: string;
  url: string;
};

export const spaceCoreContributorUpdates = pgTable(
  'space_core_contributor_updates',
  {
    id: serial('id').primaryKey(),
    spaceId: integer('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    personId: integer('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    authorPersonId: integer('author_person_id').references(() => people.id, {
      onDelete: 'set null',
    }),
    authorName: text('author_name').notNull(),
    authorAvatarUrl: text('author_avatar_url'),
    text: text('text').notNull(),
    links: jsonb('links')
      .$type<CoreContributorUpdateLinkItem[]>()
      .notNull()
      .default([]),
    ...originColumns,
    ...commonDateFields,
  },
  (table) => [
    ...originChecks(table, 'space_core_contributor_updates'),
    index('space_core_contributor_updates_space_person_created_idx').on(
      table.spaceId,
      table.personId,
      table.createdAt,
    ),
  ],
);

export type SpaceCoreContributorUpdate = InferSelectModel<
  typeof spaceCoreContributorUpdates
>;
export type NewSpaceCoreContributorUpdate = InferInsertModel<
  typeof spaceCoreContributorUpdates
>;

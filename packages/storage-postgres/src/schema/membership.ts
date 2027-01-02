import { InferInsertModel, InferSelectModel, relations } from 'drizzle-orm';
import {
  pgTable,
  serial,
  integer,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { commonDateFields } from './shared';
import { people } from './people';
import { spaces } from './space';

export const memberships = pgTable(
  'memberships',
  {
    id: serial('id').primaryKey(),
    personId: integer('person_id')
      .notNull()
      .references(() => people.id),
    spaceId: integer('space_id')
      .notNull()
      .references(() => spaces.id),
    ...commonDateFields,
  },
  (table) => [
    uniqueIndex('person_space_idx').on(table.personId, table.spaceId),
    // person_space_idx leads with person_id; this one serves "members of a space" (migration 0153).
    index('memberships_space_id_person_id_idx').on(
      table.spaceId,
      table.personId,
    ),
  ],
);

export type Membership = InferSelectModel<typeof memberships>;
export type NewMembership = InferInsertModel<typeof memberships>;

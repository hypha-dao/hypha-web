import {
  integer,
  pgTable,
  serial,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

import { commonDateFields } from './shared';
import { people } from './people';
import { spaces } from './space';

/**
 * A reusable invite anyone can open, like a Discord invite.
 * Layout, language, and appearance are chosen when the link is copied and
 * travel on the URL, so one row per space is enough.
 */
export const spaceInviteLinks = pgTable(
  'space_invite_links',
  {
    id: serial('id').primaryKey(),
    spaceId: integer('space_id')
      .notNull()
      .references(() => spaces.id),
    inviterPersonId: integer('inviter_person_id')
      .notNull()
      .references(() => people.id),
    code: text('code').notNull(),
    ...commonDateFields,
  },
  (table) => [
    uniqueIndex('space_invite_links_code_unique').on(table.code),
    uniqueIndex('space_invite_links_space_unique').on(table.spaceId),
  ],
);

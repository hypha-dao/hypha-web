import {
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
} from 'drizzle-orm/pg-core';
import { InferInsertModel, InferSelectModel } from 'drizzle-orm';
import { commonDateFields } from './shared';
import { spaces } from './space';
import { people } from './people';

/**
 * Unfinished create-proposal form of one person in one space. Private to the
 * person who created it: every read and write names `author_person_id`. Not a
 * document and not a proposal: nothing here is on chain or visible to the space.
 * `proposal_type` is the key of the create form (see the proposal draft registry
 * in core); `payload` holds that form's values.
 */
export const proposalDrafts = pgTable(
  'proposal_drafts',
  {
    id: serial('id').primaryKey(),
    spaceId: integer('space_id')
      .notNull()
      .references(() => spaces.id, { onDelete: 'cascade' }),
    authorPersonId: integer('author_person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    proposalType: text('proposal_type').notNull(),
    /** The form's title, kept beside the payload so lists never read the payload. */
    title: text('title').notNull().default(''),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull(),
    ...commonDateFields,
  },
  (table) => [
    index('proposal_drafts_author_updated_idx').on(
      table.authorPersonId,
      table.updatedAt,
    ),
    index('proposal_drafts_space_author_idx').on(
      table.spaceId,
      table.authorPersonId,
    ),
  ],
);

export type ProposalDraft = InferSelectModel<typeof proposalDrafts>;
export type NewProposalDraft = InferInsertModel<typeof proposalDrafts>;

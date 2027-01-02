import { InferInsertModel, InferSelectModel, sql } from 'drizzle-orm';
import {
  integer,
  pgEnum,
  pgTable,
  serial,
  text,
  varchar,
  jsonb,
  index,
} from 'drizzle-orm/pg-core';
import { commonDateFields } from './shared';
import { spaces } from './space';
export const documentStateEnum = pgEnum('document_state', [
  'discussion',
  'proposal',
  'agreement',
  'memory',
]);

export interface Attachment {
  name: string;
  url: string;
}

export const documents = pgTable(
  'documents',
  {
    id: serial('id').primaryKey(),
    creatorId: integer('creator_id').notNull(),
    spaceId: integer('space_id').references(() => spaces.id),
    title: text('title'),
    description: text('description'),
    state: documentStateEnum('state').default('proposal'),
    slug: varchar('slug', { length: 255 }),
    leadImage: text('lead_image'),
    /** YouTube, Vimeo, or a direct video file link. Same idea as a signal. */
    videoUrl: text('video_url'),
    attachments: jsonb('attachments')
      .$type<(string | Attachment)[]>()
      .default([]),
    web3ProposalId: integer('web3_proposal_id'),
    label: text('label'),
    /** Matrix room for in-context discussion on the proposal overlay. */
    chatRoomId: text('chat_room_id'),
    ...commonDateFields,
  },

  (table) => [
    index('search_index_documents').using(
      'gin',
      sql`(
          setweight(to_tsvector('english', ${table.title}), 'A') ||
          setweight(to_tsvector('english', ${table.description}), 'B')
      )`,
    ),
    // Lookup indexes (migration 0153).
    index('documents_slug_idx').on(table.slug),
    index('documents_space_id_idx').on(table.spaceId),
    index('documents_web3_proposal_id_idx').on(table.web3ProposalId),
  ],
);

export type Document = InferSelectModel<typeof documents>;
export type NewDocument = InferInsertModel<typeof documents>;

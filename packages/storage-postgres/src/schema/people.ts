import { crudPolicy, authenticatedRole, authUid } from 'drizzle-orm/neon';
import { InferInsertModel, InferSelectModel, sql } from 'drizzle-orm';
import {
  pgTable,
  serial,
  text,
  jsonb,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { commonDateFields } from './shared';

export const people = pgTable(
  'people',
  {
    id: serial('id').primaryKey(),
    sub: text('sub')
      .unique()
      .default(sql`(auth.user_id())`),
    slug: text('slug').unique(),
    avatarUrl: text('avatar_url'),
    leadImageUrl: text('lead_image_url'),
    description: text('description'),
    email: text('email').unique(),
    location: text('location'),
    name: text('name'),
    surname: text('surname'),
    nickname: text('nickname'),
    address: text('web3_address'),
    /** ISO 4217 code the member wants balances shown in. Null means USD. */
    preferredCurrency: text('preferred_currency'),
    /**
     * How this person primarily shows up in the network.
     * `member` | `builder` | `investor`. Null until they choose.
     */
    primaryOrientation: text('primary_orientation'),
    /**
     * `spaces` keeps the home on spaces this person belongs to.
     * `network` also listens for needs and opportunities other spaces shared.
     */
    networkHorizon: text('network_horizon').notNull().default('spaces'),
    links: jsonb('links').$type<string[]>().notNull().default([]),
    /**
     * This person's Home layout: widget order, hidden widgets, the ones in the
     * right rail and the mobile-only hides. Null means the default layout.
     * Read through `normalizeHomeLayout` in `@hypha-platform/core`.
     */
    homeLayout: jsonb('home_layout').$type<{
      order?: string[];
      hidden?: string[];
      rail?: string[];
      hiddenMobile?: string[];
    }>(),
    ...commonDateFields,
  },
  (table) => [
    // One wallet address per person (migration 0109).
    uniqueIndex('people_web3_address_lower_unique')
      .on(sql`lower(btrim(${table.address}))`)
      .where(
        sql`${table.address} IS NOT NULL AND btrim(${table.address}) <> ''`,
      ),
    // Serves the `upper(web3_address) = / IN (...)` lookups, which the index above cannot
    // (migration 0153).
    index('people_web3_address_upper_idx').on(sql`upper(${table.address})`),
    // Apply RLS policy
    crudPolicy({
      role: authenticatedRole,
      read: true,
      modify: authUid(table.sub),
    }),
  ],
);

export type Person = InferSelectModel<typeof people>;
export type NewPerson = InferInsertModel<typeof people>;

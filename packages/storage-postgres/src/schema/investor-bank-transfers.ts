import { InferInsertModel, InferSelectModel, sql } from 'drizzle-orm';
import {
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { commonDateFields } from './shared';
import { people } from './people';

export const INVESTOR_BANK_TRANSFER_STATUSES = [
  'pending',
  'received',
  'unmatched',
] as const;

export type InvestorBankTransferStatus =
  (typeof INVESTOR_BANK_TRANSFER_STATUSES)[number];

/**
 * One investor bank-transfer purchase of HYPHA, or an unmatched Bridge deposit
 * waiting for a manual match. At most one open pending row per person;
 * received rows are history. Each pending row has its own HYPHA-XXXXXXXX
 * reference.
 */
export const investorBankTransfers = pgTable(
  'investor_bank_transfers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    personId: integer('person_id').references(() => people.id),
    walletAddress: text('wallet_address'),
    transferReference: text('transfer_reference'),
    status: text('status').$type<InvestorBankTransferStatus>().notNull(),
    intendedAmount: numeric('intended_amount', { precision: 18, scale: 2 }),
    intendedCurrency: text('intended_currency'),
    intendedHyphaAmount: numeric('intended_hypha_amount', {
      precision: 18,
      scale: 2,
    }),
    intendedEurUsdRate: numeric('intended_eur_usd_rate', {
      precision: 18,
      scale: 6,
    }),
    receivedAmount: numeric('received_amount', { precision: 18, scale: 2 }),
    receivedCurrency: text('received_currency'),
    bridgeActivityId: text('bridge_activity_id'),
    submittedAt: timestamp('submitted_at'),
    receivedAt: timestamp('received_at'),
    notifiedAt: timestamp('notified_at'),
    ...commonDateFields,
  },
  (table) => [
    uniqueIndex('investor_bank_transfers_person_id_unique')
      .on(table.personId)
      .where(
        sql`${table.personId} IS NOT NULL AND ${table.status} = 'pending'`,
      ),
    uniqueIndex('investor_bank_transfers_reference_unique')
      .on(table.transferReference)
      .where(
        sql`${table.transferReference} IS NOT NULL AND ${table.personId} IS NOT NULL`,
      ),
    uniqueIndex('investor_bank_transfers_bridge_activity_unique')
      .on(table.bridgeActivityId)
      .where(sql`${table.bridgeActivityId} IS NOT NULL`),
    index('investor_bank_transfers_status_idx').on(table.status),
  ],
);

export type InvestorBankTransfer = InferSelectModel<
  typeof investorBankTransfers
>;
export type NewInvestorBankTransfer = InferInsertModel<
  typeof investorBankTransfers
>;

import { and, desc, eq, isNotNull, sql } from 'drizzle-orm';
import {
  investorBankTransfers,
  memberships,
  people,
  spaces,
} from '@hypha-platform/storage-postgres';
import type { DbConfig } from '../../common/server/types';
import type { InvestorBankTransferPurchase } from '../investor-purchase';
import { mapInvestorBankTransfer } from './map-purchase';

/** The person's open pending purchase, if any. Received rows are history. */
export async function findInvestorPurchaseByPersonId(
  { personId }: { personId: number },
  { db }: DbConfig,
): Promise<InvestorBankTransferPurchase | null> {
  const [row] = await db
    .select()
    .from(investorBankTransfers)
    .where(
      and(
        eq(investorBankTransfers.personId, personId),
        eq(investorBankTransfers.status, 'pending'),
      ),
    )
    .orderBy(desc(investorBankTransfers.createdAt))
    .limit(1);
  return row ? mapInvestorBankTransfer(row) : null;
}

export async function findInvestorPurchaseByReference(
  { transferReference }: { transferReference: string },
  { db }: DbConfig,
): Promise<InvestorBankTransferPurchase | null> {
  const [row] = await db
    .select()
    .from(investorBankTransfers)
    .where(eq(investorBankTransfers.transferReference, transferReference))
    .orderBy(
      sql`(${investorBankTransfers.personId} IS NULL)`,
      sql`(${investorBankTransfers.status} <> 'pending')`,
    )
    .limit(1);
  return row ? mapInvestorBankTransfer(row) : null;
}

export async function findInvestorPurchaseByBridgeActivityId(
  { bridgeActivityId }: { bridgeActivityId: string },
  { db }: DbConfig,
): Promise<InvestorBankTransferPurchase | null> {
  const [row] = await db
    .select()
    .from(investorBankTransfers)
    .where(eq(investorBankTransfers.bridgeActivityId, bridgeActivityId))
    .limit(1);
  return row ? mapInvestorBankTransfer(row) : null;
}

export type PlatformMember = {
  id: number;
  slug: string;
  email: string | null;
};

const MEMBER_CAP = 500;

export async function listHyphaPlatformMembers(
  { spaceSlug }: { spaceSlug: string },
  { db }: DbConfig,
): Promise<PlatformMember[]> {
  const rows = await db
    .select({
      id: people.id,
      slug: people.slug,
      email: people.email,
    })
    .from(people)
    .innerJoin(memberships, eq(memberships.personId, people.id))
    .innerJoin(spaces, eq(memberships.spaceId, spaces.id))
    .where(and(eq(spaces.slug, spaceSlug), isNotNull(people.slug)))
    .limit(MEMBER_CAP);

  return rows.flatMap((row) =>
    row.id && row.slug
      ? [{ id: row.id, slug: row.slug, email: row.email }]
      : [],
  );
}

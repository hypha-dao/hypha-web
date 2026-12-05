import { eq } from 'drizzle-orm';
import { spaceInviteLinks, spaces } from '@hypha-platform/storage-postgres';

import type { DbConfig } from '../../common/server/types';
import { isUniqueViolation } from '../../common/server/unique-violation';
import { web3Client } from '../../common/server/web3-rpc/client';
import { createSpaceInviteCode, isSpaceInviteCode } from '../invite-link';
import { isMember as isMemberConfig } from '../client/web3/dao-space-factory/is-member';

export type SpaceInviteLinkRecord = {
  code: string;
  spaceId: number;
  web3SpaceId: number | null;
  spaceSlug: string;
  spaceTitle: string;
};

export type EnsureSpaceInviteLinkResult =
  | { ok: true; link: SpaceInviteLinkRecord }
  | {
      ok: false;
      reason: 'space-not-found' | 'not-member' | 'membership-unknown';
    };

const CODE_CONSTRAINT = 'space_invite_links_code_unique';
const SPACE_CONSTRAINT = 'space_invite_links_space_unique';

function asAddress(value: string | null | undefined): `0x${string}` | null {
  const trimmed = value?.trim();
  if (!trimmed || !/^0x[0-9a-fA-F]{40}$/.test(trimmed)) return null;
  return trimmed as `0x${string}`;
}

async function readIsMember(
  web3SpaceId: number,
  address: `0x${string}`,
): Promise<boolean | null> {
  try {
    const member = await web3Client.readContract(
      isMemberConfig({
        spaceId: BigInt(web3SpaceId),
        memberAddress: address,
      }),
    );
    return Boolean(member);
  } catch (error) {
    console.error('[space-invite-link] membership read failed', error);
    return null;
  }
}

async function findLinkBySpaceId(spaceId: number, { db }: DbConfig) {
  const [row] = await db
    .select({
      code: spaceInviteLinks.code,
      spaceId: spaces.id,
      web3SpaceId: spaces.web3SpaceId,
      spaceSlug: spaces.slug,
      spaceTitle: spaces.title,
    })
    .from(spaceInviteLinks)
    .innerJoin(spaces, eq(spaceInviteLinks.spaceId, spaces.id))
    .where(eq(spaceInviteLinks.spaceId, spaceId))
    .limit(1);
  return row ?? null;
}

function toRecord(row: {
  code: string;
  spaceId: number;
  web3SpaceId: number | null;
  spaceSlug: string;
  spaceTitle: string;
}): SpaceInviteLinkRecord {
  return {
    code: row.code,
    spaceId: row.spaceId,
    web3SpaceId: row.web3SpaceId ?? null,
    spaceSlug: row.spaceSlug,
    spaceTitle: row.spaceTitle,
  };
}

/** The space's reusable invite. Creates one the first time a member asks. */
export async function ensureSpaceInviteLink(
  {
    spaceSlug,
    inviterPersonId,
    inviterAddress,
  }: {
    spaceSlug: string;
    inviterPersonId: number;
    inviterAddress: string | null | undefined;
  },
  { db }: DbConfig,
): Promise<EnsureSpaceInviteLinkResult> {
  const [space] = await db
    .select({
      id: spaces.id,
      slug: spaces.slug,
      title: spaces.title,
      web3SpaceId: spaces.web3SpaceId,
      isArchived: spaces.isArchived,
    })
    .from(spaces)
    .where(eq(spaces.slug, spaceSlug))
    .limit(1);
  if (!space || space.isArchived) {
    return { ok: false, reason: 'space-not-found' };
  }

  const web3SpaceId = space.web3SpaceId;
  const inviterWallet = asAddress(inviterAddress);
  if (
    typeof web3SpaceId !== 'number' ||
    !Number.isInteger(web3SpaceId) ||
    web3SpaceId <= 0 ||
    !inviterWallet
  ) {
    return { ok: false, reason: 'not-member' };
  }

  const inviterIsMember = await readIsMember(web3SpaceId, inviterWallet);
  if (inviterIsMember === null) {
    return { ok: false, reason: 'membership-unknown' };
  }
  if (!inviterIsMember) {
    return { ok: false, reason: 'not-member' };
  }

  const existing = await findLinkBySpaceId(space.id, { db });
  if (existing) {
    return { ok: true, link: toRecord(existing) };
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = createSpaceInviteCode();
    try {
      await db.insert(spaceInviteLinks).values({
        spaceId: space.id,
        inviterPersonId,
        code,
      });
      return {
        ok: true,
        link: {
          code,
          spaceId: space.id,
          web3SpaceId: space.web3SpaceId ?? null,
          spaceSlug: space.slug,
          spaceTitle: space.title,
        },
      };
    } catch (error) {
      if (isUniqueViolation(error, SPACE_CONSTRAINT)) {
        const raced = await findLinkBySpaceId(space.id, { db });
        if (raced) return { ok: true, link: toRecord(raced) };
      }
      if (isUniqueViolation(error, CODE_CONSTRAINT)) continue;
      throw error;
    }
  }

  return { ok: false, reason: 'membership-unknown' };
}

/** Public lookup. The code is the secret; archived spaces do not resolve. */
export async function findSpaceInviteLinkByCode(
  { code }: { code: string },
  { db }: DbConfig,
): Promise<SpaceInviteLinkRecord | null> {
  const trimmed = code.trim();
  if (!isSpaceInviteCode(trimmed)) return null;

  const [row] = await db
    .select({
      code: spaceInviteLinks.code,
      spaceId: spaces.id,
      web3SpaceId: spaces.web3SpaceId,
      spaceSlug: spaces.slug,
      spaceTitle: spaces.title,
      isArchived: spaces.isArchived,
    })
    .from(spaceInviteLinks)
    .innerJoin(spaces, eq(spaceInviteLinks.spaceId, spaces.id))
    .where(eq(spaceInviteLinks.code, trimmed))
    .limit(1);
  if (!row || row.isArchived) return null;
  return toRecord(row);
}

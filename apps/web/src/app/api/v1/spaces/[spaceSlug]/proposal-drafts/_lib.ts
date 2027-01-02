import { NextRequest, NextResponse } from 'next/server';
import {
  authorizeSpacePanelInteraction,
  connectionFor,
  findSpaceShellBySlug,
  isProposalDraftTypeKey,
  resolvePersonFromAuthToken,
  type ProposalDraftRecord,
  type ProposalDraftTypeKey,
} from '@hypha-platform/core/server';

/**
 * Proposal drafts are private to the person who made them. Every route here resolves the person
 * from the bearer token and passes that id to the store, which reads and writes only that
 * person's rows; nothing takes a person id from the request.
 */

export const proposalDraftsDb = () =>
  connectionFor({ actor: { kind: 'service', name: 'proposal-drafts' } });

export function bearerFromRequest(request: NextRequest): string {
  const header = request.headers.get('authorization');
  const match = header?.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || '';
}

export const draftNotFound = () =>
  NextResponse.json(
    { error: 'Proposal draft not found.', code: 'not_found' },
    { status: 404 },
  );

export function draftIdFrom(raw: string): number | null {
  if (!/^[1-9]\d*$/.test(raw)) return null;
  const id = Number(raw);
  return Number.isSafeInteger(id) ? id : null;
}

export function proposalTypeFrom(raw: unknown): ProposalDraftTypeKey | null {
  return typeof raw === 'string' && isProposalDraftTypeKey(raw) ? raw : null;
}

/**
 * The signed-in person and the space, for reading or removing their own drafts. Membership is
 * not asked for here: a person who left a space can still see and delete what they drafted.
 */
export async function authorizeProposalDraftOwner(
  request: NextRequest,
  spaceSlug: string,
) {
  const token = bearerFromRequest(request);
  if (!token) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { error: 'Authentication is required.' },
        { status: 401 },
      ),
    };
  }
  const db = proposalDraftsDb();
  const space = await findSpaceShellBySlug({ slug: spaceSlug }, { db });
  if (!space) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { error: 'Space not found' },
        { status: 404 },
      ),
    };
  }
  const person = await resolvePersonFromAuthToken(token);
  if (!person?.id) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { error: 'Could not verify your identity.' },
        { status: 401 },
      ),
    };
  }
  return { ok: true as const, db, space, personId: person.id, token };
}

/** As above, and the person must be a member or delegate of the space: saving a draft. */
export async function authorizeProposalDraftWrite(
  request: NextRequest,
  spaceSlug: string,
) {
  const owner = await authorizeProposalDraftOwner(request, spaceSlug);
  if (!owner.ok) return owner;
  const auth = await authorizeSpacePanelInteraction({
    spaceSlug,
    authToken: owner.token,
  });
  if (!auth.authorized) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: auth.message }, { status: 403 }),
    };
  }
  // The same token resolved twice must name the same person.
  if (auth.person.id !== owner.personId) {
    return {
      ok: false as const,
      response: NextResponse.json(
        { error: 'Could not verify your identity.' },
        { status: 401 },
      ),
    };
  }
  return owner;
}

/** An ISO 8601 date and time, as `updatedAt` is given out. */
const ISO_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;

/**
 * The body of a save: the proposal type and the form's values, and for a save of an existing
 * draft the `updatedAt` the form last saw (`expectedUpdatedAt`), so a draft saved since then is
 * not overwritten.
 */
export async function readSaveBody(request: NextRequest): Promise<
  | {
      ok: true;
      proposalType: ProposalDraftTypeKey;
      payload: unknown;
      expectedUpdatedAt?: string;
    }
  | { ok: false; response: NextResponse }
> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Invalid JSON body', code: 'invalid_input' },
        { status: 400 },
      ),
    };
  }
  const record =
    body && typeof body === 'object' && !Array.isArray(body)
      ? (body as Record<string, unknown>)
      : {};
  const proposalType = proposalTypeFrom(record.proposalType);
  if (!proposalType) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Unknown proposal type.', code: 'invalid_input' },
        { status: 400 },
      ),
    };
  }
  const expected = record.expectedUpdatedAt;
  if (expected === undefined || expected === null) {
    return { ok: true, proposalType, payload: record.payload };
  }
  if (
    typeof expected !== 'string' ||
    !ISO_DATE_TIME.test(expected) ||
    Number.isNaN(new Date(expected).getTime())
  ) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'expectedUpdatedAt must be an ISO 8601 date and time.',
          code: 'invalid_input',
        },
        { status: 400 },
      ),
    };
  }
  return {
    ok: true,
    proposalType,
    payload: record.payload,
    expectedUpdatedAt: expected,
  };
}

export function saveFailureResponse(
  failure:
    | {
        error: 'invalid_input' | 'not_found' | 'limit_reached';
        issues?: { path: string; message: string }[];
      }
    | { error: 'conflict'; draft: ProposalDraftRecord },
) {
  if (failure.error === 'conflict') {
    // The person's own draft as it is stored now, so the form can tell what changed.
    return NextResponse.json(
      {
        error: 'The draft was saved elsewhere since this form loaded it.',
        code: 'conflict',
        draft: failure.draft,
      },
      { status: 409 },
    );
  }
  if (failure.error === 'not_found') return draftNotFound();
  if (failure.error === 'limit_reached') {
    return NextResponse.json(
      {
        error: 'Too many proposal drafts in this space.',
        code: 'limit_reached',
      },
      { status: 409 },
    );
  }
  return NextResponse.json(
    {
      error: failure.issues?.[0]?.message ?? 'Invalid draft.',
      code: 'invalid_input',
    },
    { status: 400 },
  );
}

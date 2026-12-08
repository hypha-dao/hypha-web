import { schemaCreateSpaceInput } from '@hypha-platform/core/client';
import {
  createVerifiedSpace,
  isSpaceIdentityConflictError,
  isSpaceIdentityRefusedError,
  isSpaceIdentityUnavailableError,
  requireSignedInPerson,
  SignedInPersonRequiredError,
} from '@hypha-platform/core/server';
import { db } from '@hypha-platform/storage-postgres';
import { NextResponse } from 'next/server';

export async function POST(request: Request) {
  try {
    const authToken = request.headers.get('Authorization')?.split(' ')[1] || '';
    try {
      await requireSignedInPerson(authToken, { db });
    } catch (error) {
      if (error instanceof SignedInPersonRequiredError) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
      throw error;
    }

    const body = await request.json();

    const validationResult = schemaCreateSpaceInput.safeParse(body);

    if (!validationResult.success) {
      const errors = validationResult.error.format();
      return NextResponse.json(
        { error: 'Validation failed', details: errors },
        { status: 400 },
      );
    }

    const validatedData = validationResult.data;

    const space = await createVerifiedSpace(validatedData, {
      db,
      authToken,
    });

    return NextResponse.json(space);
  } catch (error) {
    if (error instanceof SignedInPersonRequiredError) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (isSpaceIdentityConflictError(error)) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: 409 },
      );
    }
    if (isSpaceIdentityRefusedError(error)) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: 422 },
      );
    }
    if (isSpaceIdentityUnavailableError(error)) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: 503 },
      );
    }
    console.error('Failed to create space:', error);
    return NextResponse.json(
      { error: 'Failed to create space' },
      { status: 500 },
    );
  }
}

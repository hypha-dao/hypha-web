import {
  findFormHoldSub,
  holdSlugForForm,
  isFormTryId,
  releaseSlugForForm,
} from '@hypha-platform/core/server';
import { NextRequest, NextResponse } from 'next/server';

type Context = { params: Promise<{ spaceSlug: string }> };

const subOf = (request: NextRequest) =>
  findFormHoldSub(request.headers.get('Authorization')?.split(' ')[1] ?? '');

/** `?try=`: the browser's id of this try to create a Space. */
const tryOf = (request: NextRequest) => {
  const id = new URL(request.url).searchParams.get('try');
  return isFormTryId(id) ? id : null;
};

const badRequest = () =>
  NextResponse.json({ error: 'Invalid try' }, { status: 400 });
const unauthorized = () =>
  NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

/** Holds a Space's link name while the signed-in person creates the Space. */
export async function POST(request: NextRequest, { params }: Context) {
  const { spaceSlug } = await params;
  try {
    const sub = await subOf(request);
    if (!sub) return unauthorized();
    const id = tryOf(request);
    if (!id) return badRequest();
    return NextResponse.json({
      result: await holdSlugForForm(spaceSlug, { sub, id }),
    });
  } catch (error) {
    console.error('Failed to hold space slug:', error);
    return NextResponse.json({ error: 'Failed to hold' }, { status: 500 });
  }
}

/** Gives back the hold this try made. */
export async function DELETE(request: NextRequest, { params }: Context) {
  const { spaceSlug } = await params;
  try {
    const sub = await subOf(request);
    if (!sub) return unauthorized();
    const id = tryOf(request);
    if (!id) return badRequest();
    await releaseSlugForForm(spaceSlug, { sub, id });
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error('Failed to release space slug:', error);
    return NextResponse.json({ error: 'Failed to release' }, { status: 500 });
  }
}

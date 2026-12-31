import {
  findFormHoldSub,
  holdSlugForForm,
  releaseSlugForForm,
} from '@hypha-platform/core/server';
import { NextRequest, NextResponse } from 'next/server';

type Context = { params: Promise<{ spaceSlug: string }> };

const subOf = (request: NextRequest) =>
  findFormHoldSub(request.headers.get('Authorization')?.split(' ')[1] ?? '');

const unauthorized = () =>
  NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

/** Holds a Space's link name while the signed-in person creates the Space. */
export async function POST(request: NextRequest, { params }: Context) {
  const { spaceSlug } = await params;
  try {
    const sub = await subOf(request);
    if (!sub) return unauthorized();
    return NextResponse.json({
      result: await holdSlugForForm(spaceSlug, { sub }),
    });
  } catch (error) {
    console.error('Failed to hold space slug:', error);
    return NextResponse.json({ error: 'Failed to hold' }, { status: 500 });
  }
}

/** Gives the person's own hold back. */
export async function DELETE(request: NextRequest, { params }: Context) {
  const { spaceSlug } = await params;
  try {
    const sub = await subOf(request);
    if (!sub) return unauthorized();
    await releaseSlugForForm(spaceSlug, sub);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    console.error('Failed to release space slug:', error);
    return NextResponse.json({ error: 'Failed to release' }, { status: 500 });
  }
}

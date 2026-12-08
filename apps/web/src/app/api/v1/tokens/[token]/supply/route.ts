import { NextRequest, NextResponse } from 'next/server';
import { getSupply, getTokenDecimals } from '@hypha-platform/core/server';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> },
) {
  // Next 15.5+ checks route params against `string`; narrow here, not in the signature.
  const token = (await params).token as `0x${string}`;

  if (!token) {
    return NextResponse.json(
      { error: 'Missing token parameter' },
      { status: 400 },
    );
  }

  try {
    const [supplyData, decimals] = await Promise.all([
      getSupply(token),
      getTokenDecimals(token),
    ]);

    const totalSupply = supplyData.totalSupply;
    const formattedSupply = Number(totalSupply / 10n ** BigInt(decimals));

    return NextResponse.json({ supply: formattedSupply });
  } catch (error: any) {
    console.error(`Error fetching token supply for ${token}:`, error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

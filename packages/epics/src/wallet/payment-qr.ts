const ADDRESS = /^0x[a-fA-F0-9]{40}$/;
const BASE_CHAIN_ID = 8453;

/** Decimals for the payment codes this wallet creates and the tokens it sends. */
const TOKEN_DECIMALS: Record<string, number> = {
  '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': 6, // USDC
  '0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42': 6, // EURC
  '0x449b3317a6d1efb1bc3ba0700c9eaa4ffff4ae65': 6, // AUDD
  '0x8b93862835c36e9689e9bb1ab21de3982e266cd3': 18, // HYPHA
};

export type WalletPaymentQr = {
  recipient: string;
  tokenAddress?: string;
  /** Human amount, only when the token's decimals are known. */
  amount?: string;
  chainId?: number;
};

/**
 * A wallet address, or an EIP-681 Base payment code.
 * `ethereum:<token>@8453/transfer?address=<recipient>&uint256=<raw>` fills
 * the recipient, the token, and the amount.
 */
export function parseWalletPaymentQr(raw: string): WalletPaymentQr | null {
  const text = raw.trim();
  if (ADDRESS.test(text)) return { recipient: text };

  if (!/^ethereum:/i.test(text)) return null;
  const body = text.slice('ethereum:'.length);
  const match = body.match(
    /^(0x[a-fA-F0-9]{40})(?:@(\d+))?(?:\/([A-Za-z0-9_]+))?(\?[^#]*)?$/,
  );
  if (!match) return null;

  const target = match[1];
  if (!target || !ADDRESS.test(target)) return null;
  const chainId = match[2] ? Number(match[2]) : undefined;
  const fn = match[3]?.toLowerCase();
  const params = new URLSearchParams((match[4] ?? '').replace(/^\?/, ''));

  if (!fn) {
    return chainId == null
      ? { recipient: target }
      : { recipient: target, chainId };
  }
  if (fn !== 'transfer') return null;

  const recipient = params.get('address')?.trim() ?? '';
  if (!ADDRESS.test(recipient)) return null;
  const amount = amountFromUnits(params.get('uint256'), target);
  return {
    recipient,
    tokenAddress: target,
    ...(amount ? { amount } : {}),
    ...(chainId == null ? {} : { chainId }),
  };
}

export function isBasePaymentQr(payment: WalletPaymentQr) {
  return payment.chainId == null || payment.chainId === BASE_CHAIN_ID;
}

function amountFromUnits(
  raw: string | null,
  token: string,
): string | undefined {
  const decimals = TOKEN_DECIMALS[token.toLowerCase()];
  if (decimals == null || raw == null || !/^\d+$/.test(raw)) return undefined;
  const units = BigInt(raw);
  if (units <= 0n) return undefined;
  const padded = units.toString().padStart(decimals + 1, '0');
  const whole = padded.slice(0, -decimals);
  const fraction = padded.slice(-decimals).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}

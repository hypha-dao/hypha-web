const ADDRESS = /^0x[a-fA-F0-9]{40}$/;
const BASE_CHAIN_ID = 8453;

/** Decimals for the payment codes this wallet creates and the tokens it sends. */
const TOKEN_DECIMALS: Record<string, number> = {
  '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': 6, // USDC
  '0x60a3e35cc302bfa44cb288bc5a4f316fdb1adb42': 6, // EURC
  '0x449b3317a6d1efb1bc3ba0700c9eaa4ffff4ae65': 6, // AUDD
  '0x4200000000000000000000000000000000000006': 18, // WETH
  '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf': 8, // cbBTC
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
    // A native `value=` payment is not an ERC-20 transfer. Dropping it would
    // leave a previous token draft pointed at the scanned address.
    if (params.has('value')) return null;
    return chainId == null
      ? { recipient: target }
      : { recipient: target, chainId };
  }
  if (fn !== 'transfer') return null;

  const recipient = params.get('address')?.trim() ?? '';
  if (!ADDRESS.test(recipient)) return null;
  const rawAmount = params.get('uint256');
  // A transfer code that names an amount must carry that amount through.
  // Dropping it would leave a previous draft amount pointed at the new recipient.
  if (rawAmount != null) {
    const amount = amountFromUnits(rawAmount, target);
    if (amount == null) return null;
    return {
      recipient,
      tokenAddress: target,
      amount,
      ...(chainId == null ? {} : { chainId }),
    };
  }
  return {
    recipient,
    tokenAddress: target,
    ...(chainId == null ? {} : { chainId }),
  };
}

export function isBasePaymentQr(payment: WalletPaymentQr) {
  return payment.chainId == null || payment.chainId === BASE_CHAIN_ID;
}

function amountFromUnits(raw: string, token: string): string | null {
  const decimals = TOKEN_DECIMALS[token.toLowerCase()];
  const units = integerUnits(raw);
  if (decimals == null || units == null) return null;
  if (units === 0n) return '0';
  const padded = units.toString().padStart(decimals + 1, '0');
  const whole = padded.slice(0, -decimals);
  const fraction = padded.slice(-decimals).replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}

/** EIP-681 allows plain integers and scientific notation. The result is raw units. */
function integerUnits(raw: string): bigint | null {
  const text = raw.trim();
  if (/^\d+$/.test(text)) return BigInt(text);
  const match = text.match(/^(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/);
  if (!match) return null;
  const fraction = match[2] ?? '';
  const exponent = Number(match[3]);
  if (!Number.isInteger(exponent)) return null;
  const digits = `${match[1]}${fraction}`.replace(/^0+/, '') || '0';
  const scale = exponent - fraction.length;
  if (digits.length + Math.max(scale, 0) > 78) return null;
  if (scale >= 0) return BigInt(digits + '0'.repeat(scale));
  const kept = digits.slice(0, scale);
  const cut = digits.slice(scale);
  if (!kept || !/^0+$/.test(cut)) return null;
  return BigInt(kept);
}

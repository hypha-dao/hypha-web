import { z } from 'zod';

import { BankOnboardingError } from '../../errors';

/**
 * Bridge `EndorsementType` on POST /v0/kyc_links (not virtual-account payment_rail).
 * @see https://apidocs.bridge.xyz/api-reference/kyc-links/generate-the-links-needs-to-complete-kyc-for-an-individual-or-business
 */
export const bridgeEndorsementSchema = z.enum([
  'base',
  'cards',
  'cop',
  'faster_payments',
  'pix',
  'sepa',
  'spei',
  'swift',
]);

export type BridgeEndorsement = z.infer<typeof bridgeEndorsementSchema>;

/**
 * Default endorsements when none are chosen (USD + EUR). USD uses `base`, not `ach`.
 */
export const DEFAULT_BRIDGE_KYC_ENDORSEMENTS: BridgeEndorsement[] = [
  'base',
  'sepa',
];

/** Validates endorsement ids before calling Bridge. */
export function parseBridgeEndorsements(
  endorsements: string[],
): BridgeEndorsement[] {
  const parsed = z.array(bridgeEndorsementSchema).safeParse(endorsements);
  if (!parsed.success) {
    // A bad endorsement id is a client mistake, not a server fault (not a 500).
    throw new BankOnboardingError('Unsupported endorsement', 400);
  }
  return parsed.data;
}

export function resolveBridgeKycEndorsements(
  endorsements: string[] | undefined,
): BridgeEndorsement[] {
  if (endorsements?.length) {
    return parseBridgeEndorsements(endorsements);
  }
  return [...DEFAULT_BRIDGE_KYC_ENDORSEMENTS];
}

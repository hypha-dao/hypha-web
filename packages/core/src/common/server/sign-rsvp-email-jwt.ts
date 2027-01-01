import 'server-only';
import { randomUUID } from 'node:crypto';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { deriveInternalKey } from './internal-key';

/**
 * The link that proves a guest owns another address for the event emails (#3153). As with the bank
 * confirmation (`sign-bank-confirmation-jwt.ts`), the address is only in the link, encrypted,
 * and the row keeps the link's id. The key is its own, so neither link works in place of the other.
 */
export type RsvpEmailJwtPayload = { registrationId: string; email: string };

export const RSVP_EMAIL_LINK_SECONDS = 72 * 60 * 60;

const key = () => deriveInternalKey('hypha:rsvp-email-jwe');

export async function signRsvpEmailJwt(
  payload: RsvpEmailJwtPayload,
): Promise<{ token: string; nonce: string }> {
  const nonce = randomUUID();
  const token = await new EncryptJWT({ ...payload })
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setJti(nonce)
    .setIssuedAt()
    .setExpirationTime(`${RSVP_EMAIL_LINK_SECONDS}s`)
    .encrypt(key());
  return { token, nonce };
}

export type VerifiedRsvpEmailJwt =
  | { valid: true; claims: RsvpEmailJwtPayload & { nonce: string } }
  | { valid: false; reason: 'expired' | 'invalid' };

export async function verifyRsvpEmailJwt(
  token: string,
): Promise<VerifiedRsvpEmailJwt> {
  try {
    const { payload } = await jwtDecrypt(token, key());
    const { registrationId, email, jti } = payload;
    if (
      typeof registrationId !== 'string' ||
      typeof email !== 'string' ||
      typeof jti !== 'string'
    )
      return { valid: false, reason: 'invalid' };
    return { valid: true, claims: { registrationId, email, nonce: jti } };
  } catch (error) {
    const expired = error instanceof Error && error.name === 'JWTExpired';
    return { valid: false, reason: expired ? 'expired' : 'invalid' };
  }
}

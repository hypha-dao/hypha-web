import { randomUUID } from 'node:crypto';

import type { DatabaseInstance } from '../../common/server/types';
import {
  bridgeFindCustomerByEmail,
  bridgeGetCustomer,
  type BridgeGetCustomerResponse,
} from '../../common/server/bridge-client';
import {
  signBankConfirmationJwt,
  verifyBankConfirmationJwt,
  type BankConfirmationJwtClaims,
} from '../../common/server/sign-bank-confirmation-jwt';
import { isBypassEligible } from '../normalize-email-for-bypass';
import { DEFAULT_BANK_PROVIDER, currenciesToEndorsements } from '../constants';
import type { BankEntityType, BankValidationRequirement } from '../types';
import {
  findBankCustomerByNonce,
  findBankCustomerBySpaceAndProvider,
  findBankCustomerByPersonAndProvider,
} from './queries';
import {
  claimBankCustomerForConfirmation,
  finalizeClaimedBankCustomer,
  insertBankCustomer,
  releaseBankCustomerClaim,
  updateBankCustomer,
} from './mutations';
import { getBankKycProvider } from './providers';
import { BankOnboardingError } from './errors';
import type { BankKycProvider } from './providers/types';
import { buildCustomerValidations } from './providers/bridge/banking-provider-state';

/**
 * Owner-agnostic reference for the shared #2288 gate — one implementation for both space and
 * personal Bridge onboarding (decision D6). `label` personalizes the confirmation email / verify
 * page copy (space title or person display name).
 */
export type BankOnboardingOwnerRef = {
  type: 'space' | 'person';
  id: number;
  slug: string;
  label: string;
};

export type BankOnboardingConfirmationOptions = {
  kycProvider?: BankKycProvider;
};

type KycLinkAndValidations = {
  normalizedRails: string[];
  providerCustomerId: string;
  providerKycLinkId: string | null;
  kycLink: string | null;
  tosLink: string | null;
  procedures: {
    tos: BankValidationRequirement;
    kyc: BankValidationRequirement;
  };
};

async function buildKycLinkAndValidations(
  input: {
    entityType: BankEntityType;
    legalName: string;
    contactEmail: string;
    requestedRails?: string[];
    redirectUri?: string;
    /**
     * Stable across retries of the *same* confirmation (e.g. the confirm path passes the token's
     * `jti`) so a retry after a persistence failure replays against Bridge instead of minting a
     * second KYC link for the same request. Defaults to a fresh key for call sites that don't need
     * that (direct/bypass create has no retry-after-partial-failure path to protect).
     */
    idempotencyKey?: string;
  },
  options?: BankOnboardingConfirmationOptions,
): Promise<KycLinkAndValidations> {
  const normalizedRails =
    input.requestedRails?.map((r) => r.toLowerCase()) ?? [];
  const endorsements = currenciesToEndorsements(normalizedRails);
  const idempotencyKey = input.idempotencyKey ?? randomUUID();
  const kycProvider =
    options?.kycProvider ?? getBankKycProvider(DEFAULT_BANK_PROVIDER);

  const kycLinkResult = await kycProvider.createKycLink({
    entityType: input.entityType,
    legalName: input.legalName,
    contactEmail: input.contactEmail,
    idempotencyKey,
    endorsements,
    redirectUri: input.redirectUri,
  });

  if (!kycLinkResult.providerCustomerId) {
    // The row is "created" once it has a Bridge customer id. Retrying replays the same
    // idempotency key, so this does not mint a second record.
    throw new BankOnboardingError(
      'Bridge did not return a customer id. Please try again.',
      502,
    );
  }

  // The old create call still answers in kyc_link terms; map them to customer terms.
  const validations = buildCustomerValidations({
    status:
      kycLinkResult.kycStatus === 'approved'
        ? 'active'
        : kycLinkResult.kycStatus,
    has_accepted_terms_of_service: kycLinkResult.tosStatus === 'approved',
  });

  return {
    normalizedRails,
    providerCustomerId: kycLinkResult.providerCustomerId,
    providerKycLinkId: kycLinkResult.providerKycLinkId,
    kycLink: kycLinkResult.kycLink,
    tosLink: kycLinkResult.tosLink,
    procedures: { tos: validations.tos, kyc: validations.kyc },
  };
}

function ownerIdColumns(
  ownerRef: BankOnboardingOwnerRef,
): { spaceId: number } | { personId: number } {
  return ownerRef.type === 'space'
    ? { spaceId: ownerRef.id }
    : { personId: ownerRef.id };
}

async function findExistingBankCustomerForOwner(
  ownerRef: BankOnboardingOwnerRef,
  { db }: { db: DatabaseInstance },
) {
  return ownerRef.type === 'space'
    ? findBankCustomerBySpaceAndProvider(
        { spaceId: ownerRef.id, provider: DEFAULT_BANK_PROVIDER },
        { db },
      )
    : findBankCustomerByPersonAndProvider(
        { personId: ownerRef.id, provider: DEFAULT_BANK_PROVIDER },
        { db },
      );
}

/** Bypass or resend-of-an-already-linked-customer path: create + insert directly. */
export async function createBankCustomerWithKycLink(
  ownerRef: BankOnboardingOwnerRef,
  input: {
    entityType: BankEntityType;
    legalName: string;
    contactEmail: string;
    requestedRails?: string[];
    redirectUri?: string;
  },
  { db }: { db: DatabaseInstance },
  options?: BankOnboardingConfirmationOptions,
): Promise<KycLinkAndValidations> {
  const result = await buildKycLinkAndValidations(input, options);

  await insertBankCustomer(
    {
      ...ownerIdColumns(ownerRef),
      entityType: input.entityType,
      provider: DEFAULT_BANK_PROVIDER,
      providerCustomerId: result.providerCustomerId,
      providerKycLinkId: result.providerKycLinkId,
      requestedRails: result.normalizedRails,
    },
    { db },
  );

  return result;
}

/**
 * Confirm path's final write (#2288) — conditioned on `jwt_nonce` still being `NULL` (the state
 * the claim step left it in), not just the row id (see `finalizeClaimedBankCustomer`). Returns
 * `null`, rather than throwing, if a resend rotated `jwt_nonce` while the provider call was in
 * flight: that's not a failure of the provider call (which may well have succeeded), it means this
 * attempt lost the race and must not report success — see `confirmBankEmail`.
 */
async function finalizeClaimedBankCustomerWithKycLink(
  bankCustomerId: number,
  input: {
    entityType: BankEntityType;
    legalName: string;
    contactEmail: string;
    requestedRails?: string[];
    redirectUri?: string;
    idempotencyKey?: string;
  },
  { db }: { db: DatabaseInstance },
  options?: BankOnboardingConfirmationOptions,
): Promise<KycLinkAndValidations | null> {
  const result = await buildKycLinkAndValidations(input, options);

  const row = await finalizeClaimedBankCustomer(
    {
      id: bankCustomerId,
      providerCustomerId: result.providerCustomerId,
      providerKycLinkId: result.providerKycLinkId,
      requestedRails: result.normalizedRails,
    },
    { db },
  );

  return row ? result : null;
}

export type RequestBankOnboardingWithConfirmationInput = {
  ownerRef: BankOnboardingOwnerRef;
  entityType: BankEntityType;
  legalName: string;
  contactEmail: string;
  requestedRails?: string[];
  redirectUri?: string;
  /** Already auth-gated (D4) — the person who submitted the form. */
  submitterPersonId: number;
  /** The submitter's own verified `people.email`, or null if unset. */
  submitterEmail: string | null;
  /**
   * Server-only callback that receives the confirmation token to email out. The token is never
   * included in this function's return value — it must not reach the HTTP response layer, or the
   * submitter could self-confirm an email they don't own, defeating the whole gate.
   */
  sendConfirmationEmail: (input: {
    token: string;
    ownerLabel: string;
    contactEmail: string;
  }) => Promise<void>;
};

export type RequestBankOnboardingWithConfirmationResult =
  | ({ kind: 'created' | 'existing' } & KycLinkAndValidations)
  | { kind: 'pendingConfirmation' };

/**
 * The shared #2288 gate (D6). Owns the per-owner idempotency dedup (D7) internally, so both
 * `requestSpaceBankOnboarding` and `requestPersonalBankOnboarding` can stay thin wrappers around
 * their owner-specific auth check. Bypass decision is entirely server-side — never trust a
 * client-supplied bypass flag.
 */
export async function requestBankOnboardingWithConfirmation(
  input: RequestBankOnboardingWithConfirmationInput,
  { db }: { db: DatabaseInstance },
  options?: BankOnboardingConfirmationOptions,
): Promise<RequestBankOnboardingWithConfirmationResult> {
  const {
    ownerRef,
    entityType,
    legalName,
    contactEmail,
    requestedRails,
    redirectUri,
    submitterEmail,
    sendConfirmationEmail,
  } = input;

  const existing = await findExistingBankCustomerForOwner(ownerRef, { db });

  if (existing?.providerCustomerId) {
    const bridgeCustomer = await bridgeGetCustomer(existing.providerCustomerId);
    const validations = buildCustomerValidations(bridgeCustomer);
    return {
      kind: 'existing',
      normalizedRails: existing.requestedRails ?? [],
      providerCustomerId: existing.providerCustomerId,
      providerKycLinkId: existing.providerKycLinkId,
      // Links are requested on click, never carried here.
      kycLink: null,
      tosLink: null,
      procedures: { tos: validations.tos, kyc: validations.kyc },
    };
  }

  if (isBypassEligible(submitterEmail, contactEmail)) {
    // A pending (unconfirmed) row from an earlier non-bypass attempt already occupies the
    // owner+provider unique slot — take it over rather than inserting a duplicate, which would
    // violate that constraint after Bridge's KYC link is already created. Goes through the same
    // claim/finalize CAS as the confirm path (not a plain update by id): a resend or an in-flight
    // confirmation racing this bypass request must not have either write silently clobber the
    // other's result.
    let result: KycLinkAndValidations;
    if (existing) {
      if (!existing.jwtNonce) {
        // Already claimed by an in-flight confirmation (nonce cleared, not yet finalized) —
        // nothing valid to atomically take over from here.
        throw new BankOnboardingError(
          'A confirmation for this owner is already being processed. Please try again in a moment.',
          409,
        );
      }
      const claimed = await claimBankCustomerForConfirmation(
        { id: existing.id, expectedNonce: existing.jwtNonce },
        { db },
      );
      if (!claimed) {
        throw new BankOnboardingError(
          'This request just changed — please try again.',
          409,
        );
      }
      const finalized = await finalizeClaimedBankCustomerWithKycLink(
        claimed.id,
        { entityType, legalName, contactEmail, requestedRails, redirectUri },
        { db },
        options,
      );
      if (!finalized) {
        throw new BankOnboardingError(
          'This request just changed — please try again.',
          409,
        );
      }
      result = finalized;
    } else {
      result = await createBankCustomerWithKycLink(
        ownerRef,
        { entityType, legalName, contactEmail, requestedRails, redirectUri },
        { db },
        options,
      );
    }
    return { kind: 'created', ...result };
  }

  const normalizedRails = requestedRails?.map((r) => r.toLowerCase()) ?? [];
  const { token, nonce } = await signBankConfirmationJwt({
    ownerType: ownerRef.type,
    ownerId: ownerRef.id,
    ownerSlug: ownerRef.slug,
    ownerLabel: ownerRef.label,
    entityType,
    legalName,
    contactEmail,
    requestedRails: normalizedRails,
    redirectUri,
    submitterPersonId: input.submitterPersonId,
  });

  if (existing) {
    // Resend (or a retry landing here while a confirm-in-progress has claimed the row, jwtNonce
    // momentarily null): set the nonce on the existing pending row (D3) instead of inserting a
    // duplicate (would violate the owner+provider unique index anyway). Keyed on `existing`
    // rather than `existing.jwtNonce` so this still works while a row is claimed — `existing`
    // only ever reaches this branch unconfirmed (the providerCustomerId check above already
    // returned for a linked row).
    //
    // This unconditional write is also what makes resend an *instant* revocation of an in-flight
    // confirmation, not just of future clicks of the old link: it always sets jwtNonce to a fresh
    // non-null value, so a confirmation that already claimed the row (jwtNonce -> null) finds its
    // final write's `WHERE jwt_nonce IS NULL` no longer matches once this commits — see
    // `finalizeClaimedBankCustomer`.
    await updateBankCustomer(
      { id: existing.id, jwtNonce: nonce, requestedRails: normalizedRails },
      { db },
    );
  } else {
    await insertBankCustomer(
      {
        ...ownerIdColumns(ownerRef),
        entityType,
        provider: DEFAULT_BANK_PROVIDER,
        providerCustomerId: null,
        providerKycLinkId: null,
        jwtNonce: nonce,
        requestedRails: normalizedRails,
      },
      { db },
    );
  }

  await sendConfirmationEmail({
    token,
    ownerLabel: ownerRef.label,
    contactEmail,
  });

  return { kind: 'pendingConfirmation' };
}

export type ConfirmBankEmailResult =
  | ({
      ok: true;
      ownerType: 'space' | 'person';
      ownerId: number;
      ownerSlug: string;
      ownerLabel: string;
      /** Informational only (D7) — an existing Bridge customer under this email is fine once ownership is proven. */
      existingBridgeCustomer: BridgeGetCustomerResponse | null;
    } & KycLinkAndValidations)
  | { ok: false; reason: 'expired' | 'invalid' | 'already_confirmed' };

/** Called from the public `/verify/banking` confirmation endpoint — no Privy auth (D4: the JWT *is* the authorization). */
export async function confirmBankEmail(
  token: string,
  { db }: { db: DatabaseInstance },
  options?: BankOnboardingConfirmationOptions,
): Promise<ConfirmBankEmailResult> {
  const verified = await verifyBankConfirmationJwt(token);
  if (!verified.valid) {
    return { ok: false, reason: verified.reason };
  }

  const claims: BankConfirmationJwtClaims = verified.claims;
  const row = await findBankCustomerByNonce(claims.jti, { db });

  if (!row || row.jwtNonce !== claims.jti) {
    // Nonce rotated (resend) or row gone — the link that was clicked is no longer live (D3).
    return { ok: false, reason: 'invalid' };
  }

  if (row.providerCustomerId) {
    return { ok: false, reason: 'already_confirmed' };
  }

  // Atomically claim the row before calling the provider: a concurrent confirm of the same link
  // (double-click, or a race with a resend that rotates the nonce) fails this compare-and-swap and
  // is rejected here rather than both requests creating their own KYC link for the same owner.
  const claimed = await claimBankCustomerForConfirmation(
    { id: row.id, expectedNonce: claims.jti },
    { db },
  );
  if (!claimed) {
    return { ok: false, reason: 'invalid' };
  }

  const existingBridgeCustomer = await bridgeFindCustomerByEmail(
    claims.contactEmail,
  ).catch(() => null);

  let result: KycLinkAndValidations | null;
  try {
    result = await finalizeClaimedBankCustomerWithKycLink(
      claimed.id,
      {
        // Stable per-token idempotency key (not a fresh randomUUID() per attempt): if
        // finalization fails after Bridge already created the KYC link (e.g. the DB update
        // throws, or a resend/retry replays this same claim), Bridge treats a retry with the
        // same key as the original request and returns the existing resource instead of
        // minting a second one.
        idempotencyKey: `bank-confirm:${claims.jti}`,
        entityType: claims.entityType,
        legalName: claims.legalName,
        contactEmail: claims.contactEmail,
        requestedRails: claims.requestedRails,
        redirectUri: claims.redirectUri,
      },
      { db },
      options,
    );
  } catch (error) {
    // Restore the nonce so this same confirmation link (or a resend) can still complete the row
    // instead of leaving it permanently stuck: not pending (jwt_nonce null) but not confirmed
    // either. Conditioned on jwt_nonce still being NULL (same recheck as the success path) — if a
    // resend already rotated it while the provider call was failing, this is a no-op rather than
    // clobbering the resend's new nonce.
    await releaseBankCustomerClaim(
      { id: claimed.id, restoreNonce: claims.jti },
      { db },
    );
    throw error;
  }

  if (!result) {
    // A resend rotated jwt_nonce while the provider call was in flight (D3): the row has already
    // moved on to a new link. Don't report success for one that's no longer live — the resent
    // link's own confirmation will complete normally, and Bridge's email-based dedup (D7/D8)
    // means it lands on the same customer this call may have just created, so nothing is lost.
    return { ok: false, reason: 'invalid' };
  }

  return {
    ok: true,
    ownerType: claims.ownerType,
    ownerId: claims.ownerId,
    ownerSlug: claims.ownerSlug,
    ownerLabel: claims.ownerLabel,
    existingBridgeCustomer,
    ...result,
  };
}

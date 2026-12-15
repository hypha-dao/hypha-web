import { randomUUID } from 'node:crypto';
import type { DatabaseInstance } from '../../common/server/types';
import { bridgeGetCustomer } from '../../common/server/bridge-client';
import {
  signBankConfirmationJwt,
  verifyBankConfirmationJwt,
  type BankConfirmationJwtClaims,
} from '../../common/server/sign-bank-confirmation-jwt';
import { DEFAULT_BANK_PROVIDER, currenciesToEndorsements } from '../constants';
import type { BankEntityType, BankValidationRequirement } from '../types';
import {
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
import type { BankKycProvider } from './providers/types';
import { buildCustomerValidations } from './providers/bridge/banking-provider-state';
import {
  buildBankingVerifyRedirectUri,
  sanitizeBankingLang,
} from './build-banking-redirect-uri';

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

/**
 * Onboarding order (#2903): the contact confirms the email, accepts Bridge's terms, and only then
 * is the Bridge customer created. Nothing is stored between those steps: the confirmation token
 * carries the form data, and a row is "created" once it has `provider_customer_id`.
 */
type ExistingOnboarding = {
  normalizedRails: string[];
  providerCustomerId: string;
  procedures: {
    tos: BankValidationRequirement;
    kyc: BankValidationRequirement;
  };
};

function ownerIdColumns(
  ownerRef: Pick<BankOnboardingOwnerRef, 'type' | 'id'>,
): { spaceId: number } | { personId: number } {
  return ownerRef.type === 'space'
    ? { spaceId: ownerRef.id }
    : { personId: ownerRef.id };
}

async function findExistingBankCustomerForOwner(
  ownerRef: Pick<BankOnboardingOwnerRef, 'type' | 'id'>,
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

export type RequestBankOnboardingWithConfirmationInput = {
  ownerRef: BankOnboardingOwnerRef;
  entityType: BankEntityType;
  legalName: string;
  contactEmail: string;
  requestedRails?: string[];
  redirectUri?: string;
  /** Already auth-gated (D4) — the person who submitted the form. */
  submitterPersonId: number;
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
  | ({ kind: 'existing' } & ExistingOnboarding)
  | { kind: 'pendingConfirmation' };

/**
 * The shared #2288 gate (D6). Owns the per-owner idempotency dedup (D7) internally, so both
 * `requestSpaceBankOnboarding` and `requestPersonalBankOnboarding` can stay thin wrappers around
 * their owner-specific auth check. Everyone confirms by email: there is no shortcut for a
 * submitter whose own email matches, because the contact must also accept Bridge's terms.
 */
export async function requestBankOnboardingWithConfirmation(
  input: RequestBankOnboardingWithConfirmationInput,
  { db }: { db: DatabaseInstance },
): Promise<RequestBankOnboardingWithConfirmationResult> {
  const {
    ownerRef,
    entityType,
    legalName,
    contactEmail,
    requestedRails,
    redirectUri,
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
      procedures: { tos: validations.tos, kyc: validations.kyc },
    };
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
    // Resend (or a retry landing here while a completion has claimed the row, jwtNonce
    // momentarily holding its claim id): set the nonce on the existing pending row (D3) instead of inserting a
    // duplicate (would violate the owner+provider unique index anyway). Keyed on `existing`
    // rather than `existing.jwtNonce` so this still works while a row is claimed — `existing`
    // only ever reaches this branch without a customer (the providerCustomerId check above
    // already returned for a created row).
    //
    // This unconditional write is also what makes resend an *instant* revocation of an in-flight
    // completion, not just of future clicks of the old link: it always sets jwtNonce to a fresh
    // non-null value, so a completion that already claimed the row finds its claim id gone and its
    // final write no longer matches once this commits — see `finalizeClaimedBankCustomer`.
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

// ---------------------------------------------------------------------------------------------
// Public (token-authorized) steps behind /verify/banking. No Privy auth: the token is the
// authorization (D4).
// ---------------------------------------------------------------------------------------------

export type ValidateBankConfirmationResult =
  | {
      ok: true;
      /** `needs_terms`: send the contact to Bridge's terms. `already_done`: the customer exists. */
      state: 'needs_terms' | 'already_done';
      ownerType: 'space' | 'person';
      ownerLabel: string;
    }
  | { ok: false; reason: 'expired' | 'invalid' };

type VerifiedToken = {
  claims: BankConfirmationJwtClaims;
  row: NonNullable<
    Awaited<ReturnType<typeof findExistingBankCustomerForOwner>>
  >;
};

async function verifyTokenAndRow(
  token: string,
  { db }: { db: DatabaseInstance },
): Promise<
  ({ ok: true } & VerifiedToken) | { ok: false; reason: 'expired' | 'invalid' }
> {
  const verified = await verifyBankConfirmationJwt(token);
  if (!verified.valid) {
    return { ok: false, reason: verified.reason };
  }

  const claims = verified.claims;
  const row = await findExistingBankCustomerForOwner(
    { type: claims.ownerType, id: claims.ownerId },
    { db },
  );
  if (!row) {
    return { ok: false, reason: 'invalid' };
  }

  return { ok: true, claims, row };
}

/**
 * Checks the token without claiming anything and without calling Bridge. `already_done` is read
 * from the token's owner having a customer id, because the nonce is cleared on completion.
 */
export async function validateBankConfirmationToken(
  token: string,
  { db }: { db: DatabaseInstance },
): Promise<ValidateBankConfirmationResult> {
  const checked = await verifyTokenAndRow(token, { db });
  if (!checked.ok) {
    return checked;
  }

  const { claims, row } = checked;
  const base = {
    ok: true as const,
    ownerType: claims.ownerType,
    ownerLabel: claims.ownerLabel,
  };

  if (row.providerCustomerId) {
    return { ...base, state: 'already_done' };
  }

  // Nonce rotated (resend), cleared (a completion is in flight) or the row is otherwise not the
  // one this link was issued for: the clicked link is no longer live (D3).
  if (row.jwtNonce !== claims.jti) {
    return { ok: false, reason: 'invalid' };
  }

  return { ...base, state: 'needs_terms' };
}

export type CreateBankTermsLinkResult =
  | { ok: true; url: string }
  | { ok: false; reason: 'expired' | 'invalid' | 'already_done' };

/**
 * A fresh Bridge terms page for the contact. The token rides in `redirect_uri`, so Bridge sends
 * the contact back to the verify page with `signed_agreement_id` appended. A link is requested per
 * visit and never stored (single use).
 */
export async function createBankTermsLink(
  token: string,
  { lang }: { lang?: string },
  { db }: { db: DatabaseInstance },
  options?: BankOnboardingConfirmationOptions,
): Promise<CreateBankTermsLinkResult> {
  const validated = await validateBankConfirmationToken(token, { db });
  if (!validated.ok) {
    return validated;
  }
  if (validated.state === 'already_done') {
    return { ok: false, reason: 'already_done' };
  }

  const kycProvider =
    options?.kycProvider ?? getBankKycProvider(DEFAULT_BANK_PROVIDER);
  const { url } = await kycProvider.createTosLink({
    redirectUri: buildBankingVerifyRedirectUri(
      sanitizeBankingLang(lang),
      token,
    ),
  });

  return { ok: true, url };
}

export type CompleteBankOnboardingResult =
  | {
      ok: true;
      ownerType: 'space' | 'person';
      ownerLabel: string;
      /** The email already belonged to a Bridge customer and that customer was linked. */
      linkedExisting: boolean;
    }
  | {
      ok: false;
      /** `terms_invalid`: Bridge did not accept the agreement id (used or expired): ask again. */
      /** `email_in_use`: Bridge has this email on a customer that cannot be linked to this owner. */
      reason: 'expired' | 'invalid' | 'terms_invalid' | 'email_in_use';
    };

/**
 * Called when the contact returns from Bridge's terms page with a `signed_agreement_id`: creates
 * the Bridge customer and records its id. Safe to call again for a finished onboarding (a reload of
 * the return URL): it reports success without touching Bridge.
 */
export async function completeBankOnboarding(
  token: string,
  signedAgreementId: string,
  { db }: { db: DatabaseInstance },
  options?: BankOnboardingConfirmationOptions,
): Promise<CompleteBankOnboardingResult> {
  const checked = await verifyTokenAndRow(token, { db });
  if (!checked.ok) {
    return checked;
  }

  const { claims, row } = checked;
  const done = {
    ok: true as const,
    ownerType: claims.ownerType,
    ownerLabel: claims.ownerLabel,
  };

  if (row.providerCustomerId) {
    return { ...done, linkedExisting: false };
  }

  // Same liveness rule as validation: a rotated (resend) or cleared (in flight) nonce means this
  // link is no longer the live one.
  if (row.jwtNonce !== claims.jti) {
    return { ok: false, reason: 'invalid' };
  }

  // Atomically claim the row before calling the provider: a concurrent completion of the same
  // link (double-click, reload, or a race with a resend that rotates the nonce) fails this
  // compare-and-swap and is rejected here rather than both requests creating a Bridge customer.
  // Identifies this request's claim, so it can only save or release its own.
  const claimId = randomUUID();
  const claimed = await claimBankCustomerForConfirmation(
    { id: row.id, expectedNonce: claims.jti, claimId },
    { db },
  );
  if (!claimed) {
    return { ok: false, reason: 'invalid' };
  }

  const kycProvider =
    options?.kycProvider ?? getBankKycProvider(DEFAULT_BANK_PROVIDER);
  const normalizedRails = claims.requestedRails.map((r) => r.toLowerCase());

  let customerResult: Awaited<ReturnType<BankKycProvider['createCustomer']>>;
  let finalized: Awaited<ReturnType<typeof finalizeClaimedBankCustomer>> = null;
  try {
    customerResult = await kycProvider.createCustomer({
      entityType: claims.entityType,
      legalName: claims.legalName,
      contactEmail: claims.contactEmail,
      signedAgreementId,
      // Stable per token AND agreement: a retry of the same completion replays against Bridge
      // instead of minting a second customer, while a new agreement id (a different body) needs
      // a new key or Bridge answers 422 "Bad Idempotency Key".
      idempotencyKey: `bank-customer:${claims.jti}:${signedAgreementId}`,
      endorsements: currenciesToEndorsements(normalizedRails),
    });

    if (
      customerResult.kind === 'created' ||
      customerResult.kind === 'linked_existing'
    ) {
      finalized = await finalizeClaimedBankCustomer(
        {
          id: claimed.id,
          claimId,
          providerCustomerId: customerResult.providerCustomerId,
          requestedRails: normalizedRails,
        },
        { db },
      );
    }
  } catch (error) {
    // Restore the nonce so this same link (or a resend) can still complete the row instead of
    // leaving it permanently stuck: not pending (jwt_nonce null) but not created either.
    // Conditioned on the row still holding this claim — if a resend already rotated it, this is a
    // no-op rather than clobbering the resend's new nonce.
    await releaseBankCustomerClaim(
      { id: claimed.id, claimId, restoreNonce: claims.jti },
      { db },
    );
    throw error;
  }

  if (customerResult.kind === 'invalid_agreement') {
    // A failed create does not consume the agreement id, but this one is unusable: release the
    // claim so a fresh terms page can be requested with the same link.
    await releaseBankCustomerClaim(
      { id: claimed.id, claimId, restoreNonce: claims.jti },
      { db },
    );
    return { ok: false, reason: 'terms_invalid' };
  }

  if (customerResult.kind === 'email_in_use') {
    await releaseBankCustomerClaim(
      { id: claimed.id, claimId, restoreNonce: claims.jti },
      { db },
    );
    return { ok: false, reason: 'email_in_use' };
  }

  if (!finalized) {
    // A resend rotated jwt_nonce while Bridge was being called (D3), or another link already
    // recorded a customer: the row has moved on. Don't report success for a link that's no longer
    // live. The resent link completes normally, and Bridge's email dedup lands it on the same
    // customer; log the id in case it needs linking by hand.
    console.warn(
      `bank onboarding: Bridge customer ${customerResult.providerCustomerId} created for bank customer row ${claimed.id}, but the row moved on before it was saved`,
    );
    return { ok: false, reason: 'invalid' };
  }

  return {
    ...done,
    linkedExisting: customerResult.kind === 'linked_existing',
  };
}

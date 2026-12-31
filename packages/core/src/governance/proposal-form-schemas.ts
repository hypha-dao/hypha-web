import { z } from 'zod';
import { isAddress } from 'ethers';
import { percentageStringToBigInt } from '../common/percentage';
import type { ProposalDraftTypeKey } from '../proposal-drafts/types';
import { schemaCoreContributorRole } from '../space-core-contributors/validation';
import {
  createAddEnergyMemberFormSchema,
  createChangeEnergyOptimizationFormSchema,
  createEnableEnergyCommunityFormSchema,
  createEnergySharingFormSchema,
  createEnglishFormTranslate,
  createRegisterEnergySourceFormSchema,
  createWhitelistEnergySettlementFormSchema,
} from './energy-form-schemas';
import {
  baseSchemaIssueNewToken,
  createAgreementFiles,
  refineSpaceTokenPurchaseWhenActive,
  schemaAcceptInvestment,
  schemaActivateSpaces,
  schemaBuyHyphaTokens,
  schemaChangeEntryMethod,
  schemaChangeSpaceDelegate,
  schemaChangeSpaceTransparencySettings,
  schemaCreateAgreementForm,
  schemaCreateAgreementWeb2,
  schemaCreateProposalChangeVotingMethod,
  schemaExchangeStakesAndTokens,
  schemaMembershipExit,
  schemaMintTokensToSpaceTreasury,
  schemaSpaceToSpaceMembership,
  schemaSpaceTokenPurchaseObject,
  schemaTokenBackingVault,
  schemaTokenBurning,
} from './validation';

/**
 * The schema of every create-proposal form: the exact one each form hands to its resolver. The
 * forms import theirs from here, and the server checks a proposal draft with the same schema,
 * so what a draft may hold never drifts from what the form accepts.
 *
 * A form whose schema is fixed has a constant (`schema<Type>Form`). A form that builds its
 * schema from a translator, or from what its page knows (the space's members), has a factory
 * (`create<Type>FormSchema`): every parameter is optional, the messages default to English, and
 * a check that needs the page is skipped when the page's data is not given.
 *
 * This file has no React and no server imports, so the app's forms and the server share it.
 */

export * from './energy-form-schemas';

// ─────────────────────────────────────────────────────────────────────────
//  Agreement, contribution, expenses, funding, space context
// ─────────────────────────────────────────────────────────────────────────

/** The base agreement fields with the files: five forms use exactly this. */
const schemaAgreementWithFilesForm =
  schemaCreateAgreementForm.extend(createAgreementFiles);

export const schemaCollectiveAgreementForm = schemaAgreementWithFilesForm;
export const schemaProposeContributionForm = schemaAgreementWithFilesForm;
export const schemaPayForExpensesForm = schemaAgreementWithFilesForm;
export const schemaDeployFundsForm = schemaAgreementWithFilesForm;
export const schemaRatifyContextForm = schemaAgreementWithFilesForm;

// ─────────────────────────────────────────────────────────────────────────
//  Core contributor
// ─────────────────────────────────────────────────────────────────────────

export const schemaCoreContributorForm = schemaCreateAgreementForm
  .extend(createAgreementFiles)
  .extend({
    roleTitle: schemaCoreContributorRole.shape.roleTitle,
    durationValue: schemaCoreContributorRole.shape.durationValue,
    durationUnit: schemaCoreContributorRole.shape.durationUnit,
    timeCommitmentPercent:
      schemaCoreContributorRole.shape.timeCommitmentPercent,
    compensationPeriod: schemaCoreContributorRole.shape.compensationPeriod,
    responsibilities: schemaCoreContributorRole.shape.responsibilities,
    payouts: schemaCoreContributorRole.shape.payouts,
  });

// ─────────────────────────────────────────────────────────────────────────
//  Investment and exchange
// ─────────────────────────────────────────────────────────────────────────

export const schemaAcceptInvestmentForm = schemaAcceptInvestment;

export const schemaExchangeStakesAndTokensForm = schemaExchangeStakesAndTokens;

// ─────────────────────────────────────────────────────────────────────────
//  Airdrop
// ─────────────────────────────────────────────────────────────────────────

const ETH_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;

/**
 * Maximum number of mint/transfer actions allowed in a single Airdrop proposal.
 *
 * The on-chain contracts impose NO hard limit: `DAOProposalsImplementation`
 * only requires at least one transaction, and the per-space `Executor` runs the
 * whole batch in an unbounded loop inside a single transaction
 * (`Executor.executeTransactions`). The real constraints are gas-based:
 *
 *  - `createProposal` stores every `(target, value, data)` action on-chain.
 *    A transfer/mint action stores ~68 bytes of calldata plus struct fields,
 *    costing roughly ~80–100k gas each.
 *  - On approval, the Executor re-runs all actions in ONE atomic transaction:
 *    an ERC-20 `transfer` is ~50–65k gas and a space-token `mint` is ~80–120k
 *    gas, plus a small per-iteration loop overhead.
 *  - A single failing sub-call reverts the entire batch.
 *
 * On Base (block gas limit well above ~100M), even 50 mint actions is roughly
 * ~6M gas to execute and ~5M gas to create — comfortably within a single block
 * and a single transaction, with large headroom. We cap at 50 to keep the form
 * responsive and the all-or-nothing batch easy to reason about, while leaving a
 * wide safety margin below any chain limit.
 */
export const MAX_AIRDROP_RECIPIENTS = 50;

/** A single recipient row: who receives tokens and how much. */
export const airdropRecipientSchema = z.object({
  recipient: z
    .string()
    .min(1, { message: 'Recipient is required' })
    .regex(ETH_ADDRESS_REGEX, { message: 'Invalid Ethereum address' }),
  amount: z.preprocess(
    (val) => (val === undefined || val === null ? '' : String(val)),
    z
      .string()
      .min(1, { message: 'Please enter an amount.' })
      .refine(
        (value) => {
          const n = parseFloat(value);
          return !Number.isNaN(n) && n > 0;
        },
        { message: 'Amount must be greater than 0' },
      ),
  ),
});

export type AirdropRecipient = z.infer<typeof airdropRecipientSchema>;

/**
 * The token and method (mint/transfer) are chosen once and apply to every
 * recipient; only the amount can differ per recipient.
 */
export const airdropSchema = z.object({
  method: z.enum(['transfer', 'mint']),
  token: z.preprocess(
    (val) => (val === undefined || val === null ? '' : val),
    z.string().min(1, { message: 'Please select a token' }),
  ),
  recipients: z
    .array(airdropRecipientSchema)
    .min(1, { message: 'At least one airdrop recipient is required' })
    .max(MAX_AIRDROP_RECIPIENTS, {
      message: 'Too many recipients for one airdrop proposal.',
    }),
});

export type AirdropFormValue = z.infer<typeof airdropSchema>;

export const schemaAirdrop = z.object({ airdrop: airdropSchema });

export const schemaAirdropForm = schemaCreateAgreementWeb2
  .extend(createAgreementFiles)
  .extend({ airdrop: airdropSchema });

// ─────────────────────────────────────────────────────────────────────────
//  Redeem tokens
// ─────────────────────────────────────────────────────────────────────────

export const conversionsField = z
  .array(
    z.object({
      asset: z.string().min(1, { message: 'Asset is required' }),
      percentage: z.string().refine(
        (value) => {
          const num = parseFloat(value);
          return num >= 0 && num <= 100;
        },
        { message: 'Percentage must be between 0 and 100' },
      ),
    }),
  )
  .min(1, { message: 'At least one conversion is required' })
  .refine(
    (value) =>
      value.reduce(
        (acc, curr) => acc + percentageStringToBigInt(curr.percentage),
        0n,
      ) === 10000n,
    {
      message: 'Summary percentage must be 100%',
    },
  );

export const schemaRedeemTokens = z.object({
  redemptions: z
    .array(
      z.object({
        token: z.string().min(1, { message: 'Token is required' }),
        amount: z.string().refine((value) => parseFloat(value) > 0, {
          message: 'Amount must be greater than 0',
        }),
      }),
    )
    .length(1, { message: 'Only one redemption is required' }),
  redemptionVaultWeb3SpaceId: z.number().int().positive().optional(),
  conversions: conversionsField,
});

export const schemaRedeemTokensForm = schemaCreateAgreementForm
  .extend(createAgreementFiles)
  .extend(schemaRedeemTokens.shape);

// ─────────────────────────────────────────────────────────────────────────
//  Space settings
// ─────────────────────────────────────────────────────────────────────────

export const schemaChangeVotingMethodForm =
  schemaCreateProposalChangeVotingMethod;

export const schemaChangeEntryMethodForm =
  schemaChangeEntryMethod.extend(createAgreementFiles);

export const schemaSpaceSettingsTransparencyForm =
  schemaChangeSpaceTransparencySettings;

export const schemaMembershipExitForm =
  schemaMembershipExit.extend(createAgreementFiles);

export const schemaSpaceToSpaceMembershipForm =
  schemaSpaceToSpaceMembership.extend(createAgreementFiles);

export const schemaChangeSpaceDelegateForm =
  schemaChangeSpaceDelegate.extend(createAgreementFiles);

export const schemaActivateSpacesForm = schemaActivateSpaces
  .extend(createAgreementFiles)
  .extend({
    buyerWeb3Id: z.number().optional(),
    buyerWallet: z
      .string()
      .refine(isAddress, { message: 'Invalid wallet address' })
      .optional(),
  });

export const schemaBuyHyphaTokensForm = schemaBuyHyphaTokens
  .extend(createAgreementFiles)
  .extend({ buyerWeb3Id: z.number(), buyerWallet: z.string() });

// ─────────────────────────────────────────────────────────────────────────
//  Tokens
// ─────────────────────────────────────────────────────────────────────────

/** A translator bound to one namespace of the app's messages: `t('some.key')`. */
export type ProposalFormTranslate = (key: string) => string;

/** The English `AgreementFlow` messages the token form schemas use (as in the `en` dictionary). */
export const AGREEMENT_FLOW_FORM_ENGLISH_MESSAGES: Readonly<
  Record<string, string>
> = {
  'issueNewTokenForm.errors.maxSupplyTypeRequired':
    'Please select a max supply type',
  'issueNewTokenForm.errors.maxSupplyLimitedPositiveOrDisable':
    'Enter a maximum supply greater than 0, or disable limited supply if you want unlimited supply.',
  'issueNewTokenForm.errors.referenceCurrencyRequired':
    'Please select a reference currency',
  'issueNewTokenForm.errors.tokenPricePositive':
    'Please enter a token price greater than 0',
  'issueNewTokenForm.errors.creditLimitPositive':
    'Please enter a credit limit greater than 0',
};

/** The English `ProposalDetails` messages the Update Token form schema uses. */
export const PROPOSAL_DETAILS_FORM_ENGLISH_MESSAGES: Readonly<
  Record<string, string>
> = {
  tokenShouldBeChosen: 'Token should be chosen',
  maxSupplyValidation:
    'Enter a maximum supply greater than 0, or disable limited supply if you want unlimited supply.',
  selectReferenceCurrency: 'Please select a reference currency',
  tokenPriceGreaterThanZero: 'Please enter a token price greater than 0',
};

/** The `AgreementFlow` translator the token form schemas use when the caller gives none. */
export const agreementFlowFormEnglishTranslate: ProposalFormTranslate =
  createEnglishFormTranslate(AGREEMENT_FLOW_FORM_ENGLISH_MESSAGES);

/** The `ProposalDetails` translator the Update Token form schema uses when the caller gives none. */
export const proposalDetailsFormEnglishTranslate: ProposalFormTranslate =
  createEnglishFormTranslate(PROPOSAL_DETAILS_FORM_ENGLISH_MESSAGES);

/** The Issue New Token form's fields, before its form-wide checks. */
export const baseSchemaIssueNewTokenForm = baseSchemaIssueNewToken.merge(
  z.object({
    label: z.string().optional(),
  }),
);

/** The Issue New Token form. `tAgreementFlow` is bound to the `AgreementFlow` messages. */
export const createIssueNewTokenFormSchema = (
  tAgreementFlow: ProposalFormTranslate = agreementFlowFormEnglishTranslate,
) =>
  baseSchemaIssueNewTokenForm.superRefine((data, ctx) => {
    if (data.enableLimitedSupply === true) {
      if (!data.maxSupplyType) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: tAgreementFlow(
            'issueNewTokenForm.errors.maxSupplyTypeRequired',
          ),
          path: ['maxSupplyType'],
        });
      }

      if (
        data.maxSupply === undefined ||
        data.maxSupply === null ||
        isNaN(data.maxSupply) ||
        data.maxSupply <= 0
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: tAgreementFlow(
            'issueNewTokenForm.errors.maxSupplyLimitedPositiveOrDisable',
          ),
          path: ['maxSupply'],
        });
      }
    }

    if (data.enableTokenPrice) {
      if (!data.referenceCurrency) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: tAgreementFlow(
            'issueNewTokenForm.errors.referenceCurrencyRequired',
          ),
          path: ['referenceCurrency'],
        });
      }
      if (
        data.tokenPrice === undefined ||
        data.tokenPrice === null ||
        isNaN(data.tokenPrice) ||
        data.tokenPrice <= 0
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: tAgreementFlow(
            'issueNewTokenForm.errors.tokenPricePositive',
          ),
          path: ['tokenPrice'],
        });
      }
    }

    /**
     * Mutual credit only applies to RegularSpaceToken types — keep this guard
     * in sync with `useIssueNewTokenOrchestrator` and the UI gating in
     * `advanced-token-settings.tsx` so a manipulated form can't bypass it.
     */
    const isRegularToken = (
      ['utility', 'credits', 'impact', 'community_currency'] as const
    ).includes(data.type as never);
    if (data.enableMutualCredit && isRegularToken) {
      if (
        data.defaultCreditLimit === undefined ||
        data.defaultCreditLimit === null ||
        isNaN(data.defaultCreditLimit) ||
        data.defaultCreditLimit <= 0
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: tAgreementFlow(
            'issueNewTokenForm.errors.creditLimitPositive',
          ),
          path: ['defaultCreditLimit'],
        });
      }
    }
  });

/**
 * The Update Token form. `tProposalDetails` is bound to the `ProposalDetails` messages and
 * `tAgreementFlow` to the `AgreementFlow` ones.
 */
export function createUpdateIssuedTokenFormSchema(
  tProposalDetails: ProposalFormTranslate = proposalDetailsFormEnglishTranslate,
  tAgreementFlow: ProposalFormTranslate = agreementFlowFormEnglishTranslate,
) {
  const extendedBaseSchema = baseSchemaIssueNewToken.merge(
    z.object({
      label: z.string().optional(),
      tokenAddress: z.string({
        message: tProposalDetails('tokenShouldBeChosen'),
      }),
      archiveToken: z.boolean().optional(),
      /** DB/chain icon URL when the token was loaded; not submitted to APIs */
      initialIconUrl: z.string().optional(),
      /** Snapshot when the form loaded; used for on-chain whitelist diffs (not user-facing) */
      whitelistBaselineFrom: z.array(z.string()).optional(),
      whitelistBaselineTo: z.array(z.string()).optional(),
      whitelistBaselineFromMembers: z.array(z.string()).optional(),
      whitelistBaselineToMembers: z.array(z.string()).optional(),
      whitelistBaselineFromSpaceIds: z.array(z.number()).optional(),
      whitelistBaselineToSpaceIds: z.array(z.number()).optional(),
      /** Passed from plugin for resolving space rows → web3 ids in orchestrator */
      spacesForWhitelistResolution: z
        .array(
          z.object({
            address: z.string().nullable().optional(),
            web3SpaceId: z.number().int().nullable().optional(),
          }),
        )
        .optional(),
      /** On-chain mutual credit baseline at form load — used for add/remove diffing */
      creditBaselineDefaultLimit: z.number().optional(),
      creditBaselineWhitelistedSpaceIds: z.array(z.number()).optional(),
    }),
  );

  return extendedBaseSchema.superRefine((data, ctx) => {
    if (data.enableLimitedSupply === true) {
      if (
        data.maxSupply === undefined ||
        data.maxSupply === null ||
        isNaN(data.maxSupply) ||
        data.maxSupply <= 0
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: tProposalDetails('maxSupplyValidation'),
          path: ['maxSupply'],
        });
      }
      if (!data.maxSupplyType) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: tAgreementFlow(
            'issueNewTokenForm.errors.maxSupplyTypeRequired',
          ),
          path: ['maxSupplyType'],
        });
      }
    }

    if (data.enableTokenPrice) {
      if (!data.referenceCurrency) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: tProposalDetails('selectReferenceCurrency'),
          path: ['referenceCurrency'],
        });
      }
      if (
        data.tokenPrice === undefined ||
        data.tokenPrice === null ||
        isNaN(data.tokenPrice) ||
        data.tokenPrice <= 0
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: tProposalDetails('tokenPriceGreaterThanZero'),
          path: ['tokenPrice'],
        });
      }
    }

    if (data.enableMutualCredit) {
      if (
        data.defaultCreditLimit === undefined ||
        data.defaultCreditLimit === null ||
        isNaN(data.defaultCreditLimit) ||
        data.defaultCreditLimit <= 0
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: tAgreementFlow(
            'issueNewTokenForm.errors.creditLimitPositive',
          ),
          path: ['defaultCreditLimit'],
        });
      }
    }
  });
}

export const schemaMintTokensToSpaceTreasuryForm =
  schemaMintTokensToSpaceTreasury
    .extend({ label: z.string().optional() })
    .extend(createAgreementFiles);

export const schemaTokenBurningForm =
  schemaTokenBurning.extend(createAgreementFiles);

export const schemaTokenBackingVaultForm =
  schemaTokenBackingVault.extend(createAgreementFiles);

export const schemaSpaceTokenPurchaseForm = schemaSpaceTokenPurchaseObject
  .extend({ label: z.string().optional() })
  .superRefine(refineSpaceTokenPurchaseWhenActive);

// ─────────────────────────────────────────────────────────────────────────
//  Every type
// ─────────────────────────────────────────────────────────────────────────

/**
 * One entry per proposal type, so a type without a schema does not compile. The runtime-built
 * ones are built with their defaults: English messages and no page context.
 */
const PROPOSAL_FORM_SCHEMAS: Record<ProposalDraftTypeKey, () => z.ZodTypeAny> =
  {
    'collective-agreement': () => schemaCollectiveAgreementForm,
    'propose-contribution': () => schemaProposeContributionForm,
    'core-contributor': () => schemaCoreContributorForm,
    'pay-for-expenses': () => schemaPayForExpensesForm,
    'deploy-funds': () => schemaDeployFundsForm,
    'accept-investment': () => schemaAcceptInvestmentForm,
    'exchange-stakes-and-tokens': () => schemaExchangeStakesAndTokensForm,
    airdrop: () => schemaAirdropForm,
    'redeem-tokens': () => schemaRedeemTokensForm,
    'ratify-context': () => schemaRatifyContextForm,
    'change-voting-method': () => schemaChangeVotingMethodForm,
    'change-entry-method': () => schemaChangeEntryMethodForm,
    'space-settings-transparency': () => schemaSpaceSettingsTransparencyForm,
    'membership-exit': () => schemaMembershipExitForm,
    'space-to-space-membership': () => schemaSpaceToSpaceMembershipForm,
    'change-space-delegate': () => schemaChangeSpaceDelegateForm,
    'activate-spaces': () => schemaActivateSpacesForm,
    'buy-hypha-tokens': () => schemaBuyHyphaTokensForm,
    'issue-new-token': () => createIssueNewTokenFormSchema(),
    'update-issued-token': () => createUpdateIssuedTokenFormSchema(),
    'mint-tokens-to-space-treasury': () => schemaMintTokensToSpaceTreasuryForm,
    'token-burning': () => schemaTokenBurningForm,
    'token-backing-vault': () => schemaTokenBackingVaultForm,
    'space-token-purchase': () => schemaSpaceTokenPurchaseForm,
    'enable-energy-community': () => createEnableEnergyCommunityFormSchema(),
    'energy-sharing': () => createEnergySharingFormSchema(),
    'register-energy-source': () => createRegisterEnergySourceFormSchema(),
    'add-energy-member': () => createAddEnergyMemberFormSchema(),
    'change-energy-optimization': () =>
      createChangeEnergyOptimizationFormSchema(),
    'whitelist-energy-settlement': () =>
      createWhitelistEnergySettlementFormSchema(),
  };

/** Built once per type: the factories return a new schema on every call. */
const builtProposalFormSchemas = new Map<ProposalDraftTypeKey, z.ZodTypeAny>();

/** The create form's schema for a proposal type (runtime-built ones with English messages and no page context). */
export function proposalFormSchema(type: ProposalDraftTypeKey): z.ZodTypeAny {
  let schema = builtProposalFormSchemas.get(type);
  if (!schema) {
    schema = PROPOSAL_FORM_SCHEMAS[type]();
    builtProposalFormSchemas.set(type, schema);
  }
  return schema;
}

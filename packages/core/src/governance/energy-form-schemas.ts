import { z } from 'zod';
import { percentageStringToBigInt } from '../common/percentage';
import {
  ENERGY_BASE_PURPOSES,
  ENERGY_MAX_MEMBER_METER_COUNT,
} from '../energy/client/contracts';
import { createAgreementFiles, schemaCreateAgreementForm } from './validation';

/**
 * The schemas of the six Hypha Energy create forms. Each is built from a translator, because
 * the forms show their validation messages in the person's language, and two of them from the
 * space's member addresses. Both are optional: without a translator the messages are the
 * English ones, and without the member addresses the "must be a member of this space" check is
 * skipped (the server checks a draft where no page is open).
 *
 * This file has no React and no server imports, so the app's forms and the server share it.
 */

/** A translator bound to the `Energy` messages: `t('validation.wholeMeters')`. */
export type EnergyFormTranslate = (
  key: string,
  values?: Record<string, string | number>,
) => string;

/** The English `Energy` messages the form schemas use (as in the `en` dictionary). */
export const ENERGY_FORM_ENGLISH_MESSAGES: Readonly<Record<string, string>> = {
  'validation.selectMemberOrSpace': 'Select a member or space',
  'validation.percentageRange': 'Enter a percentage between 0 and 100',
  'validation.distinctPriorities':
    'Each priority must be a different objective',
  'validation.selectSocialMode': 'Select a social allocation mode',
  'validation.wholeKwhPerInterval': 'Enter a whole number of kWh per interval',
  'validation.addTargetWallet': 'Add at least one target wallet',
  'validation.targetWalletsTotal100': 'Target wallet shares must total 100%',
  'validation.settlementWindowRequired': 'Settlement window is required',
  'validation.creditPolicyRequired': 'Credit policy is required',
  'validation.debtPolicyRequired': 'Debt policy is required',
  'validation.effectiveDateRequired': 'Effective date is required',
  'validation.basePriceRequired': 'Base price is required',
  'validation.invalidSettlementAddress': 'Invalid settlement address',
  'validation.invalidAddress': 'Invalid address',
  'validation.invalidAdminAddress': 'Invalid admin address',
  'validation.mustBeInteger': 'Must be an integer',
  'validation.wholeMeters': 'Enter a whole number of meters',
  'validation.tooManyMeters': 'A member can have at most {max} meters',
  'validation.sourceNameRequired': 'Source name is required',
  'validation.priceGreaterThanZero':
    'Enter a price greater than 0 (max 2 decimals, e.g. 0.11)',
  'validation.addOwner': 'Add at least one owner',
  'validation.ownershipTotal100': 'Ownership shares must total 100%',
  'validation.atLeastOneSource': 'At least one source is required',
  'validation.ownerMustBeMember':
    'This owner must also be added as a member (meter count 0 is fine) or they will not receive revenue.',
  'validation.mustBeSpaceMember':
    'Only members of this space can be added to the energy community.',
};

/**
 * A translator over a flat table of English messages: `{name}` placeholders are filled from
 * `values`, and a key the table does not have is returned as it is.
 */
export function createEnglishFormTranslate(
  messages: Readonly<Record<string, string>>,
): (key: string, values?: Record<string, string | number>) => string {
  return (key, values) => {
    const template = messages[key];
    if (template === undefined) return key;
    if (!values) return template;
    return template.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
      name in values ? String(values[name]) : placeholder,
    );
  };
}

/** The translator the energy form schemas use when the caller gives none: plain English. */
export const energyFormEnglishTranslate: EnergyFormTranslate =
  createEnglishFormTranslate(ENERGY_FORM_ENGLISH_MESSAGES);

// ─────────────────────────────────────────────────────────────────────────
//  Shared pieces
// ─────────────────────────────────────────────────────────────────────────

const ADDRESS_RE = /^0x[a-fA-F0-9]{40}$/;

export const createPercentageStringSchema = (
  t: EnergyFormTranslate = energyFormEnglishTranslate,
) =>
  z
    .string()
    .trim()
    .refine((value) => {
      try {
        percentageStringToBigInt(value);
        return true;
      } catch {
        return false;
      }
    }, t('validation.percentageRange'));

export const createEnergyOptimizationSchema = (
  t: EnergyFormTranslate = energyFormEnglishTranslate,
) => {
  const percentageString = createPercentageStringSchema(t);
  const memberPercentRow = z.object({
    recipient: z
      .string()
      .trim()
      .regex(ADDRESS_RE, t('validation.selectMemberOrSpace')),
    percentage: percentageString,
  });
  const purposeEnum = z.enum(ENERGY_BASE_PURPOSES);

  return z
    .object({
      purpose1: purposeEnum,
      purpose2: purposeEnum,
      purpose3: purposeEnum,
      socialEnabled: z.boolean().optional(),
      socialMode: z.enum(['FIXED', 'VARIABLE']).optional(),
      socialFixedKwh: z.string().trim().optional(),
      socialVariablePercent: z.string().trim().optional(),
      socialWallets: z.array(memberPercentRow).optional(),
    })
    .superRefine((value, ctx) => {
      if (
        new Set([value.purpose1, value.purpose2, value.purpose3]).size !== 3
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['purpose3'],
          message: t('validation.distinctPriorities'),
        });
      }

      if (!value.socialEnabled) return;

      if (!value.socialMode) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['socialMode'],
          message: t('validation.selectSocialMode'),
        });
      }

      if (value.socialMode === 'FIXED') {
        if (!value.socialFixedKwh || !/^\d+$/.test(value.socialFixedKwh)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['socialFixedKwh'],
            message: t('validation.wholeKwhPerInterval'),
          });
        }
      }

      if (value.socialMode === 'VARIABLE') {
        let ok = false;
        try {
          percentageStringToBigInt(value.socialVariablePercent ?? '');
          ok = true;
        } catch {
          ok = false;
        }
        if (!ok) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['socialVariablePercent'],
            message: t('validation.percentageRange'),
          });
        }
      }

      const wallets = value.socialWallets ?? [];
      if (wallets.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['socialWallets'],
          message: t('validation.addTargetWallet'),
        });
        return;
      }

      let totalBps = 0n;
      let valid = true;
      for (const wallet of wallets) {
        try {
          totalBps += percentageStringToBigInt(wallet.percentage);
        } catch {
          valid = false;
        }
      }
      if (valid && totalBps !== 10000n) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['socialWallets'],
          message: t('validation.targetWalletsTotal100'),
        });
      }
    });
};

const createOptionalAddressField = (t: (key: string) => string) =>
  z
    .string()
    .trim()
    .optional()
    .refine(
      (value) => !value || ADDRESS_RE.test(value),
      t('validation.invalidAddress'),
    );

const createOptionalPercentField = (t: (key: string) => string) =>
  z
    .string()
    .trim()
    .optional()
    .refine((value) => {
      if (!value) return true;
      try {
        percentageStringToBigInt(value);
        return true;
      } catch {
        return false;
      }
    }, t('validation.percentageRange'));

const createOptionalUintField = (t: (key: string) => string) =>
  z
    .string()
    .trim()
    .optional()
    .refine(
      (value) => !value || /^\d+$/.test(value),
      t('validation.mustBeInteger'),
    );

/**
 * A price as a person types it: `.` or `,` as the decimal separator and up to two decimals
 * (`0,11` or `0.11`). The form turns it into on-chain integer units when it submits.
 */
const PRICE_RE = /^\d+(?:[.,]\d{1,2})?$/;

/**
 * An address that must be one of the space's members or spaces. Without the set of addresses
 * (no page open) only the address format is checked.
 */
const spaceMemberRecipientSchema = (
  t: (key: string) => string,
  spaceMemberAddresses: ReadonlySet<string> | undefined,
) =>
  z
    .string()
    .trim()
    .regex(ADDRESS_RE, t('validation.selectMemberOrSpace'))
    .refine(
      (value) =>
        !spaceMemberAddresses || spaceMemberAddresses.has(value.toLowerCase()),
      t('validation.mustBeSpaceMember'),
    );

// ─────────────────────────────────────────────────────────────────────────
//  Enable Energy Community
// ─────────────────────────────────────────────────────────────────────────

/**
 * The Enable Energy Community form. `spaceMemberAddresses` are the lowercased addresses of the
 * space's members and spaces; when given, each energy member must be one of them.
 */
export const createEnableEnergyCommunityFormSchema = (
  t: (key: string) => string = energyFormEnglishTranslate,
  spaceMemberAddresses?: ReadonlySet<string>,
) => {
  const percentageString = createPercentageStringSchema(t);
  const memberRowSchema = z.object({
    recipient: spaceMemberRecipientSchema(t, spaceMemberAddresses),
    meterCount: z
      .string()
      .trim()
      .refine((value) => /^\d+$/.test(value), t('validation.wholeMeters')),
  });
  const ownerRowSchema = z.object({
    recipient: z
      .string()
      .trim()
      .regex(ADDRESS_RE, t('validation.selectMemberOrSpace')),
    percentage: percentageString,
  });
  const sourceSchema = z
    .object({
      name: z.string().trim().min(1, t('validation.sourceNameRequired')),
      sourceType: z.enum(['SOLAR', 'BATTERY']),
      basePricePerKwh: z
        .string()
        .trim()
        .min(1, t('validation.basePriceRequired'))
        .refine(
          (value) =>
            PRICE_RE.test(value) && Number(value.replace(',', '.')) > 0,
          t('validation.priceGreaterThanZero'),
        ),
      owners: z.array(ownerRowSchema).min(1, t('validation.addOwner')),
      tokenName: z.string().trim().optional(),
      tokenSymbol: z.string().trim().optional(),
    })
    .superRefine((value, ctx) => {
      let totalBps = 0n;
      let valid = true;
      for (const owner of value.owners) {
        try {
          totalBps += percentageStringToBigInt(owner.percentage);
        } catch {
          valid = false;
        }
      }
      if (valid && value.owners.length > 0 && totalBps !== 10000n) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['owners'],
          message: t('validation.ownershipTotal100'),
        });
      }
    });

  return schemaCreateAgreementForm.extend(createAgreementFiles).extend({
    energyOptimization: createEnergyOptimizationSchema(t),
    energyCommunityActivation: z
      .object({
        admin: z
          .string()
          .trim()
          .regex(ADDRESS_RE, t('validation.invalidAdminAddress')),
        stablecoin: createOptionalAddressField(t),
        gridOperator: createOptionalAddressField(t),
        communityAddress: createOptionalAddressField(t),
        aggregatorAddress: createOptionalAddressField(t),
        communityFeePercent: createOptionalPercentField(t),
        aggregatorFeePercent: createOptionalPercentField(t),
        exportDeviceId: createOptionalUintField(t),
        energyTokenName: z.string().trim().optional(),
        energyTokenSymbol: z.string().trim().optional(),
        members: z.array(memberRowSchema).optional(),
        sources: z.array(sourceSchema).min(1, t('validation.atLeastOneSource')),
      })
      .superRefine((value, ctx) => {
        const memberAddresses = new Set(
          (value.members ?? []).map((member) =>
            member.recipient.trim().toLowerCase(),
          ),
        );

        value.sources.forEach((source, sourceIndex) => {
          source.owners.forEach((owner, ownerIndex) => {
            const address = owner.recipient.trim().toLowerCase();
            if (!address || memberAddresses.has(address)) return;
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['sources', sourceIndex, 'owners', ownerIndex, 'recipient'],
              message: t('validation.ownerMustBeMember'),
            });
          });
        });
      }),
  });
};

// ─────────────────────────────────────────────────────────────────────────
//  Energy Sharing
// ─────────────────────────────────────────────────────────────────────────

export const createEnergySharingFormSchema = (
  t: (key: string) => string = energyFormEnglishTranslate,
) =>
  schemaCreateAgreementForm.extend(createAgreementFiles).extend({
    energySharing: z.object({
      settlementWindow: z
        .string()
        .trim()
        .min(1, t('validation.settlementWindowRequired')),
      creditPolicy: z
        .string()
        .trim()
        .min(1, t('validation.creditPolicyRequired')),
      debtPolicy: z.string().trim().min(1, t('validation.debtPolicyRequired')),
      effectiveFrom: z
        .string()
        .trim()
        .min(1, t('validation.effectiveDateRequired')),
    }),
  });

// ─────────────────────────────────────────────────────────────────────────
//  Register Energy Source
// ─────────────────────────────────────────────────────────────────────────

const createEnergySourceSchema = (t: (key: string) => string) => {
  const percentageString = createPercentageStringSchema(t);
  const ownerRowSchema = z.object({
    recipient: z
      .string()
      .trim()
      .regex(ADDRESS_RE, t('validation.selectMemberOrSpace')),
    percentage: percentageString,
  });

  return z
    .object({
      name: z.string().trim().min(1, t('validation.sourceNameRequired')),
      sourceType: z.enum(['SOLAR', 'BATTERY']),
      owners: z.array(ownerRowSchema).min(1, t('validation.addOwner')),
      tokenName: z.string().trim().optional(),
      tokenSymbol: z.string().trim().optional(),
    })
    .superRefine((value, ctx) => {
      let totalBps = 0n;
      let valid = true;
      for (const owner of value.owners) {
        try {
          totalBps += percentageStringToBigInt(owner.percentage);
        } catch {
          valid = false;
        }
      }
      if (valid && value.owners.length > 0 && totalBps !== 10000n) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['owners'],
          message: t('validation.ownershipTotal100'),
        });
      }
    });
};

export const createRegisterEnergySourceFormSchema = (
  t: (key: string) => string = energyFormEnglishTranslate,
) =>
  schemaCreateAgreementForm.extend(createAgreementFiles).extend({
    energySource: createEnergySourceSchema(t),
  });

// ─────────────────────────────────────────────────────────────────────────
//  Add Energy Member
// ─────────────────────────────────────────────────────────────────────────

/**
 * The Add Energy Member form. `spaceMemberAddresses` are the lowercased addresses of the
 * space's members and spaces; when given, the new energy member must be one of them.
 */
export const createAddEnergyMemberFormSchema = (
  t: EnergyFormTranslate = energyFormEnglishTranslate,
  spaceMemberAddresses?: ReadonlySet<string>,
) =>
  schemaCreateAgreementForm.extend(createAgreementFiles).extend({
    energyMember: z.object({
      recipient: z
        .string()
        .trim()
        .regex(ADDRESS_RE, t('validation.selectMemberOrSpace'))
        .refine(
          (value) =>
            !spaceMemberAddresses ||
            spaceMemberAddresses.has(value.toLowerCase()),
          t('validation.mustBeSpaceMember'),
        ),
      meterCount: z
        .string()
        .trim()
        .refine((value) => /^\d+$/.test(value), t('validation.wholeMeters'))
        .refine(
          (value) => Number(value) <= ENERGY_MAX_MEMBER_METER_COUNT,
          t('validation.tooManyMeters', {
            max: ENERGY_MAX_MEMBER_METER_COUNT,
          }),
        ),
    }),
  });

// ─────────────────────────────────────────────────────────────────────────
//  Change Energy Optimization
// ─────────────────────────────────────────────────────────────────────────

export const createChangeEnergyOptimizationFormSchema = (
  t: EnergyFormTranslate = energyFormEnglishTranslate,
) =>
  schemaCreateAgreementForm.extend(createAgreementFiles).extend({
    energyOptimization: createEnergyOptimizationSchema(t),
  });

// ─────────────────────────────────────────────────────────────────────────
//  Whitelist Energy Settlement
// ─────────────────────────────────────────────────────────────────────────

export const createWhitelistEnergySettlementFormSchema = (
  t: (key: string) => string = energyFormEnglishTranslate,
) =>
  schemaCreateAgreementForm.extend(createAgreementFiles).extend({
    energySettlementWhitelist: z.object({
      account: z
        .string()
        .trim()
        .regex(/^0x[a-fA-F0-9]{40}$/, t('validation.invalidSettlementAddress')),
      whitelisted: z.boolean(),
    }),
  });

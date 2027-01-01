import { z } from 'zod';
import {
  CORE_CONTRIBUTOR_COMPENSATION_PERIODS,
  CORE_CONTRIBUTOR_DURATION_UNITS,
  CORE_CONTRIBUTOR_DURATION_VALUE_MAX,
  CORE_CONTRIBUTOR_FREQUENCIES,
  CORE_CONTRIBUTOR_RESPONSIBILITY_LIMIT,
  CORE_CONTRIBUTOR_RESPONSIBILITY_MAX,
  CORE_CONTRIBUTOR_ROLE_TITLE_LIMIT,
  CORE_CONTRIBUTOR_TIME_COMMITMENT_PERCENT_MAX,
  CORE_CONTRIBUTOR_TIME_COMMITMENT_PERCENT_MIN,
} from './constants';

const ETH_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;

const POSITIVE_FINITE_DECIMAL = /^(?:\d+|\d*\.\d+)$/;

function isPositiveFiniteDecimal(value: string): boolean {
  const trimmed = value.trim();
  if (!POSITIVE_FINITE_DECIMAL.test(trimmed)) return false;
  const n = Number(trimmed);
  return Number.isFinite(n) && n > 0;
}

const schemaPayoutRow = z.object({
  amount: z.preprocess(
    (val) => (val === undefined || val === null ? '' : String(val)),
    z
      .string()
      .min(1, { message: 'Please enter an amount.' })
      .refine((value) => isPositiveFiniteDecimal(value), {
        message: 'Amount must be greater than 0',
      }),
  ),
  token: z.preprocess(
    (val) => (val === undefined || val === null ? '' : String(val).trim()),
    z.string().min(1, { message: 'Please select a token' }),
  ),
});

function isBlankPayoutRow(row: unknown): boolean {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return false;
  const { amount, token } = row as { amount?: unknown; token?: unknown };
  return !String(amount ?? '').trim() && !String(token ?? '').trim();
}

/**
 * Expected compensation is optional. A blank row (the form's starter row) is
 * dropped, so the role can be saved with none; a half-filled row is still
 * rejected, at its own index.
 */
export const schemaCoreContributorPayouts = z
  .array(
    z.preprocess(
      (row) => (isBlankPayoutRow(row) ? undefined : row),
      schemaPayoutRow.optional(),
    ),
  )
  .optional()
  .transform((rows) => (rows ?? []).flatMap((row) => (row ? [row] : [])));

/**
 * The compensation period is optional: blank reads as not given. A value that
 * is given has to be one of the known periods.
 */
export const schemaCoreContributorCompensationPeriod = z.preprocess(
  (value) => (value === null || value === '' ? undefined : value),
  z
    .enum(CORE_CONTRIBUTOR_COMPENSATION_PERIODS, {
      errorMap: () => ({
        message: 'Please choose the period this compensation covers.',
      }),
    })
    .optional(),
);

const schemaResponsibilityRow = z.object({
  text: z.preprocess(
    (val) => (val === undefined || val === null ? '' : String(val)),
    z
      .string()
      .trim()
      .min(1, { message: 'Please add a responsibility.' })
      .max(CORE_CONTRIBUTOR_RESPONSIBILITY_LIMIT, {
        message: `Each responsibility must be ${CORE_CONTRIBUTOR_RESPONSIBILITY_LIMIT} characters or fewer.`,
      }),
  ),
});

const PLAIN_DECIMAL = /^-?\d+(?:\.\d+)?$/;

/**
 * A form input arrives as text. Blank reads as missing; anything that is not
 * a plain decimal number (letters, `1e2`, `0x10`) reads as not a number, so it
 * is never coerced into a valid percent.
 */
function timeCommitmentPercentInput(value: unknown): unknown {
  if (value === null || value === undefined) return undefined;
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return PLAIN_DECIMAL.test(trimmed) ? Number(trimmed) : Number.NaN;
}

/** Share of full time a role takes: a whole percent from 1 to 100. */
export const schemaCoreContributorTimeCommitmentPercent = z.preprocess(
  timeCommitmentPercentInput,
  z
    .number({
      required_error: 'Please enter a time commitment.',
      invalid_type_error: 'Time commitment must be a number.',
    })
    .int({ message: 'Time commitment must be a whole number.' })
    .min(CORE_CONTRIBUTOR_TIME_COMMITMENT_PERCENT_MIN, {
      message: `Time commitment must be at least ${CORE_CONTRIBUTOR_TIME_COMMITMENT_PERCENT_MIN}%.`,
    })
    .max(CORE_CONTRIBUTOR_TIME_COMMITMENT_PERCENT_MAX, {
      message: `Time commitment must be ${CORE_CONTRIBUTOR_TIME_COMMITMENT_PERCENT_MAX}% or less.`,
    }),
);

export const schemaCoreContributorRole = z.object({
  recipient: z
    .string()
    .min(1, { message: 'Please add the member who will hold this role' })
    .regex(ETH_ADDRESS_REGEX, { message: 'Invalid Ethereum address' }),
  roleTitle: z
    .string()
    .trim()
    .min(1, { message: 'Please name the role.' })
    .max(CORE_CONTRIBUTOR_ROLE_TITLE_LIMIT, {
      message: `Role title must be ${CORE_CONTRIBUTOR_ROLE_TITLE_LIMIT} characters or fewer.`,
    }),
  durationValue: z.coerce
    .number({ invalid_type_error: 'Please enter a duration.' })
    .int({ message: 'Duration must be a whole number.' })
    .min(1, { message: 'Duration must be at least 1.' })
    .max(CORE_CONTRIBUTOR_DURATION_VALUE_MAX, {
      message: `Duration must be ${CORE_CONTRIBUTOR_DURATION_VALUE_MAX} or fewer.`,
    }),
  durationUnit: z.enum(CORE_CONTRIBUTOR_DURATION_UNITS, {
    errorMap: () => ({ message: 'Please choose a duration unit.' }),
  }),
  timeCommitmentPercent: schemaCoreContributorTimeCommitmentPercent,
  frequency: z.enum(CORE_CONTRIBUTOR_FREQUENCIES).optional(),
  compensationPeriod: schemaCoreContributorCompensationPeriod,
  payouts: schemaCoreContributorPayouts,
  responsibilities: z
    .array(schemaResponsibilityRow)
    .min(1, { message: 'Add at least one responsibility.' })
    .max(CORE_CONTRIBUTOR_RESPONSIBILITY_MAX, {
      message: `You can list up to ${CORE_CONTRIBUTOR_RESPONSIBILITY_MAX} responsibilities.`,
    }),
});

export const schemaCreateCoreContributorRole = schemaCoreContributorRole.extend(
  {
    spaceId: z.number().int().positive(),
    documentId: z.number().int().positive(),
    creatorPersonId: z.number().int().positive().optional(),
  },
);

export type CreateCoreContributorRoleInput = z.infer<
  typeof schemaCreateCoreContributorRole
>;

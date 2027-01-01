export const CORE_CONTRIBUTOR_STATUSES = [
  'proposed',
  'active',
  'rejected',
  'expired',
] as const;

export type CoreContributorStatus = (typeof CORE_CONTRIBUTOR_STATUSES)[number];

export const CORE_CONTRIBUTOR_DURATION_UNITS = [
  'days',
  'weeks',
  'months',
  'years',
] as const;

export type CoreContributorDurationUnit =
  (typeof CORE_CONTRIBUTOR_DURATION_UNITS)[number];

export const CORE_CONTRIBUTOR_FREQUENCIES = [
  'weekly',
  'monthly',
  'quarterly',
  'annually',
  'one_time',
] as const;

export type CoreContributorFrequency =
  (typeof CORE_CONTRIBUTOR_FREQUENCIES)[number];

export const CORE_CONTRIBUTOR_COMPENSATION_PERIODS = [
  'week',
  'month',
  'quarter',
  'year',
  'one_time',
] as const;

export type CoreContributorCompensationPeriod =
  (typeof CORE_CONTRIBUTOR_COMPENSATION_PERIODS)[number];

/** Canonical `documents.label` for Core Contributor proposals in Agreements. */
export const CORE_CONTRIBUTOR_DOCUMENT_LABEL = 'Core Contributor' as const;

export const CORE_CONTRIBUTOR_ROLE_TITLE_LIMIT = 80;
export const CORE_CONTRIBUTOR_RESPONSIBILITY_LIMIT = 400;
export const CORE_CONTRIBUTOR_RESPONSIBILITY_MAX = 20;
export const CORE_CONTRIBUTOR_DURATION_VALUE_MAX = 120;
/** Time commitment is a whole percent of full time, from 1 to 100. */
export const CORE_CONTRIBUTOR_TIME_COMMITMENT_PERCENT_MIN = 1;
export const CORE_CONTRIBUTOR_TIME_COMMITMENT_PERCENT_MAX = 100;

export const CORE_CONTRIBUTOR_PROPOSAL_STATUS_SYNC_SOURCE =
  'core-contributor-proposal-status-sync';

export function isCoreContributorStatus(
  value: unknown,
): value is CoreContributorStatus {
  return (
    typeof value === 'string' &&
    (CORE_CONTRIBUTOR_STATUSES as readonly string[]).includes(value)
  );
}

export function isCoreContributorDurationUnit(
  value: unknown,
): value is CoreContributorDurationUnit {
  return (
    typeof value === 'string' &&
    (CORE_CONTRIBUTOR_DURATION_UNITS as readonly string[]).includes(value)
  );
}

export function isCoreContributorFrequency(
  value: unknown,
): value is CoreContributorFrequency {
  return (
    typeof value === 'string' &&
    (CORE_CONTRIBUTOR_FREQUENCIES as readonly string[]).includes(value)
  );
}

export function isCoreContributorCompensationPeriod(
  value: unknown,
): value is CoreContributorCompensationPeriod {
  return (
    typeof value === 'string' &&
    (CORE_CONTRIBUTOR_COMPENSATION_PERIODS as readonly string[]).includes(value)
  );
}

export function isCoreContributorTimeCommitmentPercent(
  value: unknown,
): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= CORE_CONTRIBUTOR_TIME_COMMITMENT_PERCENT_MIN &&
    value <= CORE_CONTRIBUTOR_TIME_COMMITMENT_PERCENT_MAX
  );
}

/**
 * Persist a frequency when the form no longer collects How often. A role with
 * no compensation period stores the default a reader falls back to (monthly):
 * the column is required and is not shown anywhere.
 */
export function frequencyFromCompensationPeriod(
  period: CoreContributorCompensationPeriod | null | undefined,
): CoreContributorFrequency {
  if (period === 'week') return 'weekly';
  if (period === 'quarter') return 'quarterly';
  if (period === 'year') return 'annually';
  if (period === 'one_time') return 'one_time';
  return 'monthly';
}

export function addDuration(
  start: Date,
  value: number,
  unit: CoreContributorDurationUnit,
): Date {
  const end = new Date(start.getTime());
  if (unit === 'days') {
    end.setUTCDate(end.getUTCDate() + value);
  } else if (unit === 'weeks') {
    end.setUTCDate(end.getUTCDate() + value * 7);
  } else if (unit === 'months') {
    end.setUTCMonth(end.getUTCMonth() + value);
  } else {
    end.setUTCFullYear(end.getUTCFullYear() + value);
  }
  return end;
}

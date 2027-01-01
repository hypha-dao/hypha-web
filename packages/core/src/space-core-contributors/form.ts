import { isCoreContributorTimeCommitmentPercent } from './constants';
import type { CoreContributorRecord } from './types';

export type CoreContributorTokenCatalogueItem = {
  address?: string | null;
  symbol?: string | null;
};

/**
 * Show the catalogue symbol for a stored payout token address. Unknown
 * addresses stay a shortened 0x form; already-human labels are kept.
 */
export function displayCoreContributorToken(
  token: string,
  catalogue: readonly CoreContributorTokenCatalogueItem[],
): string {
  const trimmed = token.trim();
  if (!trimmed) return trimmed;
  const match = catalogue.find(
    (item) =>
      typeof item.address === 'string' &&
      item.address.toLowerCase() === trimmed.toLowerCase(),
  );
  const symbol = match?.symbol?.trim();
  if (symbol) return symbol;
  if (/^0x[a-fA-F0-9]{40}$/.test(trimmed)) {
    return `${trimmed.slice(0, 6)}…${trimmed.slice(-4)}`;
  }
  return trimmed;
}

export type CoreContributorFormPayout = { amount: string; token: string };
export type CoreContributorFormResponsibility = { text: string };

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

/**
 * Payouts from the form, catalog, or a JSON string. A string that is not a
 * JSON array is rejected so the form does not hydrate garbage.
 */
export function parseCoreContributorPayouts(
  value: unknown,
): CoreContributorFormPayout[] | undefined {
  let parsed = value;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return undefined;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return undefined;
    }
  }
  if (!Array.isArray(parsed)) return undefined;
  const rows = parsed.flatMap((item) => {
    const row = asRecord(item);
    if (!row) return [];
    const amount = String(row.amount ?? '').trim();
    const token = String(row.token ?? '').trim();
    if (!amount || !token) return [];
    return [{ amount, token }];
  });
  return rows.length > 0 ? rows : undefined;
}

export function normalizeCoreContributorResponsibilities(
  value: unknown,
): CoreContributorFormResponsibility[] | undefined {
  if (Array.isArray(value)) {
    const rows = value.map((item) => {
      if (typeof item === 'string') return { text: item };
      const row = asRecord(item);
      if (row && 'text' in row) return { text: String(row.text ?? '') };
      return { text: String(item) };
    });
    return rows;
  }
  if (typeof value === 'string' && value.trim()) {
    return value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((text) => ({ text }));
  }
  return undefined;
}

/**
 * A time commitment from the catalog or a stored role: a whole percent from
 * 1 to 100, given as a number or as its digits. Anything else is dropped, so
 * the form field stays empty for the member to fill in.
 */
export function parseCoreContributorTimeCommitmentPercent(
  value: unknown,
): number | undefined {
  const parsed =
    typeof value === 'string' && /^\d+$/.test(value.trim())
      ? Number(value.trim())
      : value;
  return isCoreContributorTimeCommitmentPercent(parsed) ? parsed : undefined;
}

/**
 * A role saved before time commitment existed has none: the key is left out,
 * so a resubmit keeps that form field empty instead of filling in a value.
 * The same goes for a role with no compensation period or no expected
 * compensation.
 */
export function coreContributorFormFromRecord(
  role: CoreContributorRecord,
): Record<string, unknown> {
  const timeCommitmentPercent = parseCoreContributorTimeCommitmentPercent(
    role.timeCommitmentPercent,
  );
  return {
    recipient: role.person.address ?? '',
    roleTitle: role.roleTitle,
    durationValue: role.durationValue,
    durationUnit: role.durationUnit,
    ...(timeCommitmentPercent !== undefined ? { timeCommitmentPercent } : {}),
    ...(role.compensationPeriod
      ? { compensationPeriod: role.compensationPeriod }
      : {}),
    ...(role.payouts.length > 0 ? { payouts: role.payouts } : {}),
    responsibilities: role.responsibilities.map((text) => ({ text })),
  };
}

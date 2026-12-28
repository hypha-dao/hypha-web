import type { CoreContributorRecord } from './types';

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

export function coreContributorFormFromRecord(
  role: CoreContributorRecord,
): Record<string, unknown> {
  return {
    recipient: role.person.address ?? '',
    roleTitle: role.roleTitle,
    durationValue: role.durationValue,
    durationUnit: role.durationUnit,
    frequency: role.frequency,
    compensationPeriod: role.compensationPeriod,
    payouts: role.payouts,
    responsibilities: role.responsibilities.map((text) => ({ text })),
  };
}

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  buildCustomerValidations,
  buildRailStatuses,
  type BankingProviderState,
} from '../providers/bridge/banking-provider-state';

/**
 * Bridge removed the top-level `capabilities`, `requirements_due`, `future_requirements_due` and
 * `rejection_reasons` from the customer (sandbox still returns them, marked deprecated). Banking
 * status must come from `endorsements` only, so these tests feed a customer whose removed fields
 * say the opposite of its endorsements and check they change nothing.
 */
const REMOVED_FIELDS = {
  capabilities: { payin_crypto: 'active', payout_crypto: 'active' },
  requirements_due: ['id_verification', 'proof_of_address'],
  future_requirements_due: ['source_of_funds_questionnaire'],
  rejection_reasons: [{ reason: 'unverifiable_documents' }],
};

function stateWith(
  extra: Record<string, unknown>,
  endorsements: { name: string; status: string }[],
): BankingProviderState {
  return {
    customer: {
      id: 'cust_1',
      type: 'business',
      status: 'active',
      has_accepted_terms_of_service: true,
      endorsements,
      ...extra,
    } as never,
    virtualAccountKeys: new Set(),
    virtualAccountPairs: new Set(),
    liquidationAddressPairs: new Set(),
  };
}

const customer = { id: 1, requestedRails: ['usd', 'eur'] } as never;

function operational(state: BankingProviderState) {
  return buildRailStatuses({ customer, state }).map((rail) => [
    rail.railKey,
    rail.operationalStatus,
    rail.endorsementStatus,
  ]);
}

describe('banking status derives from endorsements only', () => {
  const endorsements = [
    { name: 'base', status: 'approved' },
    { name: 'sepa', status: 'incomplete' },
  ];

  it('rail statuses ignore the removed top-level fields', () => {
    const without = operational(stateWith({}, endorsements));
    const withRemoved = operational(stateWith(REMOVED_FIELDS, endorsements));

    expect(withRemoved).toEqual(without);
    expect(without).toContainEqual(['usd', 'approved', 'approved']);
    expect(without).toContainEqual(['eur', 'pending', 'incomplete']);
  });

  it('removed fields saying "rejected" or "active" do not override the endorsement', () => {
    const rails = buildRailStatuses({
      customer,
      state: stateWith(
        {
          ...REMOVED_FIELDS,
          capabilities: { payin_crypto: 'rejected' },
        },
        [{ name: 'base', status: 'approved' }],
      ),
    });
    expect(rails.find((r) => r.railKey === 'usd')?.operationalStatus).toBe(
      'approved',
    );
  });

  it('verification state uses the customer status and terms flag only', () => {
    const { tos, kyc } = buildCustomerValidations({
      status: 'active',
      has_accepted_terms_of_service: true,
      ...REMOVED_FIELDS,
    } as never);
    expect(kyc.isComplete).toBe(true);
    expect(tos.isComplete).toBe(true);
  });

  it('banking code never reads the removed fields', () => {
    const root = join(__dirname, '..', '..');
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) {
          if (name !== '__tests__') walk(full);
        } else if (/\.(ts|tsx)$/.test(name)) {
          files.push(full);
        }
      }
    };
    walk(root);

    const offenders = files
      .filter((file) =>
        /\b(requirements_due|future_requirements_due|rejection_reasons|capabilities)\b/.test(
          readFileSync(file, 'utf8'),
        ),
      )
      .map((file) => relative(root, file));

    expect(offenders).toEqual([]);
  });
});

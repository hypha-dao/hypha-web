import type { BankVirtualAccountPublic } from '../banking/hooks/types';

/** Missing destination means USDC, same as Fund a Space. */
export function settlesInUsdc(instructions: Record<string, unknown>) {
  const destination = instructions.destination_currency;
  if (typeof destination !== 'string' || destination.trim() === '') return true;
  return destination.toLowerCase() === 'usdc';
}

function preferredRail(currency: 'eur' | 'usd') {
  return currency === 'eur' ? 'sepa' : 'ach';
}

function scoreAccount(
  account: BankVirtualAccountPublic,
  currency: 'eur' | 'usd',
) {
  const usdc = settlesInUsdc(account.depositInstructions) ? 2 : 0;
  const rail = account.paymentRail === preferredRail(currency) ? 1 : 0;
  return usdc + rail;
}

/**
 * One EUR (SEPA when present) and one USD (ACH when present) account.
 * Prefers USDC-settling virtual accounts.
 */
export function selectBuyHyphaBankAccounts(
  accounts: BankVirtualAccountPublic[],
): BankVirtualAccountPublic[] {
  const picked = new Map<'eur' | 'usd', BankVirtualAccountPublic>();

  for (const account of accounts) {
    const currency = account.currency.toLowerCase();
    if (currency !== 'eur' && currency !== 'usd') continue;
    const current = picked.get(currency);
    if (
      !current ||
      scoreAccount(account, currency) > scoreAccount(current, currency)
    ) {
      picked.set(currency, account);
    }
  }

  const ordered: BankVirtualAccountPublic[] = [];
  const eur = picked.get('eur');
  const usd = picked.get('usd');
  if (eur) ordered.push(eur);
  if (usd) ordered.push(usd);
  return ordered;
}

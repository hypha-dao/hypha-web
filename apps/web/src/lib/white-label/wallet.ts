import type { CreateAction } from './types';

/**
 * Wallet transfers on white-label hosts (#2904): send to an address, withdraw
 * to an address and pay the Space's treasury from the Wallet tab, each signed
 * by the visitor's own wallet. Off unless the host's client lists `wallet` in
 * its `createActions` (a host with login only; the Wallet tab itself is served
 * on such hosts only).
 *
 * `WHITE_LABEL_WALLET_ACTIONS=off` turns them off on every host at once,
 * whatever the clients say (a kill switch): the Wallet tab is then read-only
 * everywhere. Unset or any other value leaves each client's setting in charge.
 * Read at request time; the main app never reads it.
 */
export const WALLET_ACTIONS_KILL_ENV = 'WHITE_LABEL_WALLET_ACTIONS';

export function isWalletActionsKilled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env[WALLET_ACTIONS_KILL_ENV]?.trim().toLowerCase() === 'off';
}

/**
 * The create actions a white-label request may use: the client's list, minus
 * `wallet` while its kill switch is set.
 */
export function withWalletKillSwitch(
  createActions: readonly CreateAction[],
  env: Record<string, string | undefined> = process.env,
): CreateAction[] {
  return isWalletActionsKilled(env)
    ? createActions.filter((action) => action !== 'wallet')
    : [...createActions];
}

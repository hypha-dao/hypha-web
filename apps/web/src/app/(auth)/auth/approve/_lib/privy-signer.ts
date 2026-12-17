'use client';

import * as React from 'react';
import { useSmartWallets } from '@privy-io/react-auth/smart-wallets';
import type { OperationSigner } from '@hypha-platform/core/client';

/**
 * The Privy smart wallet as an operation signer (#3010): sends the server's call as a user
 * operation (the sponsored path the Hypha app uses), returns the user operation hash as soon as the
 * bundler accepts it, then waits for the transaction that included it. Null until the wallet is
 * ready.
 */
export function usePrivySmartWalletSigner(): OperationSigner | null {
  const { client } = useSmartWallets();
  return React.useMemo(() => {
    if (!client) return null;
    return {
      kind: 'privy-smart-wallet',
      async send(call) {
        // The wallet is set up on Base, where the factory is; any other chain is not sent.
        const chainId = (client as { chain?: { id?: number } }).chain?.id;
        if (chainId !== undefined && chainId !== call.chainId)
          throw new Error('the wallet is on another chain');
        const hash = await client.sendUserOperation({
          calls: [{ to: call.to, data: call.data, value: BigInt(call.value) }],
        });
        return { kind: 'user_operation', hash };
      },
      async wait(handle) {
        if (handle.kind === 'transaction') return { txHash: handle.hash };
        const receipt = await client.waitForUserOperationReceipt({
          hash: handle.hash,
        });
        return { txHash: receipt.receipt.transactionHash };
      },
    } satisfies OperationSigner;
  }, [client]);
}

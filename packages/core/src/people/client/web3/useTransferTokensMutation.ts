'use client';

import useSWRMutation from 'swr/mutation';
import { useSmartWallets } from '@privy-io/react-auth/smart-wallets';
import { erc20Abi, parseUnits } from 'viem';
import {
  getTokenDecimals,
  ERC20_TOKEN_TRANSFER_ADDRESSES,
} from '@hypha-platform/core/client';
import { transferHelperAbi, transferHelperAddress } from '../../../generated';
import { CreateTransferInput } from '@hypha-platform/core/client';
import { createTransferAction } from '../../../transaction/server/actions';
import { assertSignerIsProfileWallet } from './signer-guard';

interface TransferTokensInput {
  recipient: string;
  payouts: {
    amount: string;
    token: string;
    memo?: string;
  }[];
  memo?: string;
}

interface UseTransferTokensProps {
  authToken?: string | null;
  /**
   * When given, a transfer is refused (`SignerMismatchError`) before anything
   * is built or signed unless the signing wallet's address equals
   * `profileAddress` (the signed-in person's wallet on their profile) and
   * both are known. Absent: no check (the main app).
   */
  signerGuard?: { profileAddress: string | null | undefined };
}

export const useTransferTokensMutation = ({
  authToken,
  signerGuard,
}: UseTransferTokensProps) => {
  const { client } = useSmartWallets();

  const {
    trigger: createTransferMutation,
    reset: resetCreateTransferMutation,
    isMutating: isCreatingTransfer,
    error: errorCreateTransferMutation,
    data: createdTransfer,
  } = useSWRMutation(
    authToken ? [authToken, 'createTransfer'] : null,
    async ([authToken], { arg }: { arg: CreateTransferInput }) =>
      createTransferAction(arg, { authToken }),
  );

  const {
    trigger: transferTokens,
    reset: resetTransferTokensMutation,
    isMutating: isTransferring,
    data: transferHashes,
    error: transferError,
  } = useSWRMutation(
    'transferTokens',
    async (_, { arg }: { arg: TransferTokensInput }) => {
      if (signerGuard) {
        assertSignerIsProfileWallet(
          client?.account?.address,
          signerGuard.profileAddress,
        );
      }
      if (!client) {
        throw new Error('Smart wallet client not available');
      }

      const transactionHashes = await Promise.all(
        arg.payouts.map(async (payout) => {
          const decimals = await getTokenDecimals(payout.token);
          const amount = parseUnits(payout.amount, decimals);
          let txHash: string;

          if (ERC20_TOKEN_TRANSFER_ADDRESSES.includes(payout.token)) {
            txHash = await client.writeContract({
              address: payout.token as `0x${string}`,
              abi: erc20Abi,
              functionName: 'transfer',
              args: [arg.recipient as `0x${string}`, amount],
            });
          } else {
            txHash = await client.writeContract({
              address: transferHelperAddress[8453],
              abi: transferHelperAbi,
              functionName: 'transferToken',
              args: [
                payout.token as `0x${string}`,
                arg.recipient as `0x${string}`,
                amount,
              ],
            });
          }

          return { token: payout.token, txHash };
        }),
      );

      if (arg.memo && authToken) {
        try {
          await Promise.all(
            transactionHashes.map(({ token, txHash }) =>
              createTransferMutation({
                transactionHash: txHash,
                memo: arg.memo!,
              }),
            ),
          );
        } catch (error) {
          console.error('Failed to create transfer records:', error);
        }
      }

      return transactionHashes;
    },
  );

  return {
    transferTokens,
    resetTransferTokensMutation,
    isTransferring,
    transferHashes,
    transferError,
    createTransfer: createTransferMutation,
    resetCreateTransferMutation,
    isCreatingTransfer,
    errorCreateTransferMutation,
    createdTransfer,
  };
};

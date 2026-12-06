import { describe, expect, it } from 'vitest';
import { TOKENS } from '@hypha-platform/core/client';
import { basePaymentQr } from '../components/space-wallet-model';
import { isBasePaymentQr, parseWalletPaymentQr } from '../payment-qr';

const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const EURC = '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42';
const HYPHA = '0x8b93862835C36e9689E9bb1Ab21De3982e266CD3';
const WETH = '0x4200000000000000000000000000000000000006';
const CBBTC = '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf';

describe('parseWalletPaymentQr', () => {
  it('reads a plain address', () => {
    expect(parseWalletPaymentQr(`  ${USDC}  `)).toEqual({ recipient: USDC });
    expect(parseWalletPaymentQr('not a code')).toBeNull();
  });

  it('reads the Base payment code this wallet shows', () => {
    const code = basePaymentQr({
      treasury: USDC,
      token: EURC,
      amount: '18.40',
    });
    expect(parseWalletPaymentQr(code ?? '')).toEqual({
      recipient: USDC,
      tokenAddress: EURC,
      amount: '18.4',
      chainId: 8453,
    });
    expect(
      TOKENS.find((token) => token.symbol === 'EURC')?.address.toLowerCase(),
    ).toBe(EURC.toLowerCase());
  });

  it('reads a HYPHA amount in 18 decimals and ignores another chain', () => {
    const code = `ethereum:${HYPHA}@8453/transfer?address=${USDC}&uint256=1000000000000000000`;
    const payment = parseWalletPaymentQr(code);
    expect(payment).toEqual({
      recipient: USDC,
      tokenAddress: HYPHA,
      amount: '1',
      chainId: 8453,
    });
    expect(payment && isBasePaymentQr(payment)).toBe(true);

    const mainnet = parseWalletPaymentQr(`ethereum:${USDC}@1`);
    expect(mainnet).toEqual({ recipient: USDC, chainId: 1 });
    expect(mainnet && isBasePaymentQr(mainnet)).toBe(false);
  });

  it('reads scientific amounts and known token decimals', () => {
    expect(
      parseWalletPaymentQr(
        `ethereum:${EURC}@8453/transfer?address=${USDC}&uint256=18.4e6`,
      ),
    ).toEqual({
      recipient: USDC,
      tokenAddress: EURC,
      amount: '18.4',
      chainId: 8453,
    });
    expect(
      parseWalletPaymentQr(
        `ethereum:${WETH}@8453/transfer?address=${USDC}&uint256=1e18`,
      )?.amount,
    ).toBe('1');
    expect(
      parseWalletPaymentQr(
        `ethereum:${CBBTC}@8453/transfer?address=${USDC}&uint256=100000000`,
      )?.amount,
    ).toBe('1');
  });

  it('rejects a native-value payment that is not an ERC-20 transfer', () => {
    expect(parseWalletPaymentQr(`ethereum:${USDC}@8453?value=1e18`)).toBeNull();
  });

  it('rejects an amount that would leave a previous draft in place', () => {
    expect(
      parseWalletPaymentQr(
        `ethereum:${EURC}@8453/transfer?address=${USDC}&uint256=0`,
      )?.amount,
    ).toBe('0');
    expect(
      parseWalletPaymentQr(
        `ethereum:${EURC}@8453/transfer?address=${USDC}&uint256=1.5e0`,
      ),
    ).toBeNull();
    expect(
      parseWalletPaymentQr(
        `ethereum:0x0000000000000000000000000000000000000001@8453/transfer?address=${USDC}&uint256=1`,
      ),
    ).toBeNull();
  });

  it('rejects a transfer code with no recipient', () => {
    expect(
      parseWalletPaymentQr(`ethereum:${EURC}@8453/transfer?uint256=1`),
    ).toBeNull();
    expect(
      parseWalletPaymentQr(`ethereum:${EURC}@8453/approve?address=${USDC}`),
    ).toBeNull();
  });
});

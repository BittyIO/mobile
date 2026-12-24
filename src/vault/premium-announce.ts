/**
 * Premium bought here reaches the owner's vaults on every other network as a premium pass, which
 * Bitty's server signs and relays (vault 1.3.2+). The server's cron finds every purchase within a
 * few minutes; telling it the moment one is sent brings the passes within a block or so instead.
 * Fire and forget: a call that fails only leaves the cron to do it.
 */
import {toFunctionSelector, type Address, type Hex} from 'viem';
import {apiUrl, type Network} from '@/core/chain';

const BUY_PREMIUM = toFunctionSelector('function buyPremium(address)');

/** Whether any of a write's calls buys premium (bought on its own, or riding with an operation). */
export const buysPremium = (calls: readonly Hex[]): boolean =>
  calls.some((d) => d.slice(0, 10).toLowerCase() === BUY_PREMIUM);

export function announcePremiumPurchase(network: Network, vault: Address, hash: Hex): void {
  fetch(apiUrl(`/api/vaults/premium-pass?vault=${vault}&tx=${hash}`, network), {method: 'POST'}).catch(() => {});
}

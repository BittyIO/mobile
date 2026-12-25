import type {Address, Hex} from 'viem';
import {apiFetch, apiUrl, type Network} from '@/core/chain';

/**
 * Bitty's own test dollars, called USDC and USDT in the app: only the server mints them, so their pools keep
 * the market's price and a trade can be tried at any time. A smart wallet may have some once a day (web
 * api/testnet/coins), activated or not: `owner` is how the server knows one that is not.
 */
export type TestCoins = {
  /** The server hands them out. Off, or a server older than the route: nothing is offered. */
  on: boolean;
  ok: boolean;
  reason?: string;
  /** When there are some again, unix seconds. */
  nextAt?: number;
  /** Dollars of each coin. */
  usd?: number;
};

const PATH = '/api/testnet/coins';

/** Where they are handed out. */
export const hasTestCoins = (network: Network): boolean => network === 'sepolia' || network === 'base-sepolia';

export async function testCoinsFor(network: Network, vault: Address, owner?: string | null): Promise<TestCoins> {
  const res = await apiFetch(apiUrl(`${PATH}?vault=${vault}${owner ? `&owner=${owner}` : ''}`, network));
  if (!res.ok) return {on: false, ok: false};
  return (await res.json()) as TestCoins;
}

/** Both coins, minted to `vault`. The answer comes once they are there: a few blocks. */
export async function getTestCoins(network: Network, vault: Address, owner?: string | null): Promise<{ok: boolean; reason?: string; nextAt?: number; hashes?: Hex[]}> {
  const res = await apiFetch(
    apiUrl(PATH, network),
    {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({vault, ...(owner ? {owner} : {})})},
    130_000,
  );
  // Behind a timeout or an error page the body is not JSON.
  return (await res.json().catch(() => null)) ?? {ok: false, reason: 'failed'};
}

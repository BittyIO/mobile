import type {Address, Hex} from 'viem';
import {apiFetch, apiUrl} from '@/core/chain';

/**
 * Bitty's own test dollars on Sepolia, tUSDC and tUSDT: only the server mints them, so their pools keep
 * the market's price and a trade can be tried at any time. A smart wallet may have some once a day (web
 * api/testnet/coins).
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

export async function testCoinsFor(vault: Address): Promise<TestCoins> {
  const res = await apiFetch(apiUrl(`${PATH}?vault=${vault}`, 'sepolia'));
  if (!res.ok) return {on: false, ok: false};
  return (await res.json()) as TestCoins;
}

/** Both coins, minted to `vault`. The answer comes once they are there: a few blocks. */
export async function getTestCoins(vault: Address): Promise<{ok: boolean; reason?: string; nextAt?: number; hashes?: Hex[]}> {
  const res = await apiFetch(
    apiUrl(PATH, 'sepolia'),
    {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({vault})},
    130_000,
  );
  // Behind a timeout or an error page the body is not JSON.
  return (await res.json().catch(() => null)) ?? {ok: false, reason: 'failed'};
}

/** Whole hours until `nextAt`, never less than one. */
export const hoursUntil = (nextAt: number, now = Date.now() / 1000): number => Math.max(1, Math.ceil((nextAt - now) / 3600));

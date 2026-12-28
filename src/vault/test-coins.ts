import type {Address, Hex} from 'viem';
import {apiFetch, apiUrl, type Network} from '@/core/chain';
import {displaySymbol} from '@/core/format';
import {getFlag, setFlag} from '@/core/prefs';

/**
 * Bitty's own test dollars, called USDC and USDT in the app: only the server mints them, so their pools keep
 * the market's price and a trade can be tried at any time. A smart wallet is given some once, on every testnet
 * at the same time (web api/testnet/coins), activated or not: `owner` is how the server knows one that is not.
 */
export type TestCoins = {
  /** The server hands them out. Off, or a server older than the route: nothing is offered. */
  on: boolean;
  ok: boolean;
  reason?: string;
  /** When there are some again for a wallet that has had none, unix seconds. */
  nextAt?: number;
  /** Dollars of each coin. */
  usd?: number;
};

const PATH = '/api/testnet/coins';

/** Where they are handed out. */
export const hasTestCoins = (network: Network): boolean => network === 'sepolia' || network === 'base-sepolia';

const hadKey = (network: Network, vault: string) => `testcoins.got:${network}:${vault.toLowerCase()}`;
/**
 * Whether `vault` has ever had some there, as far as this phone has seen: the Overview offers them until
 * then and never again, spent or not.
 */
export const hadTestCoins = (network: Network, vault: Address): boolean => getFlag(hadKey(network, vault));
export const rememberTestCoins = (network: Network, vault: Address): void => setFlag(hadKey(network, vault), true);

/** A testnet the Overview shows, and whether the wallet holds a USDC or USDT there; null while not read. */
export type TestCoinsAt = {network: Network; vault: Address; holds: boolean | null};
/** Where they are still to be offered: read, none held, and none ever had. */
export const wantsTestCoins = (at: TestCoinsAt[]): TestCoinsAt[] =>
  at.filter((a) => hasTestCoins(a.network) && a.holds === false && !hadTestCoins(a.network, a.vault));

type HeldRow = {symbol: string; network?: Network; wallet?: number; free?: number | null};
/**
 * Whether the wallet `wallet` has a free USDC or USDT on `network`, by Home's `rows` of all its accounts; null while
 * that is not read (`read` false). Not what is in Earn: saved rows can still count a deposit of the testnets'
 * earlier USDC. Coins had and all put in Earn are the server's to know: it gives a wallet some once.
 */
export function coinsAt(rows: HeldRow[], network: Network, wallet: number, read: boolean): boolean | null {
  const dollars = rows.filter((r) => r.network === network && r.wallet === wallet && ['USDC', 'USDT'].includes(displaySymbol(r.symbol)));
  if (dollars.some((r) => (r.free ?? 0) > 0)) return true;
  return read && dollars.every((r) => r.free != null) ? false : null;
}

export async function testCoinsFor(network: Network, vault: Address, owner?: string | null): Promise<TestCoins> {
  const res = await apiFetch(apiUrl(`${PATH}?vault=${vault}${owner ? `&owner=${owner}` : ''}`, network));
  if (!res.ok) return {on: false, ok: false};
  return (await res.json()) as TestCoins;
}

/**
 * Both coins, minted to `vault` on every testnet it has had none on. The answer comes once they are there: a
 * few blocks. `networks`: where; a server older than that gives them on `network` alone and names none.
 */
export async function getTestCoins(network: Network, vault: Address, owner?: string | null): Promise<{ok: boolean; reason?: string; nextAt?: number; networks?: Network[]; hashes?: Hex[]}> {
  const res = await apiFetch(
    apiUrl(PATH, network),
    {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({vault, ...(owner ? {owner} : {})})},
    130_000,
  );
  // Behind a timeout or an error page the body is not JSON.
  return (await res.json().catch(() => null)) ?? {ok: false, reason: 'failed'};
}

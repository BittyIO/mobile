import type {Address} from 'viem';
import {isWalletAddress} from '@/core/account-mode';
import {apiFetch, apiUrl, isTronNetwork, type Network} from '@/core/chain';
import {inTurns, joinMaps, tagged} from '@/core/join-orders';
import {fetchAttempts, type Attempt} from './attempts';
import {allOrders, fetchRecentOrders, fillTxsOf, type CowOrder, type CowTrade} from './limit';
import {fetchTrades, tradeFeedOf, tradesOf, type MarketTrade} from './market-trades';
import type {TransferRow, VaultAction} from './transactions';
import {fetchTwapSchedules, type TwapSchedule} from './twap';

export type OrdersOf = {
  orders: CowOrder[];
  trades: MarketTrade[];
  fillAt: Map<string, number>;
  cancelAt: Map<string, number>;
  twaps: Map<string, TwapSchedule>;
  /** What the relayer was asked for: see {useVaultAttempts}. */
  attempts: Attempt[];
  /** All of it was the server's one answer. */
  inOne: boolean;
};
type Account = {index?: number; address: Address};
type Read = {orders: CowOrder[]; feed: ReturnType<typeof tradesOf>; schedules: TwapSchedule[]; attempts: Attempt[]};

/** How many accounts are asked about at once: each is a handful of requests. */
export const AT_ONCE = 3;
/** The most the server takes in one request (web lib/wallet-accounts). */
const MOST = 20;
/** Longer than the server takes to say which it could not read. */
const WAIT_MS = 14_000;
/** A server without it is not asked at every refresh. */
const AGAIN_MS = 10 * 60_000;
let absentAt = 0;

type Served = {address: string; feed: {data?: TransferRow[]; actions?: Record<string, VaultAction[]>}; attempts: Attempt[]; orders: CowOrder[]; trades: CowTrade[]; twaps: TwapSchedule[]};

/** Several accounts' in one request, by address; without those the server could not read, and empty when it does not answer. */
async function askServer(accounts: Account[], network: Network): Promise<Map<string, Read>> {
  const out = new Map<string, Read>();
  // A plain wallet's orders are not all the server's to know, nor is anything on Tron.
  const its = accounts.filter((a) => !isWalletAddress(a.address)).map((a) => a.address);
  if (!its.length || isTronNetwork(network) || Date.now() - absentAt < AGAIN_MS) return out;
  const parts = Array.from({length: Math.ceil(its.length / MOST)}, (_, i) => its.slice(i * MOST, (i + 1) * MOST));
  await Promise.all(
    parts.map(async (part) => {
      try {
        const res = await apiFetch(apiUrl('/api/wallets/orders', network), {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({accounts: part})}, WAIT_MS);
        if (res.status === 404 || res.status === 405) absentAt = Date.now();
        if (!res.ok) return;
        const {accounts: got = []} = (await res.json()) as {accounts?: Served[]};
        await Promise.all(
          got.map(async (a) => {
            // Cancels are on the account's own adapter clone, never at CoW: asked of the chain, where anything is open.
            const orders = await allOrders(a.address as Address, network, Promise.resolve(a.orders));
            out.set(a.address.toLowerCase(), {orders, feed: tradesOf(tradeFeedOf(a.feed), fillTxsOf(a.trades)), schedules: a.twaps, attempts: a.attempts});
          }),
        );
      } catch {
        // The phone reads them itself.
      }
    }),
  );
  return out;
}

async function readOne(address: Address, network: Network): Promise<Read> {
  const [orders, feed, schedules, attempts] = await Promise.all([
    fetchRecentOrders(address, network).catch(() => [] as CowOrder[]),
    fetchTrades(address, network).catch(() => ({trades: [] as MarketTrade[], fillAt: new Map<string, number>(), cancelAt: new Map<string, number>()})),
    fetchTwapSchedules(address, network).catch(() => [] as TwapSchedule[]),
    fetchAttempts(address, network),
  ]);
  return {orders, feed, schedules, attempts};
}

/**
 * The orders, swaps and schedules of all of `accounts` together, each saying whose it is where `index` is given: from the server
 * in one answer, and what it does not have (an older one has none) read here, account by account.
 */
export async function fetchOrdersOf(accounts: Account[], network: Network): Promise<OrdersOf> {
  const served = await askServer(accounts, network);
  const got = await inTurns(accounts, AT_ONCE, async (a) => ({wallet: a.index, ...(served.get(a.address.toLowerCase()) ?? (await readOne(a.address, network)))}));
  return {
    orders: tagged(got.map((g) => ({wallet: g.wallet, list: g.orders}))),
    trades: tagged(got.map((g) => ({wallet: g.wallet, list: g.feed.trades}))),
    fillAt: joinMaps(got.map((g) => g.feed.fillAt)),
    cancelAt: joinMaps(got.map((g) => g.feed.cancelAt)),
    twaps: new Map(got.flatMap((g) => g.schedules).map((r) => [r.appData.toLowerCase(), r])),
    attempts: tagged(got.map((g) => ({wallet: g.wallet, list: g.attempts}))),
    inOne: accounts.every((a) => served.has(a.address.toLowerCase())),
  };
}

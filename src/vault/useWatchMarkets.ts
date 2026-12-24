import {useEffect, useState} from 'react';
import type {Network} from '@/core/chain';
import {fetchPrices} from '@/core/prices';
import {fetchMarketStats, type MarketStat} from './useMarketStats';

export type WatchMarket = MarketStat & {price: number | null};

/** What was last read, by `${network}:${symbol}`, so the rows are not blank when the page is back. */
const last = new Map<string, WatchMarket>();

/**
 * Price, day move and market cap of assets the network in front does not have, for watch lists that
 * span the networks. `wanted`: `${network}:${symbol}`, each asset asked for on one network only.
 */
export function useWatchMarkets(wanted: string[], nonce: number): ReadonlyMap<string, WatchMarket> {
  const key = [...new Set(wanted)].sort().join(',');
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!key) return;
    let live = true;
    const by = new Map<Network, string[]>();
    for (const k of key.split(',')) {
      const [network, symbol] = k.split(':') as [Network, string];
      by.set(network, [...(by.get(network) ?? []), symbol]);
    }
    for (const [network, symbols] of by)
      void Promise.all([
        fetchPrices(symbols, network).catch(() => null),
        fetchMarketStats(network, symbols.join(',')).catch(() => null),
      ]).then(([prices, stats]) => {
        for (const s of symbols) {
          const k = `${network}:${s}`;
          const was = last.get(k);
          const stat = stats?.get(s);
          last.set(k, {
            price: prices?.get(s) ?? was?.price ?? null,
            change24h: stat?.change24h ?? was?.change24h ?? null,
            marketCap: stat?.marketCap ?? was?.marketCap ?? null,
          });
        }
        if (live) redraw((n) => n + 1);
      });
    return () => {
      live = false;
    };
  }, [key, nonce]);
  return last;
}

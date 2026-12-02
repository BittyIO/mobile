import {useEffect, useMemo, useState} from 'react';
import type {Network} from '@/core/chain';
import {knownAssets} from '@/core/assets';
import {useCatalogVersion} from '@/core/asset-catalog';
import {fetchPrices, type PriceMap} from '@/core/prices';
import {livePrice, useLivePrices} from '@/core/live-price-store';
import {MMKV} from 'react-native-mmkv';

/**
 * The last prices this phone was given, per network, kept across launches: a screen opens on them
 * at once and the fetch then replaces them, rather than the Overview waiting on /api/prices with
 * no total at all. A day at most — older than that, waiting is better than an old price.
 */
const priceStore = new MMKV({id: 'bitty.prices'});
const KEEP_MS = 24 * 60 * 60 * 1000;
type Kept = Record<string, [usd: number, at: number]>;
function readKept(network: Network): Kept {
  try {
    return JSON.parse(priceStore.getString(network) ?? '{}') as Kept;
  } catch {
    return {};
  }
}
/** The kept prices for `symbols`, and whether every one of them is there. */
function keptFor(network: Network, symbols: string[]): {prices: PriceMap; all: boolean} {
  const kept = readKept(network);
  const now = Date.now();
  const prices: PriceMap = new Map();
  for (const s of symbols) {
    const e = kept[s];
    if (e && now - e[1] < KEEP_MS) prices.set(s, e[0]);
  }
  return {prices, all: symbols.every((s) => prices.has(s))};
}
function keep(network: Network, prices: PriceMap) {
  if (prices.size === 0) return;
  const kept = readKept(network);
  const now = Date.now();
  for (const [s, usd] of prices) kept[s] = [usd, now];
  priceStore.set(network, JSON.stringify(kept));
}

/**
 * USD prices for a screen's assets, from the app's own /api/prices.
 *
 * `symbols` is what the screen actually renders, because the bundled catalog and the live one are
 * not the same list: the live catalog is the source the Overview draws from, and anything only in
 * there was never being priced. Passing nothing falls back to the bundled list, which is right for
 * a caller that has no catalog of its own.
 *
 * One request for the whole screen. The server holds each answer for a minute and coalesces
 * concurrent readers, so asking for thirty symbols costs about what asking for one does.
 */
export function usePrices(network: Network, nonce = 0, symbols?: string[]): PriceMap {
  return usePriceFeed(network, nonce, symbols).prices;
}

/**
 * {usePrices}, plus whether the answer on hand is for the symbols asked for NOW. False until the
 * first answer, and again while a grown list (the live catalog landing) is being priced — which is
 * what lets the Overview hold its total back instead of showing a sum with assets missing.
 */
export function usePriceFeed(network: Network, nonce = 0, symbols?: string[]): {prices: PriceMap; loaded: boolean} {
  const [prices, setPrices] = useState<PriceMap>(new Map());
  // When the spot answer on hand was asked for: a live quote older than that gives way to it.
  const [pricesAt, setPricesAt] = useState(0);
  const [loadedKey, setLoadedKey] = useState('');
  // On a cold launch the first render runs BEFORE the live catalog has answered, so the fallback
  // list is the bundled one — and without this subscription it stayed that way: the memo below
  // never recomputed, a catalog-only asset (every Base tokenized stock) was never asked for, and
  // the Limit sheet seeded no price for it. The version bump re-derives the list once the rows land.
  const catalogVersion = useCatalogVersion();
  // Sorted and joined so a re-render with the same set does not re-fetch.
  const key = useMemo(
    // `knownAssets`, not the bundled table: the fallback has to cover a token the catalog added
    // after this build, or it renders with a balance and no value beside it.
    () => [...new Set(['ETH', ...(symbols ?? knownAssets(network).map((a) => a.symbol))])].sort().join(','),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- catalogVersion invalidates knownAssets()
    [network, symbols, catalogVersion],
  );
  // A new list (or network): open on what this phone was last told, so the screen has prices while
  // the fetch runs. Counted as loaded only when it covers every symbol asked for — otherwise the
  // Overview would show a total with assets missing.
  useEffect(() => {
    const k = keptFor(network, key.split(','));
    if (k.prices.size === 0) return;
    setPrices((cur) => new Map([...cur, ...k.prices]));
    if (k.all) setLoadedKey(`${network}|${key}`);
  }, [key, network]);
  useEffect(() => {
    let live = true;
    const askedAt = Date.now();
    fetchPrices(key.split(','), network)
      .then((p) => {
        if (!live) return;
        keep(network, p);
        // What the fetch did not price keeps its last known price rather than dropping to none.
        const k = keptFor(network, key.split(','));
        setPrices(new Map([...k.prices, ...p]));
        setPricesAt(askedAt);
      })
      .catch(() => {})
      .finally(() => live && setLoadedKey(`${network}|${key}`));
    return () => {
      live = false;
    };
  }, [key, network, nonce]);
  // Trade's live quote, where it has one newer than the spot answer, over it — so an asset reads the
  // same price on every screen. See {useLivePrices}.
  const live = useLivePrices((s) => s.prices);
  const merged = useMemo(() => {
    const m: PriceMap = new Map(prices);
    for (const sym of key.split(',')) {
      // Only a quote newer than the spot answer, or standing in for a symbol it did not price.
      const p = livePrice(live, network, sym, m.has(sym) ? pricesAt : 0);
      if (p != null) m.set(sym, p);
    }
    return m;
  }, [prices, pricesAt, live, key, network]);
  return {prices: merged, loaded: loadedKey === `${network}|${key}`};
}

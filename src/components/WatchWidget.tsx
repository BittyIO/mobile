import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Animated, AppState, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {MarketRow} from '@/components/MarketRow';
import {useReorder} from '@/components/useReorder';
import {currentCatalog, useAssetCatalog, useCatalogVersion} from '@/core/asset-catalog';
import {assetCategory, type Asset} from '@/core/assets';
import type {Network} from '@/core/chain';
import {arranged, assetId, isAssetsList, unnamedListLabel, useFavorites, useWatchLists, watchListLabel, withHidden, type WatchList} from '@/core/favorites-store';
import {firstRows} from '@/core/home-widgets';
import {useNetwork} from '@/core/network-store';
import {useWatchDraft} from '@/core/watch-draft';
import {useMarketStats} from '@/vault/useMarketStats';
import {useSeedStocks} from '@/vault/useSeedStocks';
import {useWatchMarkets} from '@/vault/useWatchMarkets';
import {useT} from '@/i18n';
import {useStyles, type Colors} from '@/theme';

const EVERY_MS = 60_000;
/** The page of what is held; no list's id. */
const ASSETS = 'held';

/** A network an asset of a list is on. */
export type WatchedOn = {network: Network; asset: Asset};
type Item = {symbol: string; key: string; on: WatchedOn[]};

/**
 * The Watch list widget: the lists of the account in front, their names over the card, one list
 * at a time, swiped or tapped to the next. Prices and nothing
 * else: a tap on an asset opens Trade on it. One on the name of the list already shown edits that list; their order is
 * changed in Edit widgets.
 *
 * `assets`: the Assets widget, where both are on Home: the first of the pages, under its own name.
 */
export function WatchWidget({
  assets,
  networks,
  reload,
  most,
  onDragging,
  onTrade,
}: {
  assets?: React.ReactNode;
  networks: Network[];
  reload: number;
  /** How many assets; 0 is all of the list. */
  most: number;
  /** A row is in hand: the page must not scroll. */
  onDragging: (on: boolean) => void;
  onTrade: (on: WatchedOn[]) => void;
}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const front = useNetwork((s) => s.network);
  const watch = useWatchLists();
  const orders = useFavorites((s) => s.order);
  useCatalogVersion(); // read by currentCatalog
  // Prices move on while the page is in view.
  const [minute, setMinute] = useState(0);
  useFocusEffect(
    useCallback(() => {
      const timer = setInterval(() => AppState.currentState === 'active' && setMinute((n) => n + 1), EVERY_MS);
      return () => clearInterval(timer);
    }, []),
  );

  const lists = watch.lists.filter((l) => !isAssetsList(l.id));
  const [picked, setPicked] = useState<string | null>(null);
  // How many there were when the ＋ was tapped: with one more, the new one is shown, which is the one in front.
  const [had, setHad] = useState<number | null>(null);
  const wanted = had != null && lists.length > had ? watch.activeId : picked;
  const list =
    lists.find((l) => l.id === wanted) ??
    (assets ? undefined : lists.find((l) => l.id === watch.activeId) ?? lists.find((l) => l.preset === 'stocks') ?? lists[0]);
  const tabs = [...(assets ? [ASSETS] : []), ...lists.map((l) => l.id)];
  const current = list?.id ?? tabs[0];
  // Its assets, each with the networks that have it: its figures are the first's, whichever wallet was last open,
  // as one stock is priced apart on each network.
  const at = networks.includes(front) ? [front, ...networks.filter((n) => n !== front)] : networks;
  // The Stocks list a wallet starts with, from the first of them that trades any.
  const stocksAt = at.find((n) => currentCatalog(n).some((a) => assetCategory(a.category) === 'stock')) ?? front;
  const stocksCatalog = useAssetCatalog(stocksAt);
  const symbols = useMemo(() => stocksCatalog.map((a) => a.symbol), [stocksCatalog]);
  useSeedStocks(stocksAt, useMarketStats(stocksAt, symbols, reload), stocksCatalog);
  const catalogs = networks.map((network) => ({network, by: new Map(currentCatalog(network).map((a) => [assetId(a.symbol), a]))}));
  // Every list's, so the next is there as it is swiped in. All that is on it.
  const pages = lists.map((l) => ({
    id: l.id,
    items: l.symbols.flatMap((symbol) => {
      const on = catalogs.flatMap(({network, by}) => {
        const asset = by.get(assetId(symbol));
        return asset ? [{network, asset}] : [];
      });
      return on.length ? [{symbol: on[0].asset.symbol, key: `${on[0].network}:${on[0].asset.symbol}`, on}] : [];
    }),
  }));
  const markets = useWatchMarkets([...new Set(pages.flatMap((p) => p.items.map((x) => x.key)))], reload + minute);
  const labelOf = (l: WatchList) => watchListLabel(l, unnamedListLabel(watch.lists, l, t));

  // The pager: as tall as its tallest list, and what follows pulled up to the one shown.
  const pager = useRef<ScrollView>(null);
  const x = useRef(new Animated.Value(0)).current;
  const [width, setWidth] = useState(0);
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [held, setHeld] = useState(false);
  const hold = (on: boolean) => {
    setHeld(on);
    onDragging(on);
  };
  const now = Math.max(0, tabs.indexOf(current));
  const ids = tabs.join(',');
  // Lists added, gone or moved, or another account's: back on the one shown.
  useEffect(() => {
    if (width <= 0) return;
    pager.current?.scrollTo({x: now * width, animated: false});
    x.setValue(now * width);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids, width]);
  const known = tabs.map((id) => heights[id]);
  const tallest = tabs.length > 1 && width > 0 && known.every((h) => h != null) ? Math.max(...known) : null;
  const fitted =
    tallest == null
      ? undefined
      : {height: tallest, marginBottom: x.interpolate({inputRange: tabs.map((_, i) => i * width), outputRange: known.map((h) => h - tallest), extrapolate: 'clamp' as const})};

  // The names follow: the one shown is scrolled into sight.
  const names = useRef<ScrollView>(null);
  const box = useRef<Record<string, {x: number; w: number}>>({});
  const view = useRef({x: 0, w: 0});
  const reveal = (id: string) => {
    const b = box.current[id];
    const {x: left, w} = view.current;
    if (!b || w <= 0) return;
    if (b.x < left) names.current?.scrollTo({x: Math.max(0, b.x - 12), animated: true});
    else if (b.x + b.w > left + w) names.current?.scrollTo({x: b.x + b.w - w + 12, animated: true});
  };
  const show = (id: string) => {
    setHad(null);
    setPicked(id);
    reveal(id);
  };
  const pick = (id: string) => {
    show(id);
    pager.current?.scrollTo({x: tabs.indexOf(id) * width, animated: true});
  };
  const settle = (to: number) => {
    if (width > 0 && tabs.length) show(tabs[Math.max(0, Math.min(tabs.length - 1, Math.round(to / width)))]);
  };

  const edit = (id: string) => {
    if (id !== watch.activeId) watch.select(id);
    nav.navigate('Watchlist');
  };
  const add = () => {
    // Made once something is ticked on the page it opens.
    useWatchDraft.getState().begin();
    setHad(lists.length);
    nav.navigate('Watchlist');
  };

  return (
    <View>
      <View style={styles.head}>
        <ScrollView
          ref={names}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.tabs}
          contentContainerStyle={styles.tabRow}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          onLayout={(e) => (view.current.w = e.nativeEvent.layout.width)}
          onScroll={(e) => (view.current.x = e.nativeEvent.contentOffset.x)}>
          {tabs.map((id) => {
            const on = id === current;
            const l = lists.find((y) => y.id === id);
            return (
              <Pressable
                key={id}
                style={styles.tab}
                accessibilityRole="button"
                accessibilityState={{selected: on}}
                onLayout={(e) => (box.current[id] = {x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width})}
                onPress={() => (!on ? pick(id) : l && edit(id))}>
                <Text style={[styles.title, on && styles.titleOn]}>{l ? labelOf(l) : t('mobile.widgets.assets')}</Text>
              </Pressable>
            );
          })}
          <Pressable style={styles.tab} accessibilityRole="button" accessibilityLabel={t('mobile.home.new_list')} onPress={add}>
            <Text style={styles.title}>{tabs.length ? '＋' : `＋ ${t('mobile.home.new_list')}`}</Text>
          </Pressable>
        </ScrollView>
      </View>
      {tabs.length ? (
        <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {width > 0 ? (
            <Animated.ScrollView
              ref={pager as never}
              horizontal
              pagingEnabled
              bounces={false}
              showsHorizontalScrollIndicator={false}
              // One list, nothing to swipe to; and a row held for dragging owns the gesture.
              scrollEnabled={tabs.length > 1 && !held}
              nestedScrollEnabled
              style={fitted}
              onScroll={Animated.event([{nativeEvent: {contentOffset: {x}}}], {useNativeDriver: false})}
              scrollEventThrottle={16}
              onMomentumScrollEnd={(e) => settle(e.nativeEvent.contentOffset.x)}>
              {tabs.map((id) => {
                const p = pages.find((y) => y.id === id);
                return (
                  <View key={id} style={{width}}>
                    <View
                      onLayout={(e) => {
                        // The event is recycled before a state updater runs.
                        const h = e.nativeEvent.layout.height;
                        setHeights((all) => (all[id] === h ? all : {...all, [id]: h}));
                      }}>
                      {p ? (
                        <Page
                          items={arranged(p.items, orders[id] ?? [], (i) => markets.get(i.key)?.marketCap ?? 0)}
                          most={most}
                          markets={markets}
                          onDragging={hold}
                          onTrade={onTrade}
                          onReorder={(symbols) => useFavorites.getState().setOrder(withHidden(lists.find((l) => l.id === id)?.symbols ?? [], orders[id] ?? [], symbols), id)}
                        />
                      ) : (
                        assets
                      )}
                    </View>
                  </View>
                );
              })}
            </Animated.ScrollView>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** One list's assets, held and dragged into another order. */
function Page({
  items,
  most,
  markets,
  onReorder,
  onDragging,
  onTrade,
}: {
  items: Item[];
  most: number;
  markets: ReturnType<typeof useWatchMarkets>;
  onReorder: (symbols: string[]) => void;
  onDragging: (on: boolean) => void;
  onTrade: (on: WatchedOn[]) => void;
}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const rows = firstRows(items, most);
  const drag = useReorder({
    items: rows,
    enabled: rows.length > 1,
    // Those past the ones shown stay after them, as they were.
    onReorder: (next) => onReorder([...next, ...items.slice(rows.length)].map((x) => x.symbol)),
    onDragging,
  });
  return (
    <View style={styles.card}>
      {rows.length === 0 ? <Text style={styles.note}>{t('vault.no_assets')}</Text> : null}
      {rows.map((x, i) => {
        const m = markets.get(x.key);
        const props = drag.rowProps(i);
        return (
          <Animated.View key={assetId(x.symbol)} {...props} style={[drag.from === i && styles.lifted, props.style]}>
            <MarketRow
              symbol={x.symbol}
              icon={x.on[0].asset.icon}
              price={m?.price}
              change24h={m?.change24h}
              marketCap={m?.marketCap}
              first={i === 0}
              onPress={() => onTrade(x.on)}
              onLongPress={drag.onHold(i)}
            />
          </Animated.View>
        );
      })}
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    // Names padded to a finger's size, taken back around them.
    head: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: -10},
    tabs: {flexGrow: 0, flexShrink: 1},
    tabRow: {flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6},
    lifted: {zIndex: 2, elevation: 6, backgroundColor: c.elevated, borderRadius: 14, shadowColor: '#000', shadowOpacity: 0.22, shadowRadius: 10, shadowOffset: {width: 0, height: 4}},
    tab: {paddingVertical: 10, paddingHorizontal: 10},
    title: {color: c.subtext, fontSize: 13, fontWeight: '600'},
    titleOn: {color: c.text},
    card: {backgroundColor: c.card, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 4},
    note: {color: c.subtext, fontSize: 13, paddingVertical: 8},
  });

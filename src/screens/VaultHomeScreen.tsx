import {SheetCard} from '@/components/SheetCard';
import {isTronNetwork, NATIVE, NETWORK_FEATURES, type Network} from '@/core/chain';
import {showAddress} from '@/components/ReceiveSheet';
import {FIT} from '@/core/text-scale';
import {useBottomRoom, useTransparentHeaderInset} from '@/components/header-inset';
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {checkVaultUpgrade} from '@/vault/manage';
import {appAheadOfVault} from '@/core/app-version';
import {useVaultVersionRow} from '@/components/useVaultVersionRow';
import {autoUpgradeVault, useAutoUpgradeVersion} from '@/core/auto-upgrade-store';
import {ActivityIndicator, Alert, Animated, AppState, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import Svg, {Circle, Line, Path} from 'react-native-svg';
import type {RootStackParamList} from '@/App';
import {TokenIcon} from '@/components/TokenIcon';
import {HoldingRow, MASK} from '@/components/HoldingRow';
import {Amount} from '@/components/Amount';
import {Sheet} from '@/components/Sheet';
import type {PieSlice} from '@/components/PortfolioPie';
import {useNetwork} from '@/core/network-store';
import {useVaultBalances} from '@/vault/useVaultBalances';
import {useVaultPositions} from '@/vault/useVaultPositions';
import {useFlows} from '@/vault/useFlows';
import {openAllDistribution, openDistribution} from '@/vault/distribution-store';
import {useAllHoldings} from '@/vault/all-holdings';
import {quoteFor} from '@/vault/quote-for';
import {holdingRows, type HoldingData} from '@/vault/holding-rows';
import {AssetNetworksSheet} from '@/components/AssetNetworksSheet';
import {Leg, PositionLeg} from '@/components/AssetLeg';
import {actOn, useAllNetworks, useShowsAll} from '@/core/network-view';
import {useWatching, useWatchingOn} from '@/vault/watch-only';
import {mergeAssets, mergeLegs, placeToTrade} from '@/core/all-networks';
import {warmChart} from '@/components/PriceChart';
import {usePriceFeed} from '@/vault/usePrices';
import {getLidoUnstake, NO_UNSTAKE, queuedStakeAdapter, queueUnits, type LidoUnstake} from '@/vault/lido';
import {adapterByName, protocolDisplayName} from '@/core/protocols';
import {useMarketStats, type MarketStat} from '@/vault/useMarketStats';

import {fmtValue} from '@/core/prices';
import {fmtNum, displaySymbol, shortAddress} from '@/core/format';
import {QrIcon} from '@/components/QrButton';
import {useActiveAccount, walletNumber} from '@/core/account-mode';
import {AccountSwitch} from '@/components/AccountSwitch';

import {currentCatalog, useAssetCatalog, useCatalogSettled} from '@/core/asset-catalog';
import {assetId, isAssetsList, quietWhenEmpty, useWatchLists} from '@/core/favorites-store';
import {getFlag, setFlag, getPref, setPref, HIDE_BALANCES} from '@/core/prefs';
import {ActionIcon} from '@/components/ActionIcon';
import {multisigEntryOf, useVaults, vaultLabel} from '@/core/vault-store';
import {useMultisigToSign} from '@/components/MultisigWaiting';
import {useColors, useStyles, type Colors, MONO} from '@/theme';
import {useT} from '@/i18n';

/** How often the Overview re-reads prices while it is in view: the server holds each answer for a minute. */
const PRICE_REFRESH_MS = 60_000;

/** Eye (visible) / eye-off (hidden) toggle icon. */
export function EyeIcon({off, color, size = 20}: {off: boolean; color: string; size?: number}) {
  const c = {stroke: color, strokeWidth: 1.8, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const};
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {off ? (
        <>
          <Path d="M9.9 5.1A10.4 10.4 0 0 1 12 5c6 0 10 7 10 7a18.5 18.5 0 0 1-2.4 3.3M6.6 6.6A18.6 18.6 0 0 0 2 12s4 7 10 7a10.3 10.3 0 0 0 4.3-.9" {...c} />
          <Path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" {...c} />
          <Line x1={3} y1={3} x2={21} y2={21} {...c} />
        </>
      ) : (
        <>
          <Path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7z" {...c} />
          <Circle cx={12} cy={12} r={3} {...c} />
        </>
      )}
    </Svg>
  );
}

const fmt = fmtNum;


/**
 * What the eye leaves behind.
 *
 * Dots only — no currency sign in front of the total, because "$••••••" still tells a shoulder
 * that the vault is denominated in dollars and roughly how many digits it holds. A fixed-width run
 * of dots says nothing about either.
 */
const MASK_TOTAL = '••••••';

/** The longest the Overview waits for every source before showing what it has. */
const READY_TIMEOUT_MS = 12_000;

type Row = HoldingData;
/** Where a position's Earn page is: its network put in front, then the page. */
type EarnOf = (row: Row, leg: Row['legs'][number]) => {prepare: () => void; open: () => void} | null;

type AssetListProps = {
  rows: Row[];
  /** The network of a row that names none of its own. */
  network: Network;
  /** Said above the rows, quietly. */
  loading: boolean;
  /** The eye above the total is off: every figure that is the user's own is masked. */
  hidden: boolean;
  /** Day change and market cap of an asset — see {useMarketStats}. */
  statOf: (symbol: string) => MarketStat | undefined;
  onTrade: (row: Row) => (() => void) | null;
  /** See {AssetRow}. */
  onDetails: (row: Row) => void;
  earnOf: EarnOf;
  /** What a row could earn, or does, as said on it, and where that opens. */
  offerOf?: (row: Row) => string | null;
  onOffer?: (row: Row) => void;
};

/** The assets card for one category: its rows, or the loading / empty state. */
export const AssetList = React.memo(function AssetList({
  rows,
  network,
  loading,
  hidden,
  onTrade,
  onDetails,
  earnOf,
  statOf,
  offerOf,
  onOffer,
}: AssetListProps) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const c = useColors();

  return (
    <View style={styles.listCard}>
      {loading ? (
        <ActivityIndicator color={c.accent} style={{paddingVertical: 20}} />
      ) : rows.length === 0 ? (
        <Text style={styles.note}>{t('vault.no_assets')}</Text>
      ) : (
        <View style={styles.list}>
          {rows.map((r, i) => (
            <AssetRow
              key={r.parts ? `all:${displaySymbol(r.symbol)}` : `${r.network ?? network}:${r.address}`}
              row={r}
              first={i === 0}
              hidden={hidden}
              onTrade={onTrade(r)}
              onDetails={onDetails}
              earnOf={earnOf}
              stat={statOf(r.symbol)}
              offer={offerOf?.(r) ?? null}
              onOffer={onOffer}
            />
          ))}
        </View>
      )}
    </View>
  );
}, sameList);

/**
 * Whether a list would draw the same again: the Overview renders each time one of its many reads lands,
 * and most of those change no row. The rows are built afresh each time, so they are compared one by one,
 * and `statOf` by what it says of them.
 */
function sameList(a: AssetListProps, b: AssetListProps): boolean {
  return (
    a.network === b.network &&
    a.loading === b.loading &&
    a.hidden === b.hidden &&
    a.onTrade === b.onTrade &&
    a.onDetails === b.onDetails &&
    a.earnOf === b.earnOf &&
    a.onOffer === b.onOffer &&
    a.rows.length === b.rows.length &&
    a.rows.every((r, i) => r === b.rows[i] && a.statOf(r.symbol) === b.statOf(r.symbol) && a.offerOf?.(r) === b.offerOf?.(r))
  );
}

/**
 * One asset: the name with the unit price under it, and at the right the balance (principal +
 * earned in green when yield has accrued) with the holding's value under it.
 *
 * A row whose balance is spread across a yield or lending position opens on tap to show where each
 * part of it sits. The total on the right is the sum of all three, which answers "how much do I
 * have" but not "how much can I spend right now" — that is what the breakdown is for, and it is
 * hidden until asked for so the common single-source row stays one line.
 */
function AssetRow({
  row,
  first,
  hidden,
  onTrade,
  onDetails,
  earnOf,
  stat,
  offer,
  onOffer,
}: {
  row: Row;
  first: boolean;
  /** Mask the balance and its value. The unit price under the ticker is market data and stays. */
  hidden: boolean;
  /** Null when this asset has nothing to trade against, which leaves the name inert. */
  onTrade: (() => void) | null;
  /** Opens where an asset of every network is held and earns (AssetNetworksSheet). */
  onDetails: (row: Row) => void;
  /** The Earn page of one of its positions. */
  earnOf: EarnOf;
  /** This asset's figures, absent while they load and for anything the catalog has no id for. */
  stat: MarketStat | undefined;
  offer: string | null;
  onOffer?: (row: Row) => void;
}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const [open, setOpen] = useState(false);
  const afterClose = React.useRef<(() => void) | null>(null);
  // What it earns in. With nothing there is nothing to break down: the amount is no target of its own.
  const legs = useMemo(() => mergeLegs(row.legs, protocolDisplayName), [row.legs]);
  const splittable = legs.length > 0 && (row.total == null || row.total > 0);

  return (
    <>
      <HoldingRow
        symbol={row.symbol}
        icon={row.icon}
        price={row.price}
        change24h={row.change24h ?? stat?.change24h}
        total={row.total}
        earned={row.earned}
        usd={row.usd}
        hidden={hidden}
        first={first}
        offer={offer && onOffer ? {label: offer, onPress: () => onOffer(row)} : null}
        onPress={() => onTrade?.()}
        // A row of every network opens the sheet of its networks, the positions open, were it held on
        // only one and earning nothing; one network's row, its own.
        onAmountPress={row.parts ? ((row.total ?? 0) > 0 ? () => onDetails(row) : undefined) : splittable ? () => setOpen(true) : undefined}
      />
      {/* Where the total sits — free balance, then each position — in a sheet rather than opened
          under the row: the list keeps its shape, and the breakdown has room for its own lines. */}
      {/* Amounts only: the value is on the row already. The total sits where the ✕ would — the
          sheet is read and dismissed by the backdrop or a swipe, so it needs no close control. */}
      <Sheet
        visible={open}
        title={displaySymbol(row.symbol)}
        onClose={() => setOpen(false)}
        onClosed={() => {
          const then = afterClose.current;
          afterClose.current = null;
          then?.();
        }}
        height={150 + (legs.length + 1) * 52}
        right={
          <Text style={styles.legHeadAmt}>
            {hidden ? MASK : row.total == null ? '—' : <Amount v={fmt(row.total)} size={17} weight="700" />} {displaySymbol(row.symbol)}
          </Text>
        }>
        <ScrollView showsVerticalScrollIndicator={false} bounces={false} contentContainerStyle={styles.legsSheet}>
          <SheetCard style={styles.legsCard}>
          {/* Balance first: it is the part that can be spent without unwinding anything. Each
              position after it under its protocol's mark, so where the money sits is seen. */}
          <Leg
            label={t('vault.balance')}
            icon={<TokenIcon symbol={row.symbol} uri={row.icon} size={28} />}
            amount={row.free}
            symbol={row.symbol}
            hidden={hidden}
          />
          {legs.map((leg) => {
            const earn = earnOf(row, leg);
            return (
              <PositionLeg
                key={`${leg.protocol}-${leg.kind}`}
                leg={leg}
                symbol={row.symbol}
                hidden={hidden}
                onPress={
                  earn
                    ? () => {
                        afterClose.current = earn.open;
                        setOpen(false);
                      }
                    : undefined
                }
              />
            );
          })}
          </SheetCard>
        </ScrollView>
      </Sheet>
    </>
  );
}

/** Upgrade cards closed since the app opened, by `${network}:${vault}:${version}`. */
const UPGRADE_TIP_CLOSED = new Set<string>();

/**
 * One wallet's own page: what it holds, all together and by asset. What is done with a wallet starts on Home, from the quick
 * actions, or from an asset here; its own settings are at the top right.
 */
export function VaultHomeScreen() {
  const headerHeight = useTransparentHeaderInset();
  const bottomRoom = useBottomRoom();
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const network = useNetwork((s) => s.network);
  const account = useActiveAccount(network);
  const walletOn = account.kind === 'wallet';
  // Only watched on the network in front: nothing to send from it there.
  const watching = useWatching(network);
  // Labelled "Watch only" above: what it holds is all there is to show, none of this phone's own lists.
  const everyNetwork = useAllNetworks();
  const watched = useWatchingOn(useShowsAll() ? everyNetwork : [network], network);
  // Every network at once (the header's choice): the total and every list are of all of them, while the
  // actions stay with the network in front.
  const showsAll = useShowsAll();
  const all = useAllHoldings(showsAll);
  /**
   * The switch between the general and the smart wallet, animated: the top card turns over like a
   * card flipped to its other side — the way the general wallet comes in from the right and the smart
   * one from the left — and the page under it fades back in a beat behind. `swap` runs 1 -> 0 on a
   * spring, so the card starts edge-on (nothing showing the old account) and settles with a small
   * overshoot. Skipped on the first render: only a change of account is a switch.
   */
  const swap = React.useRef(new Animated.Value(0)).current;
  const swapDir = React.useRef(new Animated.Value(1)).current;
  const lastKind = React.useRef(account.kind);
  useEffect(() => {
    if (lastKind.current === account.kind) return;
    lastKind.current = account.kind;
    swapDir.setValue(account.kind === 'wallet' ? 1 : -1);
    swap.setValue(1);
    Animated.spring(swap, {toValue: 0, useNativeDriver: true, friction: 7, tension: 40}).start();
  }, [account.kind, swap, swapDir]);
  const flipStyle = {
    transform: [
      {perspective: 900},
      {rotateY: Animated.multiply(swap, swapDir).interpolate({inputRange: [-1, 1], outputRange: ['-90deg', '90deg']})},
      {scale: swap.interpolate({inputRange: [0, 1], outputRange: [1, 0.94], extrapolate: 'clamp'})},
    ],
  };
  const fadeStyle = {
    opacity: swap.interpolate({inputRange: [0, 0.6, 1], outputRange: [1, 0, 0], extrapolate: 'clamp'}),
    transform: [{translateY: swap.interpolate({inputRange: [0, 1], outputRange: [0, 18], extrapolate: 'clamp'})}],
  };
  const bal = useVaultBalances(network);
  // What the page shows is read where the balances were (`readAt`); what it does goes to `bal.vault`.
  const pos = useVaultPositions(bal.readAt, network);
  const flows = useFlows(bal.readAt, network);
  // Bumped by a pull: the badges below read again with it.
  const [badgeNonce, setBadgeNonce] = useState(0);
  // A multisig vault: requests waiting on this phone's signature, counted on Transactions.
  const activeRef = useVaults((s) => s.vaults.find((v) => v.index === s.activeIndex));
  const multisig = useVaults((s) => multisigEntryOf(s.activeIndex, s.vaults));
  // The wallet's address as a QR code, to copy or share.
  const receive = () => {
    if (!activeRef || !account.address) return;
    showAddress(
      walletOn
        ? {name: t('mobile.account.wallet_n', {n: walletNumber(activeRef)}), address: account.address}
        : {name: vaultLabel(activeRef, (n) => t('mobile.app.vault_n', {n})), entry: activeRef},
    );
  };
  // On every network on show, as the page it opens lists them (no multisig on Tron).
  const toSign = useMultisigToSign(multisig, (showsAll ? everyNetwork : [network]).filter((n) => !isTronNetwork(n)), badgeNonce);
  useFocusEffect(
    useCallback(() => {
      // The earned ledger, too: this tab mounts at launch and stays up, so a deposit recorded since
      // (from Earn, say) never reached it, and its rows lacked the earned the Earn tab showed. No
      // loading state of its own, so re-reading it on focus flashes nothing.
      flows.refresh();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bal.vault, network]),
  );

  // The hooks load once on mount; after that the data refreshes only on pull-to-refresh. Refetching on
  // every focus flashed the loading state each time the tab was opened.

  // Survives a relaunch, the way the zero-balance filter below does: see HIDE_BALANCES.
  const [hidden, setHidden] = useState(() => getFlag(HIDE_BALANCES));
  const toggleHidden = () => {
    const next = !hidden;
    setFlag(HIDE_BALANCES, next);
    setHidden(next);
  };

  const catalog = useAssetCatalog(network);
  // Priced from the catalog the rows actually render, so an asset that exists only in the live
  // catalog — every Ondo stock on mainnet — is no longer left without a price.
  const catalogSymbols = useMemo(() => catalog.map((a) => a.symbol), [catalog]);
  const [priceNonce, setPriceNonce] = useState(0);
  const {prices, loaded: pricesLoaded} = usePriceFeed(network, priceNonce, catalogSymbols);
  /**
   * Prices keep moving after the first load, and this tab mounts at launch and stays up — so read
   * once, they went on showing launch-time prices until a pull. They are re-read every minute while
   * the tab is in view and the app in front, and on coming back to either once a minute has passed.
   * Nothing shows a loading state for it: the rows and the total just take the new prices.
   */
  const pricesAt = React.useRef(Date.now());
  const pricesInView = React.useRef(false);
  const refreshPrices = useCallback((force = false) => {
    if (!force && Date.now() - pricesAt.current < PRICE_REFRESH_MS) return;
    pricesAt.current = Date.now();
    setPriceNonce((n) => n + 1);
  }, []);
  useFocusEffect(
    useCallback(() => {
      pricesInView.current = true;
      refreshPrices();
      const timer = setInterval(() => {
        if (AppState.currentState === 'active') refreshPrices();
      }, PRICE_REFRESH_MS);
      return () => {
        pricesInView.current = false;
        clearInterval(timer);
      };
    }, [refreshPrices]),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active' && pricesInView.current) refreshPrices();
    });
    return () => sub.remove();
  }, [refreshPrices]);
  const catalogSettled = useCatalogSettled(network);
  /**
   * ETH withdrawn from Lido and still in its queue (or finalized and not yet claimed).
   *
   * It is in neither the vault's balance nor the server's positions — Lido holds it until the claim
   * — so without this read a withdrawal made the total drop by the whole amount for days, then jump
   * back on the claim. Read from the chain, as the web does, and counted into WETH, which is what
   * the claim pays back. `unstakeFor` says which vault the figure is for, so a switch waits again.
   */
  // Lido's queue, or on Tron TRON Stake's unstake: the same shape, paid back in the wrapped coin.
  const queued = queuedStakeAdapter(network);
  const lidoAdapter = queued?.protocol ?? null;
  const queuedName = queued?.name ?? 'Lido';
  const [unstake, setUnstake] = useState<{key: string; v: LidoUnstake} | null>(null);
  React.useEffect(() => {
    const key = bal.readAt ? `${network}:${bal.readAt.toLowerCase()}` : '';
    if (!bal.readAt) return;
    if (!lidoAdapter) return setUnstake({key, v: NO_UNSTAKE});
    let live = true;
    getLidoUnstake(bal.readAt, lidoAdapter, network)
      .then((v) => live && setUnstake({key, v}))
      .catch(() => live && setUnstake((u) => (u?.key === key ? u : {key, v: NO_UNSTAKE})));
    return () => {
      live = false;
    };
  }, [bal.readAt, network, lidoAdapter, pos.positions, priceNonce]);
  /**
   * Every figure the total is made of has arrived: the live catalog (which decides which tokens are
   * read), the balances read against it, the Earn positions, and prices for all of it.
   *
   * Each loads on its own, and the total used to be drawn from whatever had landed — a bundled-list
   * balance first, then the catalog's extra tokens, then the positions — so it climbed two or three
   * times on every launch. Until all four are in, the total and the Assets list show a spinner.
   *
   * Latched per vault: once a vault's total has been shown, a later refresh (a pull, a confirmed
   * transaction, coming back to the tab) updates it in place rather than blanking it again. A
   * source that never answers releases the latch after {READY_TIMEOUT_MS}, so a slow request costs
   * a few seconds of spinner, never an empty screen.
   */
  const readyKey = bal.readAt ? `${network}:${bal.readAt.toLowerCase()}` : '';
  const settledNow =
    !!bal.readAt &&
    catalogSettled &&
    ((bal.current && !!bal.balances) || !!bal.error) &&
    pos.loaded &&
    unstake?.key === readyKey &&
    pricesLoaded;
  const [readyFor, setReadyFor] = useState<Set<string>>(() => new Set());
  const ready = readyFor.has(readyKey);
  React.useEffect(() => {
    if (!readyKey || ready) return;
    const latch = () => setReadyFor((s) => (s.has(readyKey) ? s : new Set(s).add(readyKey)));
    if (settledNow) return latch();
    const timer = setTimeout(latch, READY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [readyKey, ready, settledNow]);
  /** Day change and market cap of every asset here, read again on the same pull the prices are. */
  const marketStats = useMarketStats(network, catalogSymbols, priceNonce);
  const unstakeKey = bal.readAt ? `${network}:${bal.readAt.toLowerCase()}` : '';
  const rowsLive = useMemo<Row[]>(
    () =>
      holdingRows({
        network,
        catalog,
        balances: bal.balances,
        positions: pos.positions,
        flows: flows.flows,
        prices,
        queued: unstake && unstake.key === unstakeKey ? {amount: unstake.v.unstaking + unstake.v.claimable, decimals: queueUnits(network), name: queuedName} : null,
      }),
    [catalog, bal.balances, pos.positions, flows.flows, network, prices, unstake, unstakeKey, queuedName],
  );

  /**
   * The last complete Overview of this vault, shown at once while the fresh one loads.
   *
   * Waiting for every source (see `ready`) keeps the total from climbing, but on a cold launch that
   * is several seconds of spinner for numbers that have usually barely moved. So each complete set
   * of rows is kept on the phone, and the next launch opens on it; the live rows replace it in one
   * step once all of them are in. Never shown for a vault it was not saved for.
   */
  const snapKey = readyKey ? `overview.snapshot.${readyKey}` : '';
  const snapshot = useMemo<Row[] | null>(() => {
    if (!snapKey) return null;
    try {
      const raw = getPref(snapKey);
      return raw ? (JSON.parse(raw) as Row[]) : null;
    } catch {
      return null;
    }
  }, [snapKey]);
  React.useEffect(() => {
    // The readiness latch also opens on timeout or a balance/position read error. Do not cache those rows.
    if (!ready || !settledNow || !bal.current || !bal.balances || bal.balances.failedTokens.length || bal.loading || bal.error || pos.loading || pos.error || !snapKey) return;
    try {
      setPref(snapKey, JSON.stringify(rowsLive));
    } catch {
      // Storage unavailable: the next launch simply waits, as it did before.
    }
  }, [ready, settledNow, bal.current, bal.balances, bal.loading, bal.error, pos.loading, pos.error, snapKey, rowsLive]);
  const showingSnapshot = (!ready || (!!bal.error && !bal.balances)) && !!snapshot;
  const rows = showingSnapshot && snapshot ? snapshot : rowsLive;
  const totalKnown = showingSnapshot || (bal.current && !!bal.balances && bal.balances.failedTokens.length === 0);

  /**
   * Tapping an asset's name opens Trade on a pair for it.
   *
   * The quote is a stable coin the vault actually HOLDS, because a pair the user cannot fund is a
   * dead end. USDT wins whenever the vault holds it, then USDC; USDC is the fallback when the
   * vault holds no stable coin.
   *
   * A stable coin trades against another stable coin, so USDC opens as USDC/USDT. On a network
   * with only one, there is no second side and the name does nothing rather than opening a pair
   * against itself.
   *
   * The destination is the Trade screen PUSHED over the Overview, the same component the tab
   * renders, so the Trade tab keeps whatever pair the user last left it on.
   */
  const tradeTarget = useCallback(
    (row: Row): {prepare: () => void; open: () => void} | null => {
      // No protocol, no market to trade on (Tron Nile): the row offers no trade.
      if (!NETWORK_FEATURES[row.network ?? network].defi) return null;
      // Spendable only: USDT all in Yielding or Lending, none free, opened a pair with Max 0 and
      // nothing to buy with. The total counts those positions; the quote needs coins in the vault.
      const on = row.network ?? network;
      const there = on === network ? rows : (all.slotOf(on) ?? []);
      const held = (sym: string) => (there.find((r) => r.symbol === sym)?.free ?? 0) > 0;
      const quote = quoteFor(row.symbol, on === network ? catalog : currentCatalog(on), held);
      if (!quote) return null;
      // Pushed, not a tab switch: it is a detour into one pair, with a back button out of it.
      return {
        prepare: () => {
          if (on !== network) actOn(on);
        },
        open: () => nav.navigate('TradePair', {base: row.symbol, quote}),
      };
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, catalog, nav, network, all.rows],
  );
  /** A position's own Earn page, on its network. */
  const earnTarget: EarnOf = useCallback(
    (row, leg) => {
      const on = row.network ?? network;
      const protocol = adapterByName(on, leg.protocol);
      if (!protocol) return null;
      return {
        prepare: () => {
          if (on !== network) actOn(on);
        },
        open: () => nav.navigate('EarnDetail', {protocol, asset: row.address, symbol: row.symbol, name: leg.protocol, lend: leg.kind === 'supplied'}),
      };
    },
    [nav, network],
  );
  const tradeFor = useCallback(
    (row: Row): (() => void) | null => {
      const target = tradeTarget(row);
      return (
        target &&
        (() => {
          target.prepare();
          target.open();
        })
      );
    },
    [tradeTarget],
  );
  // One row an asset, however many networks it is on. A coin and its wrapped form are one, as named.
  const merged = useMemo(() => mergeAssets(all.rows, (r) => `${r.category}|${displaySymbol(r.symbol)}`), [all.rows]);
  const inFrontBy = useMemo(() => new Map(catalog.map((a) => [assetId(a.symbol), a.symbol])), [catalog]);
  const statOf = (symbol: string): MarketStat | undefined => marketStats.get(inFrontBy.get(assetId(symbol)) ?? symbol);

  /** The charts behind the largest holdings, fetched ahead so their Trade pages open drawn. Two at a time. */
  const toWarm = (showsAll ? merged : (rows as (Row & {parts?: Row[]})[]))
    .filter((r) => (r.total ?? 0) > 0)
    .sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0))
    .slice(0, 8)
    .map((r) => `${r.parts?.[0]?.network ?? r.network ?? network}:${r.symbol}`)
    .join(',');
  useEffect(() => {
    if (!toWarm) return;
    const queue = toWarm.split(',');
    let live = true;
    const next = async (): Promise<void> => {
      const [on, symbol] = queue.shift()?.split(':') ?? [];
      if (!live || !on || !symbol) return;
      await warmChart(on, symbol);
      return next();
    };
    void next();
    void next();
    return () => {
      live = false;
    };
  }, [toWarm]);
  /** An asset's amount opens where it is held: each network, and what it earns in there. */
  const [tradeOnWhich, setTradeOnWhich] = useState<Row | null>(null);
  // Apart from the row, which stays until the sheet has left: its list would empty on the way out.
  const [whichOpen, setWhichOpen] = useState(false);
  const openAfter = React.useRef<(() => void) | null>(null);
  const openDetails = useCallback((row: Row) => {
    row.parts?.forEach((p) => p.network && void warmChart(p.network, p.symbol));
    setTradeOnWhich(row);
    setWhichOpen(true);
  }, []);
  const tradeRow = useCallback(
    (row: Row): (() => void) | null => {
      // On the network with the most of it; the page has the others to choose.
      const place = placeToTrade(row.parts ?? [row], (part) => !!tradeTarget(part), network);
      return place && tradeFor(place);
    },
    [tradeTarget, tradeFor, network],
  );


  // Category filter, the web's grouping: whichever categories this network's assets use, Crypto
  /**
   * What the Overview lists: the starred assets, plus anything the vault holds at all — dust
   * included, and a token with no price, so no balance is ever missing from the vault's own list.
   *
   * Starring happens on an asset's trade page, and the defaults are the assets any vault is
   * expected to hold. A balance shows whether or not it is starred — money must not be able to
   * disappear from this screen because of a display preference. It used to need $0.10 of value to
   * earn a row, which left a leftover after a send or a sold-down position looking like nothing.
   * The stablecoins, BTC and ETH are seeded starred, so they show even at zero.
   */
  const watch = useWatchLists();
  /** How big the market thinks this asset is. Zero for one the catalog has no figure for, which
   *  sorts it last wherever the cap is the tie-break. */
  const capOf = (symbol: string) => statOf(symbol)?.marketCap ?? 0;
  /**
   * The rows: ANYTHING FUNDED IS ALWAYS SHOWN, whatever was ticked. A balance cannot go missing because of how
   * someone arranged their rows.
   *
   * What is ticked in the Assets list decides the empty ones: which assets are on screen ready
   * to be funded. It starts as the core set, the dollars plus bitcoin and ether, and is the account's to change.
   */
  /**
   * On Tron, an empty TRX row is left off Assets: USDT is what to deposit. A vault holding nothing
   * but TRX pays its activation in TRX, and wrapping it costs about $10, right at the per-operation
   * cap, while USDT costs about $9. So with no TRX in the vault, USDT is the only row asking to be
   * funded. TRX shows again the moment the vault holds any.
   */
  const hideEmptyNative = (r: Row) => isTronNetwork(network) && r.symbol === NATIVE[network].wrapped && r.total === 0;
  /**
   * Empty rows Assets leaves off by default ({quietWhenEmpty}) — unless the owner ticked them in the
   * editor, which is a request to see them. Held, they show as always.
   */
  const hideEmptyDefault = (r: Row, picked: Set<string>) => r.total === 0 && quietWhenEmpty(r.symbol, walletOn) && !picked.has(assetId(r.symbol));
  /**
   * Tron shows only its two assets, TRX and USDT. The wallet shows
   * both even when empty; the vault keeps leaving an empty TRX off ({hideEmptyNative}).
   */
  const tron = isTronNetwork(network);
  const tronAsset = (r: Row) => r.symbol === NATIVE[network].wrapped || r.symbol === 'USDT';
  const assetRows = (): Row[] => {
    const list = watch.lists.find((l) => isAssetsList(l.id));
    const starred = new Set((list?.symbols ?? []).map(assetId));
    const picked = new Set((list?.picked ?? []).map(assetId));
    const visible = tron
      ? rows.filter((r) => tronAsset(r) && (walletOn || !hideEmptyNative(r) || (r.total ?? 0) > 0))
      : watched
      ? rows.filter((r) => (r.total ?? 0) > 0)
      : rows.filter((r) => (starred.has(assetId(r.symbol)) && !hideEmptyNative(r) && !hideEmptyDefault(r, picked)) || (r.total ?? 0) > 0);
    /**
     * "Assets" sorts itself: BIGGEST HOLDING FIRST.
     *
     * The question this list answers is where the money is, and the answer is a ranking — so the
     * list simply is that ranking, rather than an arrangement the user has to build and then
     * maintain as the balances move. It replaces three rules that were each a guess at the same
     * thing: stablecoins first out of the catalog, then funded rows above empty ones, then
     * whatever had been dragged where. It cannot be dragged into another
     * order: a hand-placed row cannot survive in a list that re-sorts every time a price ticks.
     *
     * Value, not amount: 0.4 ETH is a bigger holding than 900 of a token worth a tenth of a cent,
     * and the row's own right-hand figure is the dollar value, so the list is ordered by the
     * number the rows are read down.
     *
     * Equal values are broken by MARKET CAP, the same default the watch lists sort by. That is
     * what orders the empty rows — an asset starred and waiting to be funded has no value to rank,
     * and all of them tie at nothing, so below the holdings the list reads biggest-asset-first
     * instead of in whatever order the catalog happens to list them.
     */
    return [...visible].sort((a, b) => {
      const byValue = (b.usd ?? 0) - (a.usd ?? 0);
      return byValue !== 0 ? byValue : capOf(b.symbol) - capOf(a.symbol);
    });
  };

  // Total portfolio value: every asset (free + yielding + lending).
  const totalUsd = useMemo(() => {
    let sum = 0;
    let any = false;
    rows.forEach((r) => {
      if (r.usd != null) {
        sum += r.usd;
        any = true;
      }
    });
    return any ? sum : null;
  }, [rows]);

  // Holdings distribution for the pie: EVERY asset the vault actually holds, largest first — no
  // dust threshold, so a small position still appears in the legend (its slice may be too thin to
  // see, but it is listed). The total the shares are taken against is the sum of exactly what is
  // shown.
  const distribution = useMemo(() => {
    const held: PieSlice[] = rows
      .filter((r) => (r.usd ?? 0) > 0)
      .map((r) => ({symbol: r.symbol, icon: r.icon, usd: r.usd as number}))
      .sort((a, b) => b.usd - a.usd);
    return {held, total: held.reduce((s, x) => s + x.usd, 0)};
  }, [rows]);



  /**
   * "Upgrade your smart wallet", at the top: the server offers a newer release this app runs, and
   * the app is a minor release ahead of the smart wallet (app 1.3.x on 1.2.x; not 1.2.1 on 1.2.0).
   *
   * An app update reaches the phone on its own; the smart wallet stays on the release it was created
   * or last upgraded on until its owner signs an upgrade. Each release the app is built for adds what
   * the smart wallet can do, and on an older one those parts are off or refused — so the Overview
   * says so where it is seen first, and a tap upgrades it after a confirmation. Only with Auto upgrade off. ✕ hides it until the app is
   * next opened; it is back while the smart wallet is still behind.
   */
  // Tagged with the network and smart wallet it was read for: a switch shows nothing until the new
  // one answers, rather than the last network's card.
  // Tapped, the card upgrades in place: the same confirmation (version jump, what is new, fee, Face
  // ID) and relayed upgrade as Settings › Smart contracts, without going there.
  const upgradeRow = useVaultVersionRow();
  const [upgradeDue, setUpgradeDue] = useState<{key: string; from: string | null; to: string | null} | null>(null);
  const upgradeKey = bal.vault ? `${network}:${bal.vault.toLowerCase()}` : null;
  useFocusEffect(
    useCallback(() => {
      if (walletOn || !bal.vault) {
        setUpgradeDue(null);
        return;
      }
      let live = true;
      const key = `${network}:${bal.vault.toLowerCase()}`;
      checkVaultUpgrade(bal.vault, network)
        .then((u) => {
          if (!live) return;
          // No implementation read: the chain did not answer (or the smart wallet is not activated).
          // Keep what was known for this one, so a failed read does not take the card away.
          if (!u.current) return setUpgradeDue((cur) => (cur?.key === key ? cur : null));
          const due = !!u.latest && !!u.latestVersion && !!u.currentVersion && appAheadOfVault(u.currentVersion);
          setUpgradeDue({key, from: u.currentVersion, to: due ? u.latestVersion : null});
        })
        .catch(() => {});
      return () => {
        live = false;
      };
      // Read again when an upgrade from the card lands, so the card goes.
    }, [walletOn, bal.vault, network, badgeNonce, upgradeRow.confirming]),
  );
  const [upgradeClosedTick, setUpgradeClosedTick] = useState(0);
  // With Auto upgrade on (the default) the next write carries the upgrade in front of it
  // (vault/auto-upgrade), so there is nothing to ask: only a smart wallet set to upgrade by hand.
  useAutoUpgradeVersion((s) => s.v);
  const autoOn = !!bal.vault && autoUpgradeVault(network, bal.vault);
  const showUpgrade =
    !watching && !autoOn && !!upgradeDue?.to && upgradeDue.key === upgradeKey && !UPGRADE_TIP_CLOSED.has(`${upgradeKey}:${upgradeDue.to}`);
  const closeUpgrade = () => {
    if (upgradeKey && upgradeDue?.to) UPGRADE_TIP_CLOSED.add(`${upgradeKey}:${upgradeDue.to}`);
    setUpgradeClosedTick(upgradeClosedTick + 1);
  };
  // The pull spinner belongs to a pull only, never to the first load.
  const anyLoading = bal.loading || pos.loading || (showsAll && all.loading);
  const [pulled, setPulled] = useState(false);
  const refreshing = pulled && anyLoading;
  const onRefresh = useCallback(() => {
    if (showsAll && all.accounts.length) {
      setPulled(true);
      all.refresh();
    }
    // Same guard as the Earn tab: with no vault the hooks start no load, `anyLoading` never moves,
    // and the flag would stay armed to put a spinner on whatever load came next.
    if (!bal.vault) return;
    setPulled(true);
    bal.refresh();
    pos.refresh();
    flows.refresh();
    // What waits for a signature too.
    setBadgeNonce((n) => n + 1);
    // Prices too: a pull that refreshed the balances but left last minute's prices behind moved
    // the amounts and not the values, which reads as a bug.
    refreshPrices(true);
  }, [bal, pos, flows, network, refreshPrices, showsAll, all]);
  React.useEffect(() => {
    if (!anyLoading) setPulled(false);
  }, [anyLoading]);

  // What the card at the top says: every network's, or the one's in front.
  const heroReady = showsAll ? all.ready : ready || showingSnapshot;
  const heroKnown = showsAll ? all.ready && all.known : totalKnown;
  const heroUsd = showsAll ? all.total : totalUsd;

  return (
    <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical
      style={styles.container}
      contentContainerStyle={[styles.content, {paddingTop: 8, paddingBottom: bottomRoom + 16}]}
      contentInset={{top: headerHeight}}
      contentOffset={{x: 0, y: -headerHeight}}
      scrollIndicatorInsets={{top: headerHeight}}
      automaticallyAdjustContentInsets={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.text} colors={[c.accent]} />}>
      {showUpgrade ? (
        <Pressable onPress={upgradeRow.onPress} accessibilityRole="button" style={styles.feeTip}>
          <View style={styles.feeTipIcon}>
            <Svg width={20} height={20} viewBox="0 0 24 24">
              <Path d="M12 19V5M5 12l7-7 7 7" stroke={c.accent} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </Svg>
          </View>
          <View style={styles.feeTipText}>
            <Text style={styles.feeTipTitle}>{t('mobile.home.upgrade_tip_title')}</Text>
            <Text style={styles.feeTipBody}>
              {t(upgradeDue!.from ? 'mobile.home.upgrade_tip_body' : 'mobile.home.upgrade_tip_body_short', {from: upgradeDue!.from ?? '', to: upgradeDue!.to!})}
            </Text>
            <Text style={styles.upgradeTipLink}>{t(upgradeRow.confirming ? 'mobile.settings.vault_upgrading' : 'mobile.home.upgrade_tip_action')}</Text>
          </View>
          <Pressable onPress={closeUpgrade} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('common.close')} style={styles.feeTipClose}>
            <Svg width={14} height={14} viewBox="0 0 24 24">
              <Path d="M6 6l12 12M18 6L6 18" stroke={c.subtext} strokeWidth={2.4} strokeLinecap="round" />
            </Svg>
          </Pressable>
        </Pressable>
      ) : null}
      <Animated.View style={[styles.heroCard, flipStyle]}>
        {/* The figure itself heads the card, no label over it: the pie beside it breaks it down,
            the eye at the far end masks it. */}
        <View style={styles.totalHeader}>
          <View style={styles.totalRow}>
            {hidden ? (
              <Text {...FIT} style={styles.totalValue}>{MASK_TOTAL}</Text>
            ) : !heroReady ? (
              // The figure's own line height, so the card does not jump when it lands.
              <View style={styles.totalLoading}>
                <ActivityIndicator color={c.subtext} />
              </View>
            ) : !heroKnown ? (
              <Text {...FIT} style={styles.totalValue}>—</Text>
            ) : (
              <Text {...FIT} style={styles.totalValue}>{heroUsd != null ? fmtValue(heroUsd) : '—'}</Text>
            )}
            {/* Disabled while balances are hidden: the page would show the very values the eye
                toggle is masking. */}
            <Pressable
              style={styles.distBtn}
              onPress={() => {
                // The page and its Positions start on what is shown here, with the figures just read.
                if (showsAll) {
                  const slots: Parameters<typeof openAllDistribution>[1] = {};
                  for (const a of all.accounts) {
                    if (all.missing.includes(a.network)) continue;
                    const held = all.rows
                      .filter((r) => r.network === a.network && (r.usd ?? 0) > 0)
                      .map((r) => ({symbol: r.symbol, icon: r.icon, usd: r.usd as number}));
                    slots[a.network] = {held, total: held.reduce((sum, x) => sum + x.usd, 0)};
                  }
                  openAllDistribution(account.address ?? null, slots);
                } else openDistribution(network, bal.vault ?? null, distribution.held, distribution.total);
                nav.navigate('Distribution', {vault: bal.vault ?? null, held: distribution.held, total: distribution.total});
              }}
              disabled={hidden || !heroKnown}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityState={{disabled: hidden || !heroKnown}}
              accessibilityLabel={t('mobile.trade.distribution')}>
              <Svg width={24} height={24} viewBox="0 0 24 24">
                {/* Two-tone solid pie: the faint full circle is the whole, the accent sector a slice. */}
                <Circle cx={12} cy={12} r={9} fill={c.subtext} fillOpacity={0.22} />
                <Path d="M12 12 L12 3 A9 9 0 0 1 17.3 19.3 Z" fill={hidden ? c.border : c.accent} />
              </Svg>
            </Pressable>
          </View>
          <View style={styles.totalLabelRow}>
            <Pressable onPress={toggleHidden} hitSlop={10}>
              <EyeIcon off={hidden} color={c.subtext} />
            </Pressable>
            {/* What it did, and for a multisig what waits for this phone's signature. */}
            <Pressable
              onPress={() => nav.navigate('Transactions', toSign > 0 ? {tab: 'waiting'} : undefined)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`${t('mobile.app.transactions')}${toSign > 0 ? `, ${toSign}` : ''}`}>
              <ActionIcon name="history" color={c.subtext} size={22} />
              {toSign > 0 ? (
                <View style={styles.actionBadge}>
                  <Text style={styles.actionBadgeText}>{toSign}</Text>
                </View>
              ) : null}
            </Pressable>
          </View>
        </View>
        {/* The address of the account in front, under the figure, opens Receive: never copied here, where nothing says
            which network to send on. The vault / wallet switch at its other end. */}
        <View style={styles.addressRow}>
          {account.address ? (
            <Pressable onPress={receive} hitSlop={10} style={({pressed}) => [styles.addressHit, pressed && styles.addressPressed]} accessibilityRole="button" accessibilityLabel={`${t('vault.receive')}, ${account.address}`}>
              <Text style={styles.address}>{shortAddress(account.address)}</Text>
              <QrIcon color={c.subtext} size={16} />
            </Pressable>
          ) : bal.readAt ? (
            // Read only: not this phone's to be paid at on this network.
            <Text style={styles.address}>{shortAddress(bal.readAt)}</Text>
          ) : (
            <View />
          )}
          <AccountSwitch network={network} />
        </View>
      </Animated.View>

      {/* Everything under the card fades back in behind its flip; the same gap as the page's own. */}
      <Animated.View style={[styles.below, fadeStyle]}>
      <AssetList
        // Every network's holdings; none anywhere, the rows waiting to be funded here.
        rows={showsAll && (merged.length > 0 || !all.ready || watched) ? merged : assetRows()}
        network={network}
        // Holdings wait with the total, so the rows never show the half-read sum either.
        loading={showsAll ? !all.ready : !ready && !showingSnapshot && !bal.error}
        hidden={hidden}
        statOf={statOf}
        onTrade={tradeRow}
        onDetails={openDetails}
        earnOf={earnTarget}
      />

      </Animated.View>

      <AssetNetworksSheet
        visible={whichOpen}
        row={tradeOnWhich}
        hidden={hidden}
        canTrade={(part) => !!tradeFor(part)}
        onSelect={(part) => {
          const target = tradeTarget(part);
          if (!target) return;
          openAfter.current = target.open;
          // The network is switched while the sheet slides away, a beat in so the slide has started,
          // and the page pushed once it is gone: together they made the push stutter.
          setTimeout(target.prepare, 50);
        }}
        earnOf={(part, leg) => {
          const target = earnTarget(part, leg);
          return (
            target &&
            (() => {
              openAfter.current = target.open;
              setTimeout(target.prepare, 50);
            })
          );
        }}
        onClose={() => setWhichOpen(false)}
        onClosed={() => {
          setTradeOnWhich(null);
          const open = openAfter.current;
          openAfter.current = null;
          open?.();
        }}
      />
      {/* The upgrade card's confirmation: the version jump, what is new, the fee, Face ID. */}
      {upgradeRow.sheet}
    </ScrollView>
  );
}

const makeStyles = (c: Colors) => StyleSheet.create({
  container: {flex: 1, backgroundColor: c.bg},
  content: {flexGrow: 1, padding: 16, gap: 16},
  below: {flexGrow: 1, gap: 16},
  card: {backgroundColor: c.card, borderRadius: 20, padding: 16, gap: 6},
  // Labels only: the selected one is in the primary text colour, the rest grey.
  // Pages keep their own height (no stretch to the tallest neighbour).

  heroCard: {backgroundColor: c.card, borderRadius: 20, padding: 20, gap: 6},
  // An announcement, not a card of the vault's own: tinted in the accent so it reads as news.
  feeTip: {flexDirection: 'row', alignItems: 'flex-start', gap: 12, backgroundColor: c.accentSoft, borderRadius: 20, padding: 16, paddingRight: 36},
  feeTipIcon: {width: 36, height: 36, borderRadius: 18, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center'},
  feeTipText: {flex: 1, gap: 4},
  feeTipTitle: {color: c.text, fontSize: 15, fontWeight: '700'},
  feeTipBody: {color: c.textMuted, fontSize: 13, lineHeight: 18},
  feeTipClose: {position: 'absolute', top: 14, right: 14, padding: 2},
  upgradeTipLink: {color: c.accent, fontSize: 13, fontWeight: '600', marginTop: 2},
  totalHeader: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'},
  address: {color: c.subtext, fontSize: 13, fontFamily: MONO},
  addressHit: {flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1},
  addressPressed: {opacity: 0.6},
  // Clear of the figure above it: the card's own 6 alone left the two reading as one block.
  addressRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 6},
  totalLabelRow: {flexDirection: 'row', alignItems: 'center', gap: 18},
  totalValue: {color: c.text, fontSize: 34, fontWeight: '800'},
  totalLoading: {height: 41, justifyContent: 'center'},
  actionBadge: {position: 'absolute', top: -10, right: -10, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: c.danger, alignItems: 'center', justifyContent: 'center'},
  actionBadgeText: {color: '#fff', fontSize: 12, fontWeight: '700'},
  note: {color: c.subtext, fontSize: 13, paddingVertical: 8},
  err: {color: c.danger, fontSize: 13, paddingVertical: 8},
  // The card carries only the side padding; the rows own their own vertical space, so the first
  // row is not sitting under the card's 16 AND its own 12. The 4 tops it up to the 16 the rest of
  // the app's grouped lists use.
  // The total value and the distribution pie icon beside it, on one line in the hero card.
  totalRow: {flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1},
  distBtn: {flexShrink: 0},

  listCard: {backgroundColor: c.card, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 4},
  list: {gap: 0},
  // Indented to the asset NAME, not its icon: a 28pt icon and the cell's 10pt gap above it.
  legsSheet: {paddingBottom: 8},
  legsCard: {gap: 16},
  legHeadAmt: {color: c.text, fontSize: 17, fontWeight: '700'},
  // Sized to the icon and the name, never to the cell: the gap to its right is the row's.
  badge: {width: 28, height: 28, borderRadius: 14, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center'},
  badgeText: {color: c.subtext, fontSize: 10, fontWeight: '700'},
  chev: {color: c.subtext, fontSize: 18, width: 16, textAlign: 'right'},
  // The card's padding frames the list: the last row (or its open details) adds no bottom padding,
  // so the space below the last asset equals the space above the header.
  depositBtn: {backgroundColor: c.accent, borderRadius: 999, paddingVertical: 10, alignItems: 'center', marginTop: 2},
  depositText: {color: c.onAccent, fontSize: 14, fontWeight: '700'},
});

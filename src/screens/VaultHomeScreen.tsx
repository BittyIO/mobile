import {useAssetShown, useService} from '@/core/services-store';
import {isTronNetwork, NATIVE, NETWORK_FEATURES, type Network} from '@/core/chain';
import {ReceiveDialog} from '@/components/ReceiveDialog';
import {TestCoinsCard} from '@/components/TestCoinsCard';
import {acrossServes} from '@/vault/bridge';
import {FIT} from '@/core/text-scale';
import {useTransparentHeaderInset} from '@/components/header-inset';
import {useBottomTabBarHeight} from '@react-navigation/bottom-tabs';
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
import {MarketRow} from '@/components/MarketRow';
import {TokenIcon} from '@/components/TokenIcon';
import {HoldingRow, MASK} from '@/components/HoldingRow';
import {Amount} from '@/components/Amount';
import {Sheet} from '@/components/Sheet';
import type {PieSlice} from '@/components/PortfolioPie';
import {useNetwork, networkLabel} from '@/core/network-store';
import {useVaultBalances} from '@/vault/useVaultBalances';
import {useSyncFeeReserve} from '@/vault/stableCoinAsGas';
import {useReorder} from '@/components/useReorder';
import {useVaultPositions} from '@/vault/useVaultPositions';
import {useFlows} from '@/vault/useFlows';
import {openAllDistribution, openDistribution} from '@/vault/distribution-store';
import {useAllHoldings} from '@/vault/all-holdings';
import {holdingRows, type HoldingData} from '@/vault/holding-rows';
import {AssetNetworksSheet} from '@/components/AssetNetworksSheet';
import {Leg, PositionLeg} from '@/components/AssetLeg';
import {actOn, useAllNetworks, useShowsAll} from '@/core/network-view';
import {useWatching, useWatchingOn} from '@/vault/watch-only';
import {mergeAssets, mergeLegs} from '@/core/all-networks';
import {warmChart} from '@/components/PriceChart';
import {useWatchMarkets} from '@/vault/useWatchMarkets';
import {usePriceFeed} from '@/vault/usePrices';
import {getLidoUnstake, NO_UNSTAKE, queuedStakeAdapter, queueUnits, type LidoUnstake} from '@/vault/lido';
import {adapterByName, protocolDisplayName} from '@/core/protocols';
import {useMarketStats, type MarketStat, type MarketStatMap} from '@/vault/useMarketStats';

import {fmtValue} from '@/core/prices';
import {fmtNum, displaySymbol, shortAddress} from '@/core/format';
import {CopyAddress} from '@/components/CopyAddress';
import {useActiveAccount} from '@/core/account-mode';
import {AccountSwitch} from '@/components/AccountSwitch';

import {currentCatalog, useAssetCatalog, useCatalogSettled, useCatalogVersion} from '@/core/asset-catalog';
import {assetCategory} from '@/core/assets';
import {assetId, isAssetsList, quietWhenEmpty, unnamedListLabel, useFavorites, useWatchLists, watchListLabel} from '@/core/favorites-store';
import {getFlag, setFlag, getPref, setPref, HIDE_BALANCES, FEE_TIP_DISMISSED, feeTipSeenKey} from '@/core/prefs';
import {GasIcon} from '@/components/GasIcon';
import {useGuardLevel} from '@/vault/guard';
import {useGuardSummary} from '@/vault/all-guards';
import {GuardShield} from '@/components/GuardShield';
import {useVaults} from '@/core/vault-store';
import {useMultisigToSign} from '@/components/MultisigWaiting';
import {useWatchDraft} from '@/core/watch-draft';
import {getPendingChanges} from '@/vault/risk';
import {useColors, useStyles, type Colors} from '@/theme';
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

/** Payees (address book) / Bridge / Send / Receive / History (clock) / Pending (hourglass) action icons. */
function ActionIcon({name, color, size = 22}: {name: 'payees' | 'bridge' | 'send' | 'receive' | 'history' | 'guard' | 'energy'; color: string; size?: number}) {
  const c = {stroke: color, strokeWidth: 2.2, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const};
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {name === 'payees' ? (
        // The address book the vault pays from (lucide book-user).
        <>
          <Path d="M15 13a3 3 0 1 0-6 0" {...c} />
          <Path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20" {...c} />
          <Circle cx={12} cy={8} r={2} {...c} />
        </>
      ) : name === 'bridge' ? (
        // The mark the Bridge tab wore: one node linked out to others, money leaving for another network.
        <>
          <Path d="M5.931 6.936l1.275 4.249m5.607 5.609l4.251 1.275" {...c} />
          <Path d="M11.683 12.317l5.759 -5.759" {...c} />
          <Circle cx={5.5} cy={5.5} r={1.5} {...c} />
          <Circle cx={18.5} cy={5.5} r={1.5} {...c} />
          <Circle cx={18.5} cy={18.5} r={1.5} {...c} />
          <Circle cx={8.5} cy={15.5} r={4.5} {...c} />
        </>
      ) : name === 'send' ? (
        // Out and away: the diagonal arrow wallets use for Send (lucide arrow-up-right).
        <>
          <Path d="M7 17L17 7" {...c} />
          <Path d="M8 7h9v9" {...c} />
        </>
      ) : name === 'receive' ? (
        // In and down: its mirror for Receive (lucide arrow-down-left).
        <>
          <Path d="M17 7L7 17" {...c} />
          <Path d="M16 17H7V8" {...c} />
        </>
      ) : name === 'energy' ? (
        // Energy: TRX staked for it (lucide zap).
        <Path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" {...c} />
      ) : name === 'guard' ? (
        // Guard: the timelock, the two daily limits and what is waiting out the timelock (lucide
        // shield-check; its level's colour once read, see GuardShield).
        <>
          <Path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" {...c} />
          <Path d="m9 12 2 2 4-4" {...c} />
        </>
      ) : (
        <>
          <Circle cx={12} cy={12} r={9} {...c} />
          <Path d="M12 7.5V12l3 2" {...c} />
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
  error: string | null;
  /** A prior complete read or saved snapshot can stay visible beside the read error. */
  showRowsOnError: boolean;
  /** The eye above the total is off: every figure that is the user's own is masked. */
  hidden: boolean;
  /**
   * Draw these rows as a MARKET list — price, day move and cap — rather than as holdings.
   *
   * True for a list of the user's own, false for "Assets". It used to be inferred from `stats`
   * being null, which conflated the layout with the data and meant the holdings rows could not
   * have the day's move at all: the figures were there, withheld because of how the list reads.
   */
  markets: boolean;
  /** Day change and market cap of an asset — see {useMarketStats}. */
  statOf: (symbol: string) => MarketStat | undefined;
  /**
   * Can these rows be picked up and dragged into a new order?
   *
   * Watch lists only. A list someone curated has no order of its own — they chose what is on it,
   * so they choose the sequence — but "Assets" is sorted by what each holding is WORTH, and a
   * hand-placed row in a list that sorts itself is a rule fighting a fact: the balances move on
   * their own, so the row the user dragged to the top leaves it the next time a price does.
   */
  reorder: boolean;
  onTrade: (row: Row) => (() => void) | null;
  /** See {AssetRow}. */
  onDetails: (row: Row) => void;
  earnOf: EarnOf;
  /** The new order, by symbol, once a drag settles. */
  onReorder: (symbols: string[]) => void;
  /** The parent stops scrolling while a row is in hand. */
  onDragging: (active: boolean) => void;
};

/** The assets card for one category: its rows, or the loading / empty / error state. */
const AssetList = React.memo(function AssetList({
  rows,
  network,
  loading,
  error,
  showRowsOnError,
  hidden,
  onTrade,
  onDetails,
  earnOf,
  onReorder,
  onDragging,
  reorder,
  markets,
  statOf,
}: AssetListProps) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const c = useColors();


  // Long press and drag to reorder — see {useReorder}.
  const drag = useReorder({
    items: rows,
    enabled: reorder,
    onReorder: (next) => onReorder(next.map((r) => r.symbol)),
    onDragging,
  });

  return (
    <View style={styles.listCard}>
      {error ? <Text style={styles.err}>{error}</Text> : null}
      {error && !showRowsOnError ? null : loading ? (
        <ActivityIndicator color={c.accent} style={{paddingVertical: 20}} />
      ) : rows.length === 0 ? (
        <Text style={styles.note}>{t('vault.no_assets')}</Text>
      ) : (
        <View style={styles.list}>
          {rows.map((r, i) => {
            const props = drag.rowProps(i);
            return (
              <Animated.View key={r.parts ? `all:${displaySymbol(r.symbol)}` : `${r.network ?? network}:${r.address}`} {...props} style={[drag.from === i && styles.lifted, props.style]}>
                <AssetRow
                  row={r}
                  first={i === 0}
                  hidden={hidden}
                  onTrade={onTrade(r)}
                  onDetails={onDetails}
                  earnOf={earnOf}
                  onHold={drag.onHold(i)}
                  markets={markets}
                  stat={statOf(r.symbol)}
                />
              </Animated.View>
            );
          })}
        </View>
      )}
    </View>
  );
}, sameList);

/**
 * Whether a list would draw the same again: the Overview renders each time one of its many reads lands,
 * and most of those change no row. The rows are built afresh each time, so they are compared one by one,
 * and `statOf` by what it says of them. `onReorder` is left out: the Overview's never goes stale.
 */
function sameList(a: AssetListProps, b: AssetListProps): boolean {
  return (
    a.network === b.network &&
    a.loading === b.loading &&
    a.error === b.error &&
    a.showRowsOnError === b.showRowsOnError &&
    a.hidden === b.hidden &&
    a.markets === b.markets &&
    a.reorder === b.reorder &&
    a.onTrade === b.onTrade &&
    a.onDetails === b.onDetails &&
    a.earnOf === b.earnOf &&
    a.onDragging === b.onDragging &&
    a.rows.length === b.rows.length &&
    a.rows.every((r, i) => r === b.rows[i] && a.statOf(r.symbol) === b.statOf(r.symbol))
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
  onHold,
  markets,
  stat,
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
  /** A long press picks the row up so it can be dragged to a new place in the list. Undefined on
   *  a list that sorts itself — see {AssetList}'s `reorder`. */
  onHold?: () => void;
  /**
   * Show what the asset is doing rather than what is held of it.
   *
   * Off on "Assets", where the question is what you hold. On a list of your own it is the other
   * way round: those are assets you are WATCHING, most of them at a balance of zero, so a column
   * of dashes and another of "$0.00" said nothing at all. Here the row carries price, the day's
   * move and the market cap instead, and no balance at all.
   */
  markets: boolean;
  /** This asset's figures, absent while they load and for anything the catalog has no id for. */
  stat: MarketStat | undefined;
}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const [open, setOpen] = useState(false);
  const afterClose = React.useRef<(() => void) | null>(null);
  // What it earns in. With nothing there is nothing to break down: the amount is no target of its own.
  const legs = useMemo(() => mergeLegs(row.legs, protocolDisplayName), [row.legs]);
  const splittable = legs.length > 0 && (row.total == null || row.total > 0);

  if (markets)
    return (
      <MarketRow
        symbol={row.symbol}
        icon={row.icon}
        price={row.price}
        change24h={stat?.change24h}
        marketCap={stat?.marketCap}
        first={first}
        onPress={() => onTrade?.()}
        onLongPress={onHold}
      />
    );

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
        onPress={() => onTrade?.()}
        onLongPress={onHold}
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
        </ScrollView>
      </Sheet>
    </>
  );
}

/**
 * Whether a testnet's rows have a free USDC or USDT in them; null while that is not read. Not what is in Earn:
 * saved rows can still count a deposit of the testnets' earlier USDC. Coins had and all put in Earn are the
 * server's to know: it gives a wallet some once.
 */
const holdsDollars = (rows: Row[] | null): boolean | null => {
  const dollars = rows?.filter((r) => ['USDC', 'USDT'].includes(displaySymbol(r.symbol))) ?? [];
  if (dollars.some((r) => (r.free ?? 0) > 0)) return true;
  return rows && dollars.every((r) => r.free != null) ? false : null;
};

/** Upgrade cards closed since the app opened, by `${network}:${vault}:${version}`. */
const UPGRADE_TIP_CLOSED = new Set<string>();

export function VaultHomeScreen() {
  const headerHeight = useTransparentHeaderInset();
  const tabBarHeight = useBottomTabBarHeight();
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
  // The wallet's Receive sheet: its address as a QR, to copy or share.
  const [receiveOpen, setReceiveOpen] = useState(false);
  // Whether Receive is one of the action buttons; where it is not, the address opens the sheet.
  const hasReceiveAction = walletOn && isTronNetwork(network);
  const bal = useVaultBalances(network);
  // What the page shows is read where the balances were (`readAt`); what it does goes to `bal.vault`.
  const pos = useVaultPositions(bal.readAt, network);
  const flows = useFlows(bal.readAt, network);
  // Queued changes, counted on the Pending action. Re-read on focus: one call, and a change queued
  // elsewhere (or by someone else holding the key) is exactly what this badge is for.
  const [pendingCount, setPendingCount] = useState(0);
  // Bumped by a pull: the badges below read again with it.
  const [badgeNonce, setBadgeNonce] = useState(0);
  // Guard level 0 (no timelock): Guard gets a red dot, as Send does with no payees.
  const frontLevel = useGuardLevel(bal.vault, network, badgeNonce);
  // With every network on show, Guard's shield is the weakest one's and its count all of theirs, as the
  // page it opens lists them; the network in front's until the server has answered.
  const guards = useGuardSummary(all.accounts, showsAll && !walletOn, badgeNonce);
  const guardLevel = guards?.weakest ?? frontLevel;
  const guardCount = guards?.waiting ?? pendingCount;
  // A multisig vault: requests waiting on this phone's signature, counted on Transactions.
  const activeRef = useVaults((s) => s.vaults.find((v) => v.index === s.activeIndex));
  // On every network on show, as the page it opens lists them (no multisig on Tron).
  const toSign = useMultisigToSign(activeRef, (showsAll ? everyNetwork : [network]).filter((n) => !isTronNetwork(n)), badgeNonce);
  useFocusEffect(
    useCallback(() => {
      if (bal.vault) getPendingChanges(bal.vault, network).then((p) => setPendingCount(p.length));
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
  const bridgeOn = useService('bridge');
  const tradeOn = useService('trade');
  const earnOn = useService('earn');
  const assetShown = useAssetShown();
  const stocksOn = useService('stocks');
  // The keeper sweeps auto-yield around this vault's fee float; this tab is up whenever the app is.
  useSyncFeeReserve(network, bal.vault, bal.balances, catalog);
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
  /**
   * Day change and market cap, for the watch lists.
   *
   * Asked for the whole catalog rather than per list, because the pager renders every list at
   * once and swiping between them must not each time start a request to a metered third party.
   * One answer covers all of them, and it refreshes on the same pull the prices do.
   */
  const marketStats = useMarketStats(network, catalogSymbols, priceNonce);
  /**
   * The seven largest stocks this network trades, as a watch list of their own — once, so a new
   * owner sees that stocks are here at all (see {seedStocks}). Ranked by live market cap, so it
   * waits for the caps to arrive; a network with no stocks gets nothing.
   *
   * Read from THIS network's catalog directly, not the `catalog` state: that one catches up a render
   * after a network switch, and seeding in between gave Arbitrum the previous network's stocks.
   */
  const seedStocks = useFavorites((s) => s.seedStocks);
  const savedLists = useFavorites((s) => s.lists);
  React.useEffect(() => {
    const here = currentCatalog(network);
    const ranked = here
      .filter((a) => assetCategory(a.category) === 'stock')
      .map((a) => ({symbol: a.symbol, cap: marketStats.get(a.symbol)?.marketCap ?? null}))
      .filter((x): x is {symbol: string; cap: number} => x.cap != null && x.cap > 0)
      .sort((x, y) => y.cap - x.cap)
      .slice(0, 7)
      .map((x) => x.symbol);
    if (ranked.length && stocksOn) seedStocks(network, ranked);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network, catalog, catalogSettled, marketStats, savedLists, stocksOn]);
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
  const balanceNotice = bal.error || bal.balances?.failedTokens.length
    ? t('mobile.home.balances_incomplete')
    : null;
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
      // No protocol, no market to trade on (Tron Nile): the row offers no trade. Nor with Trade
      // switched off in Settings › Services.
      if (!tradeOn || !NETWORK_FEATURES[row.network ?? network].defi) return null;
      // Spendable only: USDT all in Yielding or Lending, none free, opened a pair with Max 0 and
      // nothing to buy with. The total counts those positions; the quote needs coins in the vault.
      const on = row.network ?? network;
      const there = on === network ? rows : (all.slotOf(on) ?? []);
      const held = (sym: string) => (there.find((r) => r.symbol === sym)?.free ?? 0) > 0;
      const options = (on === network ? catalog : currentCatalog(on)).filter((a) => a.kind === 'stable').map((a) => a.symbol).filter((s) => s !== row.symbol);
      const quote =
        options.find((s) => s === 'USDT' && held(s)) ??
        options.find((s) => s === 'USDC' && held(s)) ??
        options.find(held) ??
        options.find((s) => s === 'USDC') ??
        options[0];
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
    [rows, catalog, nav, network, tradeOn, all.rows],
  );
  /** A position's own Earn page, on its network; null with Earn switched off in Settings › Services. */
  const earnTarget: EarnOf = useCallback(
    (row, leg) => {
      const on = row.network ?? network;
      const protocol = earnOn ? adapterByName(on, leg.protocol) : null;
      if (!protocol) return null;
      return {
        prepare: () => {
          if (on !== network) actOn(on);
        },
        open: () => nav.navigate('EarnDetail', {protocol, asset: row.address, symbol: row.symbol, name: leg.protocol, lend: leg.kind === 'supplied'}),
      };
    },
    [nav, network, earnOn],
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
  /**
   * Every asset of every network as one row each, for the watch lists: held or not, with each network
   * that has it behind it, so tapping one asks where to trade it. Its price and market figures are the
   * network in front's, or for an asset not there, those of the first network that has it.
   */
  const mainNetworks = useAllNetworks().join(',');
  const catalogVersion = useCatalogVersion();
  const anyRows = useMemo<(Row & {network: Network; parts: Row[]})[]>(() => {
    if (!showsAll) return [];
    const flat = (mainNetworks ? (mainNetworks.split(',') as Network[]) : []).flatMap((n) => {
      const have = new Map((all.slotOf(n) ?? []).map((r) => [r.symbol, r]));
      return currentCatalog(n).map((a): Row & {network: Network} => ({
        ...(have.get(a.symbol) ?? {
          symbol: a.symbol,
          address: a.address,
          free: null,
          yielding: 0,
          lending: 0,
          legs: [],
          earned: 0,
          total: null,
          usd: null,
          price: null,
          stable: a.kind === 'stable',
          category: assetCategory(a.category),
        }),
        icon: a.icon,
        network: n,
      }));
    });
    return mergeAssets(flat, (r) => assetId(r.symbol)) as (Row & {network: Network; parts: Row[]})[];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the version stands for the catalogs
  }, [showsAll, mainNetworks, catalogVersion, all.rows]);
  const inFrontBy = useMemo(() => new Map(catalog.map((a) => [assetId(a.symbol), a.symbol])), [catalog]);
  const listed = useMemo(() => new Set(savedLists.filter((l) => !isAssetsList(l.id)).flatMap((l) => l.symbols.map(assetId))), [savedLists]);
  const elsewhere = new Map(
    anyRows
      .filter((r) => listed.has(assetId(r.symbol)) && !inFrontBy.has(assetId(r.symbol)))
      .map((r) => {
        // The same network whatever is held where, so the figures do not move with a balance.
        const p = [...r.parts].sort((a, b) => mainNetworks.indexOf(a.network!) - mainNetworks.indexOf(b.network!))[0];
        return [assetId(r.symbol), `${p.network}:${p.symbol}`] as const;
      }),
  );
  const markets = useWatchMarkets([...elsewhere.values()], priceNonce);
  const marketOf = (symbol: string) => markets.get(elsewhere.get(assetId(symbol)) ?? '');
  const statOf = (symbol: string): MarketStat | undefined => marketStats.get(inFrontBy.get(assetId(symbol)) ?? symbol) ?? marketOf(symbol);
  const everyRow = anyRows.map((r) => ({...r, price: prices.get(inFrontBy.get(assetId(r.symbol)) ?? '') ?? marketOf(r.symbol)?.price ?? r.price}));

  /** The charts behind the largest holdings, fetched ahead so their Trade pages open drawn. Two at a time. */
  const toWarm = (showsAll ? merged : (rows as (Row & {parts?: Row[]})[]))
    .filter((r) => (r.total ?? 0) > 0)
    .sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0))
    .slice(0, 8)
    .map((r) => `${r.parts?.[0]?.network ?? r.network ?? network}:${r.symbol}`)
    .join(',');
  useEffect(() => {
    if (!toWarm || !tradeOn) return;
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
  }, [toWarm, tradeOn]);
  /** An asset on several networks opens on one of them: which, asked first. */
  const [tradeOnWhich, setTradeOnWhich] = useState<Row | null>(null);
  // Apart from the row, which stays until the sheet has left: its list would empty on the way out.
  const [whichOpen, setWhichOpen] = useState(false);
  const openAfter = React.useRef<(() => void) | null>(null);
  const [whichDetailed, setWhichDetailed] = useState(false);
  const openNetworks = useCallback((row: Row, detailed = false) => {
    setWhichDetailed(detailed);
    row.parts?.forEach((p) => p.network && void warmChart(p.network, p.symbol));
    setTradeOnWhich(row);
    setWhichOpen(true);
  }, []);
  const openDetails = useCallback((row: Row) => openNetworks(row, true), [openNetworks]);
  const tradeRow = useCallback(
    (row: Row): (() => void) | null => {
      const open = (row.parts ?? [row]).map(tradeFor).filter((f) => f != null);
      return open.length > 1 ? () => openNetworks(row) : (open[0] ?? null);
    },
    [tradeFor, openNetworks],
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
  /**
   * Every watch list, and the orders for all of them.
   *
   * The pager renders one page per list, so the per-list hooks (`useAssetOrder`, `useFavoriteSet`)
   * cannot be used here: a hook called once per list changes its call count the moment a list is
   * added or deleted, which React will not have. Reading the whole `order` map once and building a
   * sorter per list from it keeps the hook count fixed whatever the user does.
   */
  const watch = useWatchLists();
  const beginDraft = useWatchDraft((s2) => s2.begin);
  const orders = useFavorites((s) => s.order);
  const saveOrder = useFavorites((s) => s.setOrder);
  /**
   * A drag saves the order of the rows on screen. Rows hidden by Settings › Services, or of assets
   * the network in front does not have, are still on
   * the list, so they go back in where they were — after the row that preceded them — rather than
   * being dropped from the saved order, which would undo the whole arrangement once they reappear.
   */
  const withHidden = (listId: string, visible: string[]): string[] => {
    const list = watch.lists.find((l) => l.id === listId);
    if (!list) return visible;
    const out = visible.map(assetId);
    const ids = list.symbols.map(assetId);
    const hidden = ids.filter((id) => !out.includes(id));
    if (!hidden.length) return out;
    const prev = (orders[listId] ?? []).map(assetId);
    const seq = [...prev.filter((id) => ids.includes(id)), ...ids.filter((id) => !prev.includes(id))];
    for (const h of hidden) {
      let at = -1;
      for (let j = seq.indexOf(h) - 1; j >= 0 && at < 0; j--) at = out.indexOf(seq[j]);
      out.splice(at + 1, 0, h);
    }
    return out;
  };
  /** Through a ref: a list that did not render again still saves with what is known now (see {sameList}). */
  const reorderList = React.useRef<(listId: string, symbols: string[]) => void>(() => {});
  reorderList.current = (listId, symbols) => {
    // The store writes the list it has in front; make it this one (see `activeId`).
    if (listId !== watch.activeId) watch.select(listId);
    saveOrder(withHidden(listId, symbols));
  };
  /** Where this list's rows were dragged to, by asset. Empty until the user has moved one. */
  const rankFor = (listId: string) =>
    new Map((orders[listId] ?? []).map((sym, i) => [assetId(sym), i]));
  /**
   * How a watch list is arranged: BIGGEST MARKET CAP first, unless the user has hand-arranged the
   * whole list.
   *
   * Cap is the default because a watch list is read as a market — the rows carry price, the day's
   * move and the cap, and nothing about the vault — so the useful order is the one every market
   * table uses. It replaces catalog order, which put a $2bn stock above ether for no reason the
   * list could show.
   *
   * A manual drag can override it, but ONLY while it still describes every row on the list. The
   * moment a new asset is starred it is not in that saved order, so the arrangement no longer
   * covers the list and is treated as stale: the whole list — the new asset included — falls back
   * to market cap, which is where someone adding an asset to a MARKET list expects to find it.
   * (Before, a newly starred asset dropped to the end in add order, below the saved block, and
   * read as "sorted by when I added it".) Re-dragging the full list restores a hand order.
   *
   * Caps arrive after the first paint, so a list drawn before they land is in catalog order and
   * re-sorts once when they do.
   */
  /** How big the market thinks this asset is. Zero for one the catalog has no figure for, which
   *  sorts it last wherever the cap is the tie-break. */
  const capOf = (symbol: string) => statOf(symbol)?.marketCap ?? 0;
  const sortFor = (listId: string) => {
    const rank = rankFor(listId);
    return <T extends {symbol: string}>(items: T[]): T[] => {
      // Honour a hand order only while it still names every row — otherwise a new addition has no
      // place in it and the list sorts by cap, so the new row lands in its market-cap position.
      const handArranged = items.length > 0 && items.every((it) => rank.has(assetId(it.symbol)));
      return [...items].sort((a, b) => {
        if (handArranged) {
          const ra = rank.get(assetId(a.symbol)) ?? Infinity;
          const rb = rank.get(assetId(b.symbol)) ?? Infinity;
          if (ra !== rb) return ra < rb ? -1 : 1;
        }
        return capOf(b.symbol) - capOf(a.symbol);
      });
    };
  };
  // A row held for dragging must not also scroll the page under it.
  const [dragging, setDragging] = useState(false);
  /**
   * Hide the assets holding nothing.
   *
   * The list is the watch list plus whatever the vault holds, so a starred asset sits at zero
   * waiting to be funded — useful when setting up, noise once there are a dozen of them. Off by
   * default, and it never hides a balance: only rows that are empty anyway.
   */
  /**
   * The rows, funded ones first.
   *
   * What the vault actually holds is what the screen is for; a starred asset sitting at zero is a
   * placeholder waiting to be funded, and a dozen of them pushed the real balances below the fold.
   * The saved drag order still decides the arrangement WITHIN each group, so an order the user set
   * is kept, not overridden — a row that is dragged while empty simply takes that place once it
   * has a balance. With "hide 0" on every row is funded and the split is a no-op.
   */
  /**
   * The rows one list shows, funded ones first.
   *
   * A user's own list is EXACTLY what was starred onto it and nothing else — that is what makes it
   * worth creating.
   *
   * "Assets" is editable like any other list, with one rule of its own: ANYTHING FUNDED IS
   * ALWAYS SHOWN. A balance cannot go missing because of how someone arranged their rows, so
   * un-starring an asset the vault holds hides it from every other list and not from this one.
   *
   * What starring decides here is the empty rows — which assets are on screen ready to be funded.
   * It starts as the core set (every stablecoin, plus bitcoin and ether, seeded in {loadLists}),
   * because those are what a vault is funded in and what fees are paid from, and a row that is
   * already there is a row someone can act on. From there it is theirs to change.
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
   * Tron has no watch lists: Assets only, and only its two assets, TRX and USDT. The wallet shows
   * both even when empty; the vault keeps leaving an empty TRX off ({hideEmptyNative}).
   */
  const tron = isTronNetwork(network);
  const tronAsset = (r: Row) => r.symbol === NATIVE[network].wrapped || r.symbol === 'USDT';
  const rowsForList = (listId: string): Row[] => {
    const held = isAssetsList(listId);
    const list = watch.lists.find((l) => l.id === listId);
    const starred = new Set((list?.symbols ?? []).map(assetId));
    const picked = new Set((list?.picked ?? []).map(assetId));
    // With every network on show, a list of the user's own is of all of them.
    const from: Row[] = showsAll && !held ? everyRow : rows;
    // Settings › Services: crypto or stock assets switched off are left off every list — unless the
    // account holds some. A balance is never hidden by a display switch, and the total counts all.
    const visible = (tron
      ? rows.filter((r) => tronAsset(r) && (walletOn || !hideEmptyNative(r) || (r.total ?? 0) > 0))
      : watched
      ? rows.filter((r) => (r.total ?? 0) > 0)
      : held
        ? rows.filter((r) => (starred.has(assetId(r.symbol)) && !hideEmptyNative(r) && !hideEmptyDefault(r, picked)) || (r.total ?? 0) > 0)
        : from.filter((r) => starred.has(assetId(r.symbol)))
    ).filter((r) => assetShown(r) || (r.total ?? 0) > 0);
    // A list of the user's own keeps the order they dragged it into: they chose what is on it,
    // so they choose the sequence, and it shows no balance to sort by anyway.
    if (!held) return sortFor(listId)(visible);
    /**
     * "Assets" sorts itself: BIGGEST HOLDING FIRST.
     *
     * The question this list answers is where the money is, and the answer is a ranking — so the
     * list simply is that ranking, rather than an arrangement the user has to build and then
     * maintain as the balances move. It replaces three rules that were each a guess at the same
     * thing: stablecoins first out of the catalog, then funded rows above empty ones, then
     * whatever had been dragged where. Dragging is gone from this list with them (see
     * {AssetList}'s `reorder`) — a hand-placed row cannot survive in a list that re-sorts every
     * time a price ticks, and watching one jump after a refresh reads as the app losing the
     * change rather than as a value ranking doing its job.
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
   * The "no ETH needed" announcement, at the top of an EMPTY vault.
   *
   * A new user's first question is how to pay for gas, and the answer most wallets give — buy ETH
   * first — is the wrong one here: any stablecoin in the vault pays the network fee. So the note
   * says it where the first deposit is decided. Only once every balance has been read (an empty
   * figure mid-load is not an empty vault), and gone as soon as anything arrives.
   *
   * Its ✕ asks how far to close it: "I know" for this vault on this chain, so another empty vault or
   * chain still says it; "Don't show again" for every one.
   */
  const [feeTipNever, setFeeTipNever] = useState(() => getFlag(FEE_TIP_DISMISSED));
  // Bumped by "I know", so the per-vault flag below is read again.
  const [feeTipSeenTick, setFeeTipSeenTick] = useState(0);
  const feeTipKey = bal.vault ? feeTipSeenKey(network, bal.vault) : null;
  const feeTipSeen = useMemo(() => (feeTipKey ? getFlag(feeTipKey) : false), [feeTipKey, feeTipSeenTick]);
  const vaultEmpty = ready && totalKnown && !bal.error && !!bal.vault && distribution.held.length === 0;
  const allEmpty = !showsAll || (all.ready && all.missing.length === 0 && all.rows.length === 0);
  const showFeeTip = !watched && vaultEmpty && allEmpty && !feeTipNever && !feeTipSeen;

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
  const closeFeeTip = () =>
    Alert.alert(t('mobile.home.fee_tip_close_title'), undefined, [
      {
        text: t('mobile.home.fee_tip_i_know'),
        onPress: () => {
          if (feeTipKey) setFlag(feeTipKey, true);
          setFeeTipSeenTick((n) => n + 1);
        },
      },
      {
        text: t('mobile.home.fee_tip_never'),
        onPress: () => {
          setFlag(FEE_TIP_DISMISSED, true);
          setFeeTipNever(true);
        },
      },
    ]);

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
    // The action badges too: Timelock's count, Transactions' to-sign count and Send's payee dot
    // were read only when the page came into view, so a pull left them stale.
    getPendingChanges(bal.vault, network).then((p) => setPendingCount(p.length));
    setBadgeNonce((n) => n + 1);
    // Prices too: a pull that refreshed the balances but left last minute's prices behind moved
    // the amounts and not the values, which reads as a bug.
    refreshPrices(true);
  }, [bal, pos, flows, network, refreshPrices, showsAll, all]);
  React.useEffect(() => {
    if (!anyLoading) setPulled(false);
  }, [anyLoading]);

  /**
   * One page per watch list, swiped sideways — the same pager the Market directory uses for its
   * categories, so the gesture means the same thing in both places.
   *
   * The pager takes the TALLEST page and an animated negative bottom margin pulls whatever follows
   * back up to the page actually showing; without it every list would be as tall as the longest.
   */
  const pagerRef = React.useRef<ScrollView>(null);
  /**
   * The tab row follows the pager.
   *
   * With more lists than fit the line, swiping to one off the right-hand edge left the row showing
   * the lists you had moved away from and no sign of the one you were looking at. Each chip
   * reports its x and width as it lays out, and the row scrolls just far enough to bring the
   * active one fully inside — only when it is actually out of view, so a tap on a visible tab does
   * not drag the row around for no reason.
   */
  const tabsRef = React.useRef<ScrollView>(null);
  const tabBox = React.useRef<Record<string, {x: number; w: number}>>({});
  const tabViewW = React.useRef(0);
  const tabScrollX = React.useRef(0);
  const revealTab = (id: string) => {
    const box = tabBox.current[id];
    const view = tabViewW.current;
    if (!box || view <= 0) return;
    const left = tabScrollX.current;
    const right = left + view;
    // 12 of breathing room, so the chip never ends up flush against the edge it was clipped by.
    if (box.x < left) tabsRef.current?.scrollTo({x: Math.max(0, box.x - 12), animated: true});
    else if (box.x + box.w > right) tabsRef.current?.scrollTo({x: box.x + box.w - view + 12, animated: true});
  };
  const pagerX = React.useRef(new Animated.Value(0)).current;
  const [pageW, setPageW] = useState(0);
  /**
   * Each page's measured height.
   *
   * Keyed by NETWORK and list, not by list alone: the lists are the same on every network but show
   * what each one has, and the pager sizes itself from these numbers, so one network's measurement
   * laid out the next one's pages at the wrong height until they were measured again.
   */
  const [pageH, setPageH] = useState<Record<string, number>>({});
  const hkey = (id: string) => `${network}:${id}`;
  // What the card at the top says: every network's, or the one's in front.
  const heroReady = showsAll ? all.ready : ready || showingSnapshot;
  const heroKnown = showsAll ? all.ready && all.known : totalKnown;
  const heroUsd = showsAll ? all.total : totalUsd;
  const allNotice = all.missing.length ? t('mobile.home.networks_incomplete', {networks: all.missing.map((n) => networkLabel(n, t)).join(', ')}) : null;
  // Tron: the Assets list alone (no watch lists there).
  /**
   * Settings › Services: a watch list whose every asset is switched off and not held — the Stocks
   * list with stock assets off — goes with them, rather than staying as a tab over an empty page.
   * Assets is never hidden, and a list with nothing on it yet is the user's to fill.
   */
  // Asked of every network's assets: a list may hold ones the network in front does not have.
  const shownBySymbol = new Map<string, boolean>();
  const know = (symbol: string, shown: boolean) => shownBySymbol.set(assetId(symbol), shown || !!shownBySymbol.get(assetId(symbol)));
  for (const n of mainNetworks ? (mainNetworks.split(',') as Network[]) : [])
    for (const a of currentCatalog(n)) know(a.symbol, assetShown({category: assetCategory(a.category)}));
  for (const r of showsAll ? all.rows : rows) know(r.symbol, assetShown(r) || (r.total ?? 0) > 0);
  const listShown = (l: (typeof watch.lists)[number]) =>
    isAssetsList(l.id) || !l.symbols.length || l.symbols.some((sym) => shownBySymbol.get(assetId(sym)) ?? true);
  const assetsAlone = tron || watched;
  const pages = assetsAlone ? watch.lists.filter((l) => isAssetsList(l.id)) : watch.lists.filter(listShown);
  // The list in front hidden by a switch: show the first one still shown, without saving that as the
  // choice — turning the switch back brings the user's own selection back with it.
  const activeIdx = Math.max(0, pages.findIndex((l) => l.id === watch.activeId));
  const activeId = pages[activeIdx]?.id ?? watch.activeId;
  const pickList = (id: string) => {
    watch.select(id);
    const i = pages.findIndex((l) => l.id === id);
    if (i >= 0 && pageW > 0) pagerRef.current?.scrollTo({x: i * pageW, animated: true});
    revealTab(id);
  };
  const onPagerSettle = (x: number) => {
    if (pageW <= 0) return;
    const l = pages[Math.max(0, Math.min(pages.length - 1, Math.round(x / pageW)))];
    if (!l) return;
    if (l.id !== activeId) watch.select(l.id);
    revealTab(l.id);
  };
  /**
   * Put the pager back on the active page.
   *
   * A list added or removed while it is mounted leaves it parked on a page that has moved — and so
   * does a change of network, which brings its own lists and its own selection. `pages.length` does
   * not notice that one: both networks can have two lists, and the pager stayed where it was.
   *
   * `pagerX` is set by hand alongside the scroll because the page HEIGHT is interpolated from that
   * value rather than read from the layout, and a programmatic scroll is not guaranteed to emit an
   * onScroll. When it did not, the pager kept the height belonging to whichever page it had been
   * showing — which is how a long watch list ended up clipped to the Assets page's height.
   */
  React.useEffect(() => {
    if (pageW <= 0) return;
    pagerRef.current?.scrollTo({x: activeIdx * pageW, animated: false});
    pagerX.setValue(activeIdx * pageW);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network, pages.length, pageW]);
  const knownH = pages.map((l) => pageH[hkey(l.id)]);
  const allKnown = pages.length > 1 && pageW > 0 && knownH.every((h) => h != null);
  const maxH = allKnown ? Math.max(...(knownH as number[])) : 0;
  const pagerStyle = allKnown
    ? {
        height: maxH,
        marginBottom: pagerX.interpolate({
          inputRange: pages.map((_, i) => i * pageW),
          outputRange: (knownH as number[]).map((h) => h - maxH),
          extrapolate: 'clamp' as const,
        }),
      }
    : undefined;

  return (
    <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical
      // A held row owns the vertical gesture; the page must not scroll out from under it.
      scrollEnabled={!dragging}
      style={styles.container}
      // The bar is translucent and the list runs under it, so the bottom padding has to be the
      // bar's real height or the last row can never be scrolled clear of it.
      contentContainerStyle={[styles.content, {paddingTop: 8, paddingBottom: tabBarHeight + 16}]}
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
      {/* Any of the networks shown being this phone's is enough: its owner can differ on each. */}
      {walletOn || watched ? null : (
        <TestCoinsCard
          key={bal.vault}
          at={
            showsAll
              ? all.accounts.filter((a) => a.isVault).map((a) => ({network: a.network, vault: a.address, holds: holdsDollars(all.slotOf(a.network))}))
              : bal.vault
                ? [{network, vault: bal.vault, holds: holdsDollars(ready || showingSnapshot ? rows : null)}]
                : []
          }
          onGot={showsAll ? all.refresh : bal.refresh}
        />
      )}
      {showFeeTip ? (
        <View style={styles.feeTip} accessibilityRole="summary">
          <View style={styles.feeTipIcon}>
            <GasIcon color={c.accent} size={20} />
          </View>
          <View style={styles.feeTipText}>
            <Text style={styles.feeTipTitle}>{t('mobile.home.fee_tip_title', {coin: NATIVE[network].symbol})}</Text>
            <Text style={styles.feeTipBody}>{t('mobile.home.fee_tip_body')}</Text>
          </View>
          <Pressable onPress={closeFeeTip} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('common.close')} style={styles.feeTipClose}>
            <Svg width={14} height={14} viewBox="0 0 24 24">
              <Path d="M6 6l12 12M18 6L6 18" stroke={c.subtext} strokeWidth={2.4} strokeLinecap="round" />
            </Svg>
          </Pressable>
        </View>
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
          </View>
        </View>
        {/* The address of the account in front on this network (T… on Tron), under the figure; tap
            copies it. The vault / wallet switch at its other end. The only place the address is shown:
            the header carries the vault's name alone. */}
        <View style={styles.addressRow}>
          {account.address ?? bal.readAt ? (
            <CopyAddress
              address={(account.address ?? bal.readAt)!}
              label={shortAddress((account.address ?? bal.readAt)!)}
              textStyle={styles.address}
              iconSize={13}
              // No Receive among the actions (only a Tron wallet has one): the address itself opens
              // the Receive sheet, and the copy icon still just copies.
              onPressText={hasReceiveAction || !account.address ? undefined : () => setReceiveOpen(true)}
            />
          ) : (
            <View />
          )}
          <AccountSwitch network={network} />
        </View>
        <View style={styles.actions}>
          {/* Payees first: sending starts from whom to pay. Bridge after it, where the network has one
              (Across does not serve Tron). */}
          {([
            // The wallet sends as any wallet does — to an address, no payee book (its Send page offers
            // the vault's own address as a one-tap recipient); the vault pays from its book.
            walletOn
              ? {label: t('vault.send'), icon: 'send' as const, onPress: () => nav.navigate('WalletSend')}
              : {label: t('vault.send'), icon: 'payees' as const, onPress: () => nav.navigate('Payees')},
            // The Tron wallet's own address as a QR, after Send: a plain wallet is paid by address.
            ...(hasReceiveAction ? [{label: t('vault.receive'), icon: 'receive' as const, onPress: () => setReceiveOpen(true)}] : []),
            // Wherever Across serves the network: Tron mainnet too (USDT), not Nile, which has no SpokePool.
            ...(bridgeOn && acrossServes(network) ? [{label: t('mobile.bridge.tab'), icon: 'bridge' as const, onPress: () => nav.navigate('Bridge')}] : []),
            {label: t('mobile.app.transactions'), icon: 'history', onPress: () => nav.navigate('Transactions', toSign > 0 ? {tab: 'waiting'} : undefined)},
            // The vault's waiting changes: a wallet has none.
            ...(walletOn ? [] : [{label: t('mobile.vault.guard'), icon: 'guard' as const, onPress: () => nav.navigate('PendingChanges')}]),
          ] as const).map((a) => (
            <Pressable key={a.icon} style={[styles.action, watching && a.icon === 'payees' && styles.actionOff]} disabled={watching && a.icon === 'payees'} onPress={a.onPress}>
              <View style={styles.actionCircle}>
                {/* Guard wears its level's colour, the shield the Guard level page shows beside it. */}
                {a.icon === 'guard' && guardLevel != null ? <GuardShield level={guardLevel} size={24} /> : <ActionIcon name={a.icon} color={c.accent} />}
                {a.icon === 'guard' && guardCount > 0 ? (
                  <View style={styles.actionBadge}>
                    <Text style={styles.actionBadgeText}>{guardCount}</Text>
                  </View>
                ) : null}
                {a.icon === 'history' && toSign > 0 ? (
                  <View style={styles.actionBadge}>
                    <Text style={styles.actionBadgeText}>{toSign}</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.actionLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                {a.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </Animated.View>

      {/* Everything under the card fades back in behind its flip; the same gap as the page's own. */}
      <Animated.View style={[styles.below, fadeStyle]}>
      {/**
        * The lists, scrolling sideways, then "hide 0" pinned at the end.
        *
        * A tap selects, a tap on the one already in front opens the directory to edit what is on
        * it, and the + makes another. The row scrolls on its own so a dozen lists do not squeeze
        * the control beside them; `hide 0` sits outside the scroller because it is about the rows
        * below, not about which list is in front.
        */}
      <View style={styles.listHead}>
        <ScrollView
          ref={tabsRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.tabScroll}
          contentContainerStyle={styles.tabRow}
          keyboardShouldPersistTaps="handled"
          scrollEventThrottle={16}
          onLayout={(e) => (tabViewW.current = e.nativeEvent.layout.width)}
          onScroll={(e) => (tabScrollX.current = e.nativeEvent.contentOffset.x)}>
          {pages.map((l) => {
            const on = assetsAlone || l.id === activeId;
            return (
              <Pressable
                key={l.id}
                style={styles.tabHit}
                accessibilityRole="button"
                onLayout={(e) => {
                  const {x, width} = e.nativeEvent.layout;
                  tabBox.current[l.id] = {x, w: width};
                }}
                /** A tap selects the list; a tap on the one already in front opens it for editing. */
                onPress={() => {
                  if (assetsAlone) return;
                  if (!on) return pickList(l.id);
                  // Shown in front for a hidden one (see `activeId`): the editor opens the store's.
                  if (l.id !== watch.activeId) watch.select(l.id);
                  nav.navigate('Watchlist');
                }}>
                <Text style={[styles.listTitle, on && styles.listTitleOn]}>
                  {watchListLabel(l, unnamedListLabel(watch.lists, l, t))}
                </Text>
              </Pressable>
            );
          })}
          {/* Straight to the list, unnamed. Asking for a name in a sheet first made the first
              thing a new list demanded be the least interesting thing about it — the page it opens
              has the name as a field at the top and the assets underneath, which is where both
              questions actually get answered. */}
          {assetsAlone ? null : (
          <Pressable
            style={styles.tabHit}
            accessibilityRole="button"
            accessibilityLabel={t('mobile.home.new_list')}
            onPress={() => {
              // No list yet: the page opens on a draft and the first tick creates it. Creating it
              // here meant the Overview gained an empty list and, if the visit starred nothing,
              // visibly lost it again on the way back.
              beginDraft();
              nav.navigate('Watchlist');
            }}>
            <Text style={styles.listAdd}>＋</Text>
          </Pressable>
          )}
        </ScrollView>
      </View>
      <View onLayout={(e) => setPageW(e.nativeEvent.layout.width)}>
        {pageW > 0 ? (
          <Animated.ScrollView
            ref={pagerRef as never}
            horizontal
            pagingEnabled
            bounces={false}
            showsHorizontalScrollIndicator={false}
            // One list, nothing to swipe to; and a row held for dragging owns the gesture.
            scrollEnabled={pages.length > 1 && !dragging}
            nestedScrollEnabled
            style={pagerStyle}
            onScroll={Animated.event([{nativeEvent: {contentOffset: {x: pagerX}}}], {useNativeDriver: false})}
            scrollEventThrottle={16}
            onMomentumScrollEnd={(e) => onPagerSettle(e.nativeEvent.contentOffset.x)}>
            {pages.map((l) => (
              <View key={l.id} style={{width: pageW}}>
                <View
                  onLayout={(e) => {
                    // The layout event is recycled before a state updater runs.
                    const h = e.nativeEvent.layout.height;
                    const k = hkey(l.id);
                    setPageH((prev) => (prev[k] === h ? prev : {...prev, [k]: h}));
                  }}>
                  <AssetList
                    // Every network's holdings; none anywhere, the rows waiting to be funded here.
                    rows={showsAll && isAssetsList(l.id) && (merged.length > 0 || !all.ready || watched) ? merged : rowsForList(l.id)}
                    network={network}
                    // Holdings wait with the total, so the rows never show the half-read sum either.
                    // A watch list shows market data, not balances, and does not.
                    loading={isAssetsList(l.id) ? (showsAll ? !all.ready : !ready && !showingSnapshot && !bal.error) : !showsAll && bal.loading && !bal.balances}
                    error={isAssetsList(l.id) ? (showsAll ? allNotice : balanceNotice) : null}
                    showRowsOnError={showsAll || !!bal.balances || showingSnapshot}
                    hidden={hidden}
                    markets={!isAssetsList(l.id)}
                    reorder={!isAssetsList(l.id)}
                    statOf={statOf}
                    onTrade={tradeRow}
                    onDetails={openDetails}
                    earnOf={earnTarget}
                    onReorder={(symbols) => reorderList.current(l.id, symbols)}
                    onDragging={setDragging}
                  />
                </View>
              </View>
            ))}
          </Animated.ScrollView>
        ) : null}
      </View>

      </Animated.View>

      <AssetNetworksSheet
        visible={whichOpen}
        row={tradeOnWhich}
        detailed={whichDetailed}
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
      <ReceiveDialog
        visible={receiveOpen}
        onClose={() => setReceiveOpen(false)}
        vault={account.address ?? null}
        networkLabel={networkLabel(network, t)}
        sub={t(account.kind === 'vault' ? 'mobile.home.your_vault_on' : 'mobile.home.your_wallet_on', {network: networkLabel(network, t)})}
      />
      {/* The upgrade card's confirmation: the version jump, what is new, the fee, Face ID. */}
      {upgradeRow.sheet}
    </ScrollView>
  );
}

const makeStyles = (c: Colors) => StyleSheet.create({
  container: {flex: 1, backgroundColor: c.bg},
  // paddingBottom is set inline from the tab bar's height; see the ScrollView.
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
  address: {color: c.subtext, fontSize: 13},
  // Clear of the figure above it: the card's own 6 alone left the two reading as one block.
  addressRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 6},
  totalLabelRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  totalValue: {color: c.text, fontSize: 34, fontWeight: '800'},
  totalLoading: {height: 41, justifyContent: 'center'},
  actions: {flexDirection: 'row', justifyContent: 'space-around', marginTop: 16, paddingTop: 18, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border},
  // An equal share each, so a long label shrinks rather than pushing the row apart.
  actionOff: {opacity: 0.4},
  action: {flex: 1, alignItems: 'center', gap: 8, minWidth: 0},
  actionCircle: {width: 54, height: 54, borderRadius: 27, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center'},
  actionLabel: {color: c.text, fontSize: 13, fontWeight: '600'},
  actionBadge: {position: 'absolute', top: -2, right: -2, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: c.danger, alignItems: 'center', justifyContent: 'center'},
  actionBadgeText: {color: '#fff', fontSize: 12, fontWeight: '700'},
  note: {color: c.subtext, fontSize: 13, paddingVertical: 8},
  err: {color: c.danger, fontSize: 13, paddingVertical: 8},
  // The card carries only the side padding; the rows own their own vertical space, so the first
  // row is not sitting under the card's 16 AND its own 12. The 4 tops it up to the 16 the rest of
  // the app's grouped lists use.
  /**
   * The row in hand, over the ones it is passing.
   *
   * The negative side margins cancel the card's own padding so the lifted surface runs the whole
   * width of the row, edge to edge. Without them it was inset by 16 on each side and read as a
   * smaller card floating inside the list rather than the row itself being picked up.
   */
  lifted: {
    zIndex: 2,
    elevation: 6,
    marginHorizontal: -16,
    paddingHorizontal: 16,
    backgroundColor: c.cardAlt,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: {width: 0, height: 4},
  },
  // Inset to the cards' own content, not to the page: "Watch list" and "hide 0" line up with
  // "Total value" and the eye in the hero card above, which is the row this one echoes. At 4 they
  // hung off both edges, further out than anything they sit over.
  // The tabs carry their own touch padding (tabHit), so the row is pulled back by the same amount
  // on every side: it sits where it did, and each name is a finger-sized target.
  listHead: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, marginTop: -12, marginBottom: -18},
  // The total value and the distribution pie icon beside it, on one line in the hero card.
  totalRow: {flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1},
  distBtn: {flexShrink: 0},
  // The same weight and colour as "hide 0" across from it: the two ends of this row are both
  // labels on the list below, not a heading over a control. The one in front takes the text
  // colour, which is the only thing distinguishing it — a pill or an underline would make the row
  // heavier than the list it labels.
  listTitle: {color: c.subtext, fontSize: 13, fontWeight: '600'},
  listTitleOn: {color: c.text},
  /**
   * flexShrink lets the scroller give way to "hide 0" rather than pushing it off the row.
   *
   * The gap belongs on the SCROLLER, not inside it: content padding scrolls away with the content,
   * so with enough lists to fill the row the last chip slid right up against "hide 0" and the two
   * read as one run of text. A margin holds the gap open whatever the scroll position; the small
   * padding inside is just so the ＋ is not flush to the edge it scrolls past.
   */
  tabScroll: {flexGrow: 0, flexShrink: 1, marginRight: 18},
  tabRow: {flexDirection: 'row', alignItems: 'center', gap: 0, paddingRight: 4},
  /**
   * A list name's touch area. hitSlop cannot do this: the names sit in a horizontal scroller only
   * as tall as the text, and a touch outside the scroller never reaches them. So the padding is real
   * — 12 above and below, 10 each side (20 between names, where `gap` gave 16) — and listHead
   * takes it back with negative margins.
   */
  tabHit: {paddingVertical: 12, paddingHorizontal: 10},
  // The row's own grey, like the list names and "hide 0" beside it. In accent it was the loudest
  // thing on a line of labels, and the one thing on it nobody needs to find in a hurry.
  listAdd: {color: c.subtext, fontSize: 15, fontWeight: '600'},
  listCard: {backgroundColor: c.card, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 4},
  list: {gap: 0},
  // Indented to the asset NAME, not its icon: a 28pt icon and the cell's 10pt gap above it.
  legsSheet: {gap: 16, paddingTop: 12},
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

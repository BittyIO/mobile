import {isTestnet, type Network} from '@/core/chain';
import {useBottomRoom, useTransparentHeaderInset} from '@/components/header-inset';
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {Pressable, RefreshControl, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {TokenIcon} from '@/components/TokenIcon';
import {Amount} from '@/components/Amount';
import {ProtocolChip} from '@/components/ProtocolIcon';
import {networkLabel, useNetwork} from '@/core/network-store';
import {NetworkIcon} from '@/components/NetworkSwitcher';
import {actOn, useAllNetworks, useShowsAll} from '@/core/network-view';
import {earnAllRows, earnAssets, earnTogether, type EarnAllRow, type EarnAsset} from '@/core/earn-all';
import {assetId} from '@/core/favorites-store';
import {routeApy, useAllApy} from '@/vault/all-apy';
import {useAllHoldings, useWalletsHoldings} from '@/vault/all-holdings';
import {useEarnMenus, useEarnTogether} from '@/vault/earn-menus';
import {usePageWallets} from '@/core/page-wallets';
import {formatUnits} from 'viem';
import {useVaultPositions} from '@/vault/useVaultPositions';
import {useFlows} from '@/vault/useFlows';
import {useVaultBalances} from '@/vault/useVaultBalances';
import {earnedRaw} from '@/vault/flows';
import {usePrices} from '@/vault/usePrices';
import {usdValue} from '@/core/prices';
import {balanceOfSymbol, balanceReadFailed} from '@/vault/read';
import {getLidoUnstake, NO_UNSTAKE, queuedStakeAdapter, queueUnits, type LidoUnstake} from '@/vault/lido';
import {TRON_STAKE} from '@/vault/tron-stake';
import {useOwnerEnergy} from '@/vault/useOwnerEnergy';
import type {Address} from 'viem';
import {fetchProtocolApy, EMPTY_APY, type ProtocolApy} from '@/vault/apy';
import {stakeRoutes as buildStakeRoutes, lendRoutes as buildLendRoutes, type EarnRoute} from '@/vault/earn-routes';
import {fmtNum, displaySymbol} from '@/core/format';
import type {Position} from '@/vault/positions';
import {useColors, useStyles, type Colors} from '@/theme';
import {useT} from '@/i18n';
import {useAssetCatalog} from '@/core/asset-catalog';

const fmt = (v: number | string): string => fmtNum(Number(v));
/**
 * What a position has earned, at most three decimals: +0.235, not +0.23557. The digits past the
 * third change every block and say nothing a glance needs. Cut, not rounded, so it never shows more
 * than was earned; a figure that three decimals would show as 0 keeps its own digits.
 */
const fmtEarned = (v: number | string): string => {
  const n = Number(v);
  if (!(Math.abs(n) < 1)) return fmtNum(n);
  const cut = Math.trunc(n * 1000) / 1000;
  return cut === 0 ? fmtNum(n) : fmtNum(cut);
};

// A deposit/withdraw route — see {EarnRoute}, which this page and the deposit form share.
type Route = EarnRoute;
type Row = {route: Route; pos: Position | null};

/** A catalog row: asset + protocol, its position amount, and inline Deposit/Withdraw. */
export function EarnRow({
  row,
  free,
  amountKnown,
  earned,
  dust,
  queue,
  apy,
  energyRate,
  protocolName,
  first,
  last,
  onOpen,
}: {
  row: Row;
  first: boolean;
  last: boolean;
  /** The vault's free balance of the asset; null while it loads. */
  free: string | null;
  /** Whether the position read has landed; its amount shows as a dash until it has. */
  amountKnown: boolean;
  earned: string | null;
  /** Worth under a cent: the residue a withdrawal leaves, shown as "< 0.01" rather than its digits. */
  dust: boolean;
  /**
   * Lido's withdrawal queue for this row, in ETH: what is still unstaking and what is ready to
   * claim. Neither is in the position any more, nor in the balance until claimed, so without it a
   * withdrawal made the row's money vanish for days. Null for every other route.
   */
  queue: {unstaking: string; claimable: string} | null;
  apy: number | null;
  /** TRON Stake pays energy, not yield: today's energy a day per staked TRX, shown where the APY is. */
  energyRate?: number | null;
  /** Shown as a small logo after the APY when the section mixes protocols (Sky / Lido). */
  protocolName?: string;
  /** Opens this position's own page, where the actions and the explanations live. */
  onOpen: () => void;
}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const {asset} = row.route;
  const amount = row.pos?.formatted ?? '0';
  return (
    <View style={[styles.trWrap, first && styles.trFirst, last && styles.trLast]}>
      {/* The whole row opens the position's own page. It used to expand in place into a strip
          holding a toggle and two buttons, which left no room to say what Auto-Yield does or
          what the rate has been doing — and no room at all once the words were not English. */}
      <Pressable style={styles.trTop} onPress={onOpen}>
        <View style={styles.assetCell}>
          <TokenIcon symbol={asset.symbol} size={30} />
          <View style={styles.assetText}>
            <View style={styles.symLine}>
              <Text style={styles.sym}>{displaySymbol(asset.symbol)}</Text>
              {apy != null ? (
                <View style={styles.apyPill}>
                  <Text style={styles.apyText}>{t('mobile.earn.apy_rate', {rate: apy.toFixed(2)})}</Text>
                </View>
              ) : null}
              {energyRate != null && energyRate > 0 ? (
                <View style={styles.apyPill}>
                  <Text style={styles.apyText}>{t('mobile.earn.energy_rate', {rate: energyRate.toFixed(1)})}</Text>
                </View>
              ) : null}
              {protocolName ? <ProtocolChip name={protocolName} size={14} /> : null}
            </View>
            <Text style={styles.rowSub}>{free != null ? <Amount v={fmt(free)} size={13} color={c.subtext} /> : '—'}</Text>
          </View>
        </View>
        {/* What it has earned on top, the line that changes; under it the amount in the position. */}
        <View style={styles.amtCol}>
          {earned && Number(earned) > 0 ? (
            <Text style={styles.earnedTop}>
              +<Amount v={fmtEarned(earned)} size={15} color={c.success} />
            </Text>
          ) : null}
          <Text style={styles.held}>{!amountKnown ? '—' : dust ? '< 0.01' : <Amount v={fmt(amount)} size={13} color={c.subtext} />}</Text>
          {queue && Number(queue.unstaking) > 0 ? (
            <Text style={styles.queued}>
              {t('vault.unstaking')} <Amount v={fmt(queue.unstaking)} size={12} color={c.subtext} />
            </Text>
          ) : null}
          {queue && Number(queue.claimable) > 0 ? (
            <Text style={[styles.queued, {color: c.success}]}>
              {t('vault.claimable')} <Amount v={fmt(queue.claimable)} size={12} color={c.success} />
            </Text>
          ) : null}
        </View>
      </Pressable>
    </View>
  );
}

/** The card the rows sit in, the same one as the Overview asset list. No column header: the section
 *  title already says what the amount is, and the first row draws no line above itself. */
/** A section card with its title inside as the header row (the Overview's Assets card pattern). */
export function EarnTable({
  title,
  afterTitle,
  right,
  children,
}: {
  title?: string;
  /** Sits right after the title text. */
  afterTitle?: React.ReactNode;
  /** Pushed to the card's right edge (the protocol logo). */
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.tableCard}>
      {title ? (
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>{title}</Text>
          {afterTitle ?? null}
          <View style={styles.secSpacer} />
          {right ?? null}
        </View>
      ) : null}
      <View style={styles.list}>{children}</View>
    </View>
  );
}

/** Every network's positions and markets while the Overview is of all of them; else the chosen one's. */
export function EarnScreen() {
  return useShowsAll() ? <AllNetworksEarn /> : <OneNetworkEarn />;
}

/** The page both share: two sections, pulled to refresh. */
function EarnPage({refreshing, onRefresh, yields, lends, lendName}: {
  refreshing: boolean;
  onRefresh: () => void;
  yields: React.ReactNode;
  lends: React.ReactNode;
  lendName: string | undefined;
}) {
  const bottomRoom = useBottomRoom();
  const headerHeight = useTransparentHeaderInset();
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  return (
    <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical
      style={styles.container}
      // The bar is translucent and the list runs under it, so the bottom padding has to be the
      // bar's real height or the last row can never be scrolled clear of it.
      contentContainerStyle={[styles.content, {paddingTop: 8, paddingBottom: bottomRoom + 16}]}
      contentInset={{top: headerHeight}}
      contentOffset={{x: 0, y: -headerHeight}}
      scrollIndicatorInsets={{top: headerHeight}}
      automaticallyAdjustContentInsets={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.text} colors={[c.accent]} />}>
      {/* Flexible Yield: Sky and Lido share it, so each row carries its protocol after the APY. */}
      <View style={styles.section}>
        <EarnTable title={t('vault.flexible_yield')}>
          {yields}
        </EarnTable>
      </View>

      {/* Flexible Lend: one protocol, named in the header. */}
      <View style={styles.section}>
        <EarnTable title={t('vault.flexible_lend')} right={lendName ? <ProtocolChip name={lendName} size={16} /> : undefined}>
          {lends}
        </EarnTable>
      </View>

    </ScrollView>
  );
}

type AllRow = EarnAllRow<Network, Route>;

/**
 * One asset over every network: what is in it altogether and the rates it is paid. Tapped, it opens a
 * line for each network under it, with that network's rate and part of the total; a line opens its
 * page. An asset on one network alone has no lines, and opens its page itself. Of several accounts, it is
 * what they have together.
 */
function EarnAssetRow({asset, first, last, protocolName, startOpen, queueOf, onOpen}: {
  asset: EarnAsset<Network, Route>;
  first: boolean;
  last: boolean;
  /** Shown as a small logo after the name when the section mixes protocols (Sky / Lido). */
  protocolName?: string;
  startOpen?: boolean;
  queueOf: (row: AllRow) => {unstaking: string; claimable: string} | null;
  onOpen: (row: AllRow) => void;
}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const symbol = asset.rows[0].route.asset.symbol;
  const several = asset.rows.length > 1;
  const [opened, setOpened] = useState(!!startOpen);
  const open = several && opened;
  const apys = asset.rows.flatMap((row) => (row.apy != null ? [row.apy] : []));
  const [low, high] = [Math.min(...apys), Math.max(...apys)];
  const rate = !apys.length ? null : low === high ? high.toFixed(2) : low.toFixed(1) === high.toFixed(1) ? high.toFixed(1) : `${low.toFixed(1)}–${high.toFixed(1)}`;
  // Open, each line says its own.
  const queues = open ? [] : asset.rows.flatMap((row) => queueOf(row) ?? []);
  const unstaking = queues.reduce((n, q) => n + Number(q.unstaking), 0);
  const claimable = queues.reduce((n, q) => n + Number(q.claimable), 0);
  const said = (amount: number, usd: number | null, size: number) =>
    amount > 0 && amount < 0.01 && usd != null && usd < 0.01 ? '< 0.01' : <Amount v={fmt(amount)} size={size} color={c.subtext} />;
  return (
    <View style={[styles.trWrap, styles.assetWrap, first && styles.trFirst, last && styles.trLast]}>
      <Pressable
        style={styles.trTop}
        accessibilityRole="button"
        accessibilityState={several ? {expanded: open} : undefined}
        onPress={() => (several ? setOpened((v) => !v) : onOpen(asset.rows[0]))}>
        <View style={styles.assetCell}>
          <TokenIcon symbol={symbol} size={34} network={several ? undefined : asset.rows[0].network} />
          <View style={styles.assetText}>
            <View style={styles.symLine}>
              <Text style={styles.sym}>{displaySymbol(symbol)}</Text>
              {rate != null ? (
                <View style={styles.apyPill}>
                  <Text style={styles.apyText}>{t('mobile.earn.apy_rate', {rate})}</Text>
                </View>
              ) : null}
              {protocolName ? <ProtocolChip name={protocolName} size={14} /> : null}
            </View>
            <Text style={styles.rowSub}>{asset.free != null ? <Amount v={fmt(asset.free)} size={13} color={c.subtext} /> : '—'}</Text>
          </View>
        </View>
        <View style={styles.amtCol}>
          {asset.earned > 0 ? (
            <Text style={styles.earnedTop}>
              +<Amount v={fmtEarned(asset.earned)} size={15} color={c.success} />
            </Text>
          ) : null}
          <Text style={styles.held}>{asset.amount == null ? '—' : said(asset.amount, asset.queued > 0 ? null : asset.usd, 13)}</Text>
          {unstaking > 0 ? (
            <Text style={styles.queued}>
              {t('vault.unstaking')} <Amount v={fmt(unstaking)} size={12} color={c.subtext} />
            </Text>
          ) : null}
          {claimable > 0 ? (
            <Text style={[styles.queued, {color: c.success}]}>
              {t('vault.claimable')} <Amount v={fmt(claimable)} size={12} color={c.success} />
            </Text>
          ) : null}
        </View>
      </Pressable>
      {open ? (
        <View style={styles.nets}>
          {asset.rows.map((row) => {
            const queue = queueOf(row);
            return (
              <Pressable key={row.network} accessibilityRole="button" style={({pressed}) => [styles.net, pressed && styles.netPressed]} onPress={() => onOpen(row)}>
                <NetworkIcon network={row.network} size={16} />
                <Text style={styles.netName} numberOfLines={1}>
                  {networkLabel(row.network, t)}
                </Text>
                {row.apy != null ? <Text style={styles.netApy}>{t('mobile.earn.apy_rate', {rate: row.apy.toFixed(2)})}</Text> : null}
                <View style={styles.netAmt}>
                  {row.amount == null || row.amount > 0 ? (
                    <Text style={styles.netHeld} numberOfLines={1}>
                      {row.amount == null ? '—' : said(row.amount, row.usd, 12)}
                      {row.earned > 0 ? (
                        <Text style={styles.netEarned}>
                          {' '}+<Amount v={fmtEarned(row.earned)} size={12} color={c.success} />
                        </Text>
                      ) : null}
                    </Text>
                  ) : null}
                  {queue && Number(queue.unstaking) > 0 ? (
                    <Text style={styles.netHeld}>
                      {t('vault.unstaking')} <Amount v={fmt(queue.unstaking)} size={12} color={c.subtext} />
                    </Text>
                  ) : null}
                  {queue && Number(queue.claimable) > 0 ? (
                    <Text style={styles.netEarned}>
                      {t('vault.claimable')} <Amount v={fmt(queue.claimable)} size={12} color={c.success} />
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const MIN_APY_ALL = 0.05;
const NO_WALLETS: ReturnType<typeof usePageWallets> = [];

/**
 * Earn over every network. A deposit on Arbitrum is at the top of the page whichever network is in
 * front; opening a row puts its network there. The amounts are the Overview's ({useAllHoldings}), so
 * the two pages agree. Of one asset, or all of them; of the account in front or of all the wallet's together: both are
 * chosen in its bar (App `earnBar`).
 */
function AllNetworksEarn() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {asset: only, all: every} = useRoute<RouteProp<RootStackParamList, 'AccountEarn'>>().params ?? {};
  const networks = useAllNetworks();
  const together = useEarnTogether(every);
  const offered = usePageWallets();
  const own = useAllHoldings(!together);
  const joined = useWalletsHoldings(together ? offered : NO_WALLETS, networks, together);
  const all = together ? joined : own;
  const menus = useEarnMenus(only);
  const [tick, setTick] = useState(0);
  const rates = useAllApy(useMemo(() => menus.map((m) => ({network: m.network, routes: [...m.stake, ...m.lend]})), [menus]), tick);

  // How much of what is leaving a stake can be claimed already, asked only where something is.
  const leaving = all.accounts
    .flatMap(({network, address, wallet}) => {
      const amount = (all.slotOf(network, wallet) ?? []).flatMap((r) => r.legs).reduce((s, l) => s + (l.kind === 'unstaking' ? l.amount : 0), 0);
      return amount > 0 ? [`${network}:${address}:${amount}`] : [];
    })
    .join(',');
  const [queues, setQueues] = useState<Record<string, LidoUnstake>>({});
  useEffect(() => {
    let live = true;
    for (const id of leaving ? leaving.split(',') : []) {
      const [network, address] = id.split(':') as [Network, Address];
      const adapter = queuedStakeAdapter(network)?.protocol;
      if (!adapter) continue;
      getLidoUnstake(address, adapter, network)
        .then((v) => live && setQueues((q) => ({...q, [`${network}:${address}`]: v})))
        .catch(() => {});
    }
    return () => {
      live = false;
    };
  }, [leaving, tick]);
  const queueOf = (row: AllRow) => {
    if (row.queued <= 0) return null;
    const units = queueUnits(row.network);
    const each = (row.of ?? [row]).flatMap((r) => {
      if (r.queued <= 0) return [];
      const at = all.accounts.find((a) => a.network === r.network && a.wallet === r.wallet);
      const q = at && queues[`${at.network}:${at.address}`];
      return q ? [{unstaking: Number(formatUnits(q.unstaking, units)), claimable: Number(formatUnits(q.claimable, units))}] : [{unstaking: r.queued, claimable: 0}];
    });
    return {unstaking: String(each.reduce((n, q) => n + q.unstaking, 0)), claimable: String(each.reduce((n, q) => n + q.claimable, 0))};
  };

  /** Its page, on the network in front: of the account in front, or of all of them as this one is. */
  const openOne = (row: AllRow) => {
    actOn(row.network);
    const {protocol, asset, name, kind} = row.route;
    nav.navigate('EarnDetail', {protocol, asset: asset.address, symbol: asset.symbol, name, lend: kind === 'lending', all: together});
  };
  const loading = all.loading || rates.loading;
  const [pulled, setPulled] = useState(false);
  useEffect(() => {
    if (!loading) setPulled(false);
  }, [loading]);
  const {refresh} = all;
  const onRefresh = () => {
    setPulled(true);
    setTick((n) => n + 1);
    refresh();
  };

  const render = (kind: 'stake' | 'lend', empty: string) => {
    const rows = earnAllRows(
      menus.flatMap((m) =>
        (together ? offered.map((w) => w.index) : [undefined]).map((wallet) => ({
          network: m.network,
          wallet,
          routes: m[kind],
          held: all.slotOf(m.network, wallet),
          has: all.accounts.some((a) => a.network === m.network && a.wallet === wallet),
          apy: (r: Route) => routeApy(rates.apyOn(m.network), r),
        })),
      ),
      MIN_APY_ALL,
    );
    if (rows.length === 0) return <Text style={styles.empty}>{empty}</Text>;
    return earnAssets(together ? earnTogether(rows) : rows, assetId).map((asset, i, assets) => (
      <EarnAssetRow
        // Anew for another choice: of one asset, its networks are there to see at once.
        key={`${asset.id}:${only ?? ''}:${together}`}
        startOpen={!!only}
        asset={asset}
        first={i === 0}
        last={i === assets.length - 1}
        protocolName={kind === 'stake' ? asset.rows[0].route.name : undefined}
        queueOf={queueOf}
        onOpen={openOne}
      />
    ));
  };

  return (
    <EarnPage
      refreshing={pulled && loading}
      onRefresh={onRefresh}
      yields={render('stake', t('mobile.earn.no_yield_markets'))}
      lends={render('lend', t('mobile.earn.no_lend_markets'))}
      lendName={menus.flatMap((m) => m.lend)[0]?.name}
    />
  );
}

function OneNetworkEarn() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const network = useNetwork((s) => s.network);
  const assets = useAssetCatalog(network);
  const bal = useVaultBalances(network);
  const pos = useVaultPositions(bal.readAt, network);
  // The staking queue (Lido's, or TRON Stake's unstake), read from the chain as the Overview and the
  // detail page do. Re-read whenever the positions do, so an unstake or a claim shows here without a
  // second pull.
  const lidoAdapter = queuedStakeAdapter(network)?.protocol ?? null;
  const [lidoQueue, setLidoQueue] = useState<{key: string; v: LidoUnstake} | null>(null);
  const queueKey = bal.readAt && lidoAdapter ? `${network}:${bal.readAt.toLowerCase()}` : '';
  useEffect(() => {
    if (!bal.readAt || !lidoAdapter) return;
    let live = true;
    const key = `${network}:${bal.readAt.toLowerCase()}`;
    getLidoUnstake(bal.readAt as Address, lidoAdapter, network)
      .then((v) => live && setLidoQueue({key, v}))
      .catch(() => live && setLidoQueue((q) => (q?.key === key ? q : {key, v: NO_UNSTAKE})));
    return () => {
      live = false;
    };
  }, [bal.readAt, network, lidoAdapter, pos.positions]);
  const queueFor = (route: Route): {unstaking: string; claimable: string} | null => {
    if (!lidoAdapter || route.protocol.toLowerCase() !== lidoAdapter.toLowerCase()) return null;
    if (!lidoQueue || lidoQueue.key !== queueKey) return null;
    const units = queueUnits(network);
    return {unstaking: formatUnits(lidoQueue.v.unstaking, units), claimable: formatUnits(lidoQueue.v.claimable, units)};
  };
  // TRON Stake's rate: energy, read with the positions so a pull refreshes it too.
  const energy = useOwnerEnergy(network, pos.positions);
  const flows = useFlows(bal.readAt, network);
  const prices = usePrices(network, 0, useMemo(() => assets.map((a) => a.symbol), [assets]));
  // Auto-Yield routes: lowercased asset address → configured protocol (zero = off).
  const [apy, setApy] = useState<ProtocolApy>(EMPTY_APY);

  // Route catalog: which adapters accept which assets — see {earn-routes}, which the deposit form
  // reads too. Rows render from these so the whole menu shows by default.
  const stakeRoutes = useMemo<Route[]>(() => buildStakeRoutes(network, assets), [network, assets]);
  const lendRoutes = useMemo<Route[]>(() => buildLendRoutes(network, assets), [network, assets]);

  // The protocols behind each section, shown at the right of its header.
  const lendNames = useMemo(() => Array.from(new Set(lendRoutes.map((r) => r.name))), [lendRoutes]);

  const apyFor = (r: Route): number | null =>
    apy.protocolApy.get(r.protocol.toLowerCase()) ?? apy.assetApy.get(r.asset.address.toLowerCase()) ?? null;

  // A market paying nothing is not worth a row, unless the vault already holds a position there (it
  // still needs the Withdraw button). An APY that has not loaded yet is unknown, not zero, so it stays.
  // "Nothing" includes dust: Aave's cbBTC on Base pays under 0.01%, which is 0 to a depositor.
  // Not on a testnet: its markets often pay nothing for want of borrowers, and are there to be tried.
  const MIN_APY = isTestnet(network) ? 0 : 0.05;
  const rowsFor = (routes: Route[]): Row[] =>
    routes
      .map((route) => ({
        route,
        pos:
          pos.positions.find(
            (p) => p.protocol.toLowerCase() === route.protocol.toLowerCase() && p.asset.toLowerCase() === route.asset.address.toLowerCase(),
          ) ?? null,
      }))
      .filter((row) => {
        const a = apyFor(row.route);
        const q = queueFor(row.route);
        const queued = !!q && (Number(q.unstaking) > 0 || Number(q.claimable) > 0);
        return a === null || a >= MIN_APY || Number(row.pos?.formatted ?? '0') > 0 || queued;
      })
      /**
       * Stablecoins lead every section, as they do on the Overview.
       *
       * The order was whatever the route catalog happened to build: Lido's WETH before Sky's USDC
       * under Flexible Yield, and the asset list's own order under Flexible Lend, which puts WETH
       * and WBTC above both dollars. Earning on a dollar is the thing almost everyone is here for,
       * and it was the row furthest down. `sort` is stable, so within each group the catalog order
       * is untouched.
       */
      .sort((x, y) => Number(y.route.asset.kind === 'stable') - Number(x.route.asset.kind === 'stable'));

  /**
   * Earned, on a position still worth more than a dollar.
   *
   * A withdrawal never quite empties a position — interest accrues between the read and the call —
   * so a route the owner has left still holds dust, and the lifetime earned beside a balance of
   * nothing reads as money still at work. The lifetime total lives on the detail page instead.
   * Unpriced is unknown, and shows nothing until the price arrives (a dollar is a dollar).
   */
  const MIN_EARNED_ROW_USD = 1;
  const valueOf = (row: Row): number | null => {
    const amount = Number(row.pos?.formatted ?? 0);
    return row.route.asset.kind === 'stable' ? amount : usdValue(amount, row.route.asset.symbol, prices);
  };
  /** Under a cent, and under 0.01 of the token too, so "< 0.01" is true of the amount it replaces. */
  const isDust = (row: Row): boolean => {
    const v = valueOf(row);
    const amount = Number(row.pos?.formatted ?? 0);
    return v != null && v > 0 && v < 0.01 && amount < 0.01;
  };
  const earnedFor = (row: Row): string | null => {
    const p = row.pos;
    if (!p || !flows.flows) return null;
    const value = valueOf(row);
    if (value == null || value <= MIN_EARNED_ROW_USD) return null;
    const raw = earnedRaw(p, flows.flows, network);
    return raw != null ? formatUnits(raw, p.decimals) : null;
  };
  // Null while the balances are still loading — the row shows a dash rather than 0.
  const freeFor = (symbol: string): string | null =>
    bal.balances && !balanceReadFailed(bal.balances, symbol) ? balanceOfSymbol(bal.balances, symbol) : null;







  // Live APY: Aave per lend asset, Sky/Lido per staking adapter. Re-read on network/route change,
  // and on a pull — `apyTick` is what a pull bumps, since the rates move on their own.
  const [apyTick, setApyTick] = useState(0);
  const [apyLoading, setApyLoading] = useState(false);
  useEffect(() => {
    let live = true;
    setApyLoading(true);
    fetchProtocolApy({
      network,
      aaveAssets: lendRoutes.map((r) => r.asset.address),
      skyProtocols: [...new Set(stakeRoutes.filter((r) => r.name === 'Sky').map((r) => r.protocol))],
      lidoProtocols: [...new Set(stakeRoutes.filter((r) => r.name === 'Lido').map((r) => r.protocol))],
    })
      .then((a) => live && setApy(a))
      .catch(() => {})
      .finally(() => live && setApyLoading(false));
    return () => {
      live = false;
    };
  }, [network, stakeRoutes, lendRoutes, apyTick]);

  // APY for a row: Sky/Lido set a single per-adapter rate; Aave a per-asset rate. Check the per-adapter
  // one FIRST — an asset like USDC is both a Sky and an Aave market, so a Sky row must not grab Aave's rate.
  // Owner: route this asset's idle balance into `r.protocol` (on), or clear it (off). One route per asset,
  // so turning one on turns any other off — the contract stores a single route per asset.

  // The pull spinner belongs to a pull only, never to the first load.
  const anyLoading = pos.loading || apyLoading;
  const [pulled, setPulled] = useState(false);
  const refreshing = pulled && anyLoading;
  const onRefresh = useCallback(() => {
    /**
     * Nothing to refresh means nothing to spin for.
     *
     * `refreshing` is `pulled && anyLoading`, and the flag is cleared by an effect watching
     * `anyLoading` fall. With no vault yet the hooks below start no load at all, so `anyLoading`
     * never moves, the effect never runs, and `pulled` stays armed — after which the NEXT load,
     * whenever it came, wore a pull spinner the user never asked for and kept it until it finished.
     *
     * The rates are the exception: they belong to the markets, not to a vault, so a pull re-reads
     * them with or without one.
     */
    setApyTick((n) => n + 1);
    setPulled(true);
    if (!bal.readAt) return;
    pos.refresh();
    flows.refresh();
  }, [pos, flows, bal.readAt]);
  useEffect(() => {
    if (!anyLoading) setPulled(false);
  }, [anyLoading]);

  const renderRows = (routes: Route[], empty: string, showProtocol = false, lend = false) => {
    const rows = rowsFor(routes);
    if (rows.length === 0) return <Text style={styles.empty}>{empty}</Text>;
    return rows.map((row, i) => {
      const key = `${row.route.protocol}-${row.route.asset.address}`;
      return (
      <EarnRow
        key={key}
        first={i === 0}
        last={i === rows.length - 1}
        row={row}
        free={freeFor(row.route.asset.symbol)}
        // A read that failed left no positions: unknown, a dash, never a 0 that says nothing is there.
        amountKnown={(!pos.loading && !pos.error) || pos.positions.length > 0}
        earned={earnedFor(row)}
        dust={isDust(row)}
        queue={queueFor(row.route)}
        apy={apyFor(row.route)}
        energyRate={row.route.name === TRON_STAKE ? energy?.perTrxPerDay ?? null : undefined}
        protocolName={showProtocol ? row.route.name : undefined}
        onOpen={() =>
          nav.navigate('EarnDetail', {
            protocol: row.route.protocol,
            asset: row.route.asset.address,
            symbol: row.route.asset.symbol,
            name: row.route.name,
            lend,
          })
        }
      />
      );
    });
  };

  return (
    <EarnPage
      refreshing={refreshing}
      onRefresh={onRefresh}
      yields={renderRows(stakeRoutes, t('mobile.earn.no_yield_markets'), true)}
      lends={renderRows(lendRoutes, t('mobile.earn.no_lend_markets'), false, true)}
      lendName={lendNames[0]}
    />
  );
}

const makeStyles = (c: Colors) => StyleSheet.create({
  container: {flex: 1, backgroundColor: c.bg},
  // paddingBottom is set inline from the tab bar's height; see the ScrollView.
  content: {flexGrow: 1, padding: 16, gap: 20},
  section: {gap: 0},
  empty: {color: c.subtext, fontSize: 13, paddingTop: 12, paddingBottom: 4},
  // solid card matching the Overview/Trade surfaces (c.card), header row + hairline-separated rows.
  // Same card as the Overview asset list: the card carries the padding, the header sits inside it,
  // and every row draws a hairline on its top edge (one under the header, one between rows, none
  // trailing the last).
  /**
   * 20 at the top, 16 everywhere else.
   *
   * Both tabs open with 8pt of page padding under the header, so the first line of text sits at
   * 8 + the card's own top padding. The Overview's hero pads 20 and this card padded 16, which
   * put "Flexible Yield" four points higher than "Total value" on the tab next to it — not
   * enough to look deliberate, just enough to look wrong. The sides stay at 16, which is what
   * every other card in the app uses; only the hero is inset further.
   */
  tableCard: {backgroundColor: c.card, borderRadius: 20, padding: 16, paddingTop: 20, gap: 6},
  cardHeader: {flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border},
  cardTitle: {color: c.subtext, fontSize: 13, fontWeight: '600'},
  list: {gap: 0},
  trWrap: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingVertical: 12, gap: 10},
  // The card's own padding frames the list, so the first row adds no top padding and the last no
  // bottom padding: the space above the first row equals the space below the last.
  trFirst: {borderTopWidth: 0},
  trLast: {paddingBottom: 0},
  trTop: {flexDirection: 'row', alignItems: 'center'},
  assetCell: {flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1},
  assetText: {gap: 2},
  symLine: {flexDirection: 'row', alignItems: 'center', gap: 8},
  apyPill: {backgroundColor: c.successSoft, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2},
  apyText: {color: c.success, fontSize: 12, fontWeight: '700'},
  sym: {color: c.text, fontSize: 15, fontWeight: '600'},
  rowSub: {color: c.subtext, fontSize: 13, marginTop: 2},
  amtCol: {alignItems: 'flex-end', minWidth: 64},
  queued: {color: c.subtext, fontSize: 12, fontVariant: ['tabular-nums'], marginTop: 1},
  earnedTop: {color: c.success, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums']},
  held: {color: c.subtext, fontSize: 13, fontVariant: ['tabular-nums'], marginTop: 1, textAlign: 'right'},
  secSpacer: {flex: 1},
  assetWrap: {gap: 4},
  // A panel of its own colour, as the Overview's sheet opens a row, set in from the card on every side.
  nets: {marginTop: 8, marginBottom: 4, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, backgroundColor: c.cardAlt},
  net: {flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, paddingVertical: 6},
  netPressed: {opacity: 0.6},
  netName: {color: c.subtext, fontSize: 13, flexShrink: 1},
  netApy: {color: c.success, fontSize: 12, fontWeight: '600'},
  netAmt: {flex: 1, alignItems: 'flex-end'},
  netHeld: {color: c.subtext, fontSize: 12, fontVariant: ['tabular-nums']},
  netEarned: {color: c.success, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums']},
});

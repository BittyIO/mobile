import React, {useCallback, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View} from 'react-native';
import {UnderSwipe} from '@/components/SideSwipe';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import Svg, {Circle, Path} from 'react-native-svg';
import type {RootStackParamList} from '@/App';
import {assetId} from '@/core/favorites-store';
import {AccountRow} from '@/components/AccountRow';
import {AssetList, EyeIcon} from '@/components/AssetList';
import {AssetNetworksSheet} from '@/components/AssetNetworksSheet';
import {EditWidgets} from '@/components/EditWidgets';
import {HomeLoading} from '@/components/HomeLoading';
import {WalletCards} from '@/components/HomeWidgets';
import {QuickActions} from '@/components/QuickActions';
import {Notifications} from '@/components/Notifications';
import {UpgradeCard} from '@/components/UpgradeCard';
import {WatchWidget, type WatchedOn} from '@/components/WatchWidget';
import {useBottomRoom, useTransparentHeaderInset} from '@/components/header-inset';
import {useWalletMode, walletNumber} from '@/core/account-mode';
import {mergeAssets, placeToTrade} from '@/core/all-networks';
import {currentCatalog, useCatalogVersion} from '@/core/asset-catalog';
import {NETWORK_FEATURES, type Network} from '@/core/chain';
import {displaySymbol} from '@/core/format';
import {useHomeView, useHomeWaits} from '@/core/home-view';
import {firstRows, useHomeOne, useWidgetOptions, widgetOptions, widgetSections, withDollars, worthShowing, type HomeWidget} from '@/core/home-widgets';
import {useWidgetsOf} from '@/core/widgets-of';
import {useNetwork} from '@/core/network-store';
import {actOn, useAllNetworks} from '@/core/network-view';
import {getFlag, HIDE_BALANCES, setFlag} from '@/core/prefs';
import {fmtValue} from '@/core/prices';
import {adapterByName} from '@/core/protocols';
import {FIT} from '@/core/text-scale';
import {useVaults, vaultLabel, walletKeyOf} from '@/core/vault-store';
import {useWalletsHoldings} from '@/vault/all-holdings';
import {useBestEarn} from '@/vault/best-earn';
import {emptyDollars} from '@/vault/empty-dollars';
import {openGroupDistribution} from '@/vault/distribution-store';
import type {HoldingData} from '@/vault/holding-rows';
import {quoteFor, tradePlace} from '@/vault/quote-for';
import {useWallet} from '@/wallet/store';
import {pickWallet} from '@/screens/WalletListScreen';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

const none = () => undefined;

/**
 * Home: what the wallet in front holds, all its accounts together or one of them, chosen at the top left (core/home-view): the total, and
 * one row an asset, on every network. The avatar at the top left moves to another wallet.
 *
 * Under the total the widgets it was given (EditWidgets), each one section and no more; one account has its own, and under its total its
 * address (AccountRow).
 *
 * With several accounts an asset opens on where it is held, which account and which network, and from there on Trade or Earn.
 */
export function OverviewScreen() {
  return useHomeWaits((s) => s.on) ? <HomeLoading /> : <Home />;
}

function Home() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const headerHeight = useTransparentHeaderInset();
  const bottomRoom = useBottomRoom();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const network = useNetwork((s) => s.network);
  const networks = useAllNetworks();
  const normal = useWalletMode(network);
  // `id`: whose widgets. A wallet's only account is as one chosen.
  const {accounts: wallets, group, id} = useHomeView(normal);
  const lone = wallets.length === 1;
  const kept = useWidgetsOf(id);
  // One account needs no card of accounts.
  const widgets = useMemo(() => (lone ? kept.filter((w) => w !== 'wallets') : kept), [lone, kept]);
  const all = useWalletsHoldings(wallets, networks, true);
  const vaults = useVaults((s) => s.vaults);

  const [hidden, setHidden] = useState(() => getFlag(HIDE_BALANCES));
  const toggleHidden = () => {
    setFlag(HIDE_BALANCES, !hidden);
    setHidden(!hidden);
  };

  // By what an asset is worth on all of them together, not on each.
  const merged = useMemo(() => mergeAssets(all.rows, (r) => `${r.category}|${displaySymbol(r.symbol)}`), [all.rows]);
  const chosen = useWidgetOptions((s) => s.of[id]);
  const {rows: most, hideSmall} = widgetOptions(chosen, 'assets');
  // USDC and USDT even with none: for the wallet in front if it is this phone's to use, else the first that is.
  const front = useVaults((s) => s.activeIndex);
  const usable = wallets.filter((w) => !vaults.find((v) => v.index === w.index)?.watch);
  const saver = (usable.find((w) => w.index === front) ?? usable[0] ?? wallets[0])?.index;
  const at = networks.join(',');
  const catalogs = useCatalogVersion();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `at` and the version stand for the networks and their catalogs
  const empty = useMemo(() => (saver == null ? [] : emptyDollars(networks, saver)), [at, catalogs, saver]);
  const rows = useMemo(() => withDollars(firstRows(hideSmall ? worthShowing(merged) : merged, most), merged, empty), [merged, hideSmall, most, empty]);
  const known = all.ready && all.known;

  const toFront = (index: number) => {
    const {vaults: list, activeIndex} = useVaults.getState();
    if (walletKeyOf(activeIndex, list) === walletKeyOf(index, list)) return;
    const address = wallets.find((w) => w.index === index)?.address;
    if (normal && address) pickWallet(address, index);
    else useWallet.getState().selectVault(index);
  };
  /** The wallet a row is of comes in front, on the row's network: what is opened next is about that one. */
  const inFront = (part: HoldingData) => {
    if (part.wallet != null) toFront(part.wallet);
    actOn(part.network);
  };
  /** Its wallet has Trade or Earn on. */
  const quoteOf = (part: HoldingData): string | null => {
    const on = part.network;
    if (!on || part.wallet == null || !NETWORK_FEATURES[on].defi) return null;
    const free = (sym: string) => (all.rows.find((r) => r.network === on && r.wallet === part.wallet && r.symbol === sym)?.free ?? 0) > 0;
    return quoteFor(part.symbol, currentCatalog(on), free);
  };

  const [asset, setAsset] = useState<HoldingData | null>(null);
  // Apart from the row, which stays until the sheet has left: its list would empty on the way out.
  const [open, setOpen] = useState(false);
  const then = useRef<(() => void) | null>(null);
  const show = useCallback((row: HoldingData) => {
    setAsset(row);
    setOpen(true);
  }, []);
  const openTrade = (part: HoldingData) => {
    const quote = quoteOf(part);
    if (quote) nav.navigate('TradePair', {base: part.symbol, quote});
  };
  // Trade opens on it in the wallet that holds the most, and has the others to choose.
  const traded = useRef<(row: HoldingData) => void>(() => {});
  traded.current = (row) => {
    const place = placeToTrade(row.parts ?? [], (p) => !!quoteOf(p), network);
    if (!place) return show(row);
    inFront(place);
    openTrade(place);
  };
  /** An asset of the Watch list, held or not: Trade on it, as from Search. */
  const tradeWatched = (on: WatchedOn[]) => {
    const inOrder = [...wallets].sort((a, b) => Number(b.index === front) - Number(a.index === front));
    const place = tradePlace(
      on.filter((p) => NETWORK_FEATURES[p.network].defi),
      {wallets: inOrder.map((w) => w.index), held: all.rows, catalogOf: (p) => currentCatalog(p.network), front: network},
    );
    if (!place) return;
    toFront(place.wallet);
    actOn(place.part.network);
    nav.navigate('TradePair', {base: place.part.asset.symbol, quote: place.quote});
  };
  const onTrade = useCallback((row: HoldingData) => () => traded.current(row), []);
  /** Done as the sheet slides away, a beat in; the page after it has gone. */
  const leave = (part: HoldingData, go: () => void) => {
    // Again just before the page opens: the network in front can have been put back meanwhile (FrontNetwork).
    then.current = () => {
      inFront(part);
      go();
    };
    setTimeout(() => inFront(part), 50);
  };
  const nameOf = (index?: number): string | undefined => {
    const v = vaults.find((x) => x.index === index);
    if (!v) return undefined;
    return normal ? t('mobile.account.wallet_n', {n: walletNumber(v, vaults)}) : vaultLabel(v, (n) => t('mobile.app.vault_n', {n}));
  };

  const [pulled, setPulled] = useState(false);
  /** Counted up by a pull, for the widgets that read for themselves. */
  const [reload, setReload] = useState(0);
  React.useEffect(() => {
    if (!all.loading) setPulled(false);
  }, [all.loading]);

  const named = wallets.map((w) => ({...w, name: nameOf(w.index) ?? ''}));
  const sums = named.map((x) => {
    const entry = vaults.find((v) => v.index === x.index);
    return {...x, icon: entry?.icon, total: all.totalOf(x.index), entry: normal ? undefined : entry};
  });
  const [dragging, setDragging] = useState(false);
  // Said on an asset: the best rate where it is, or the one it earns, in a wallet that is not only watched.
  const best = useBestEarn(widgets.includes('assets') ? rows : NO_ROWS, (p) => p.wallet != null && !vaults.find((v) => v.index === p.wallet)?.watch, reload);
  const offerOf = (row: HoldingData) => {
    const its = best.get(row);
    return its ? t('mobile.earn.apy_rate', {rate: its.apy.toFixed(2)}) : null;
  };
  const offered = useRef<(row: HoldingData) => void>(() => {});
  offered.current = (row) => {
    const its = best.get(row);
    if (!its) return;
    // Everywhere it can be earned on, for the accounts Home is of.
    nav.navigate('AccountEarn', {asset: assetId(its.route.asset.symbol), all: !lone});
  };
  const onOffer = useCallback((row: HoldingData) => offered.current(row), []);
  const assets = (
    <AssetList
      rows={rows}
      network={network}
      loading={!all.ready}
      hidden={hidden}
      statOf={none}
      onTrade={onTrade}
      onDetails={show}
      earnOf={noEarn}
      offerOf={offerOf}
      onOffer={onOffer}
    />
  );
  const sections = widgetSections(widgets);
  // Quick actions, always first, are the foot of the total's card, as on a wallet's own page.
  const onTotal = sections[0]?.[0] === 'actions';
  const section = ([w, second]: HomeWidget[]) => {
    if (w === 'wallets') {
      return (
        <WalletCards
          group={id}
          wallets={sums}
          ready={all.ready}
          hidden={hidden}
          onPress={(x) => {
            toFront(x.index);
            useHomeOne.getState().set(group, true);
          }}
          networks={networks}
          onSend={(x) => {
            toFront(x.index);
            nav.navigate(normal ? 'WalletSend' : 'Payees');
          }}
        />
      );
    }
    if (w === 'actions') return <QuickActions group={id} wallets={sums} reload={reload} toFront={toFront} />;
    if (w === 'activity') {
      // Read only once an account has it: it brings the whole Transactions page's code.
      const {ActivityWidget} = require('@/components/ActivityWidget') as typeof import('@/components/ActivityWidget');
      const {rows: first, days} = widgetOptions(chosen, 'activity');
      return <ActivityWidget wallets={named} networks={networks} reload={reload} hidden={hidden} first={first} days={days} />;
    }
    if (w === 'assets' && !second) return assets;
    return (
      <WatchWidget
        assets={second ? assets : undefined}
        networks={networks}
        reload={reload}
        most={widgetOptions(chosen, 'watchlist').rows}
        onDragging={setDragging}
        onTrade={tradeWatched}
      />
    );
  };

  return (
    <UnderSwipe>
      <ScrollView
        showsVerticalScrollIndicator={false}
        alwaysBounceVertical
        scrollEnabled={!dragging}
        style={styles.container}
        contentContainerStyle={[styles.content, {paddingTop: 8, paddingBottom: bottomRoom + 16}]}
        contentInset={{top: headerHeight}}
        contentOffset={{x: 0, y: -headerHeight}}
        scrollIndicatorInsets={{top: headerHeight}}
        automaticallyAdjustContentInsets={false}
        refreshControl={
          <RefreshControl
            refreshing={pulled && all.loading}
            onRefresh={() => {
              if (!all.accounts.length) return;
              setPulled(true);
              all.refresh();
              setReload((n) => n + 1);
            }}
            tintColor={c.text}
            colors={[c.accent]}
          />
        }>
        {lone && !normal ? <UpgradeCard reload={reload} /> : null}
        <View>
          {onTotal ? <View pointerEvents="none" style={[styles.ground, styles.under]} /> : null}
          <View style={styles.hero}>
            <View style={styles.head}>
              <View style={styles.totalRow}>
                {hidden ? (
                  <Text {...FIT} style={styles.total}>••••••</Text>
                ) : !all.ready ? (
                  <View style={styles.loading}>
                    <ActivityIndicator color={c.subtext} />
                  </View>
                ) : (
                  <Text {...FIT} style={styles.total}>{known ? fmtValue(all.total) : '—'}</Text>
                )}
                {/* Off while balances are hidden: the page shows the very values the eye masks. */}
                <Pressable
                  onPress={() => {
                    openGroupDistribution(null, all);
                    nav.navigate('Distribution', {vault: null, held: [], total: all.total});
                  }}
                  disabled={hidden || !known}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityState={{disabled: hidden || !known}}
                  accessibilityLabel={t('mobile.trade.distribution')}>
                  <Svg width={24} height={24} viewBox="0 0 24 24">
                    <Circle cx={12} cy={12} r={9} fill={c.subtext} fillOpacity={0.22} />
                    <Path d="M12 12 L12 3 A9 9 0 0 1 17.3 19.3 Z" fill={hidden ? c.border : c.accent} />
                  </Svg>
                </Pressable>
              </View>
              <Pressable onPress={toggleHidden} hitSlop={10} accessibilityRole="switch" accessibilityState={{checked: hidden}} accessibilityLabel={t('mobile.home.hide_balances')}>
                <EyeIcon off={hidden} color={c.subtext} />
              </Pressable>
            </View>
            {lone ? <AccountRow key={id} name={nameOf(wallets[0].index) ?? ''} /> : null}
          </View>
          {onTotal ? (
            <>
              <View style={styles.rule} />
              {section(sections[0])}
            </>
          ) : null}
        </View>

        {normal ? null : <Notifications wallets={wallets} networks={networks} all={all} reload={reload} toFront={toFront} />}

        {sections.slice(onTotal ? 1 : 0).map((of) => (
          <React.Fragment key={of.join()}>{section(of)}</React.Fragment>
        ))}

        <EditWidgets group={id} wallets={sums} />

        <AssetNetworksSheet
          visible={open}
          row={asset}
          hidden={hidden}
          nameOf={(part) => (lone ? undefined : nameOf(part.wallet))}
          canTrade={(part) => !!quoteOf(part)}
          byWallet
          onSelect={(part) => leave(part, () => openTrade(part))}
          earnOf={(part, leg) => {
            const protocol = part.wallet != null && part.network ? adapterByName(part.network as Network, leg.protocol) : null;
            if (!protocol) return null;
            return () =>
              leave(part, () => nav.navigate('EarnDetail', {protocol, asset: part.address, symbol: part.symbol, name: leg.protocol, lend: leg.kind === 'supplied'}));
          }}
          onClose={() => setOpen(false)}
          onClosed={() => {
            setAsset(null);
            const go = then.current;
            then.current = null;
            go?.();
          }}
        />
      </ScrollView>
    </UnderSwipe>
  );
}
const noEarn = () => null;
const NO_ROWS: HoldingData[] = [];

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    content: {flexGrow: 1, padding: 16, gap: 16},
    hero: {backgroundColor: c.card, borderRadius: 20, padding: 20, gap: 6},
    ground: {position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: c.card, borderRadius: 20},
    under: {top: 20},
    rule: {height: StyleSheet.hairlineWidth, marginHorizontal: 16, backgroundColor: c.border},
    head: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12},
    totalRow: {flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1},
    total: {color: c.text, fontSize: 34, fontWeight: '800'},
    // The figure's own line height, so the card does not jump when it lands.
    loading: {height: 41, justifyContent: 'center'},
  });

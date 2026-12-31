import React, {useMemo, useState} from 'react';
import {KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {toHome} from '@/core/open-link';
import type {RootStackParamList} from '@/App';
import {ActionIcon} from '@/components/ActionIcon';
import {AssetPickRow} from '@/components/AssetPickRow';
import {useGroupName} from '@/components/PhraseAvatar';
import {ProtocolIcon} from '@/components/ProtocolIcon';
import {Glyph} from '@/components/QuickActions';
import {SearchField} from '@/components/SearchBar';
import {WalletIcon} from '@/components/WalletIcon';
import {useHiddenWallets, useWalletMode, walletNumber} from '@/core/account-mode';
import {vaultAddressOf} from '@/core/active-vault';
import {currentCatalog, useCatalogVersion} from '@/core/asset-catalog';
import type {Asset} from '@/core/assets';
import {NETWORK_FEATURES, type Network} from '@/core/chain';
import {assetId} from '@/core/favorites-store';
import {findAssets, findPages, findWallets, type Page} from '@/core/find';
import {displaySymbol, shortAddress} from '@/core/format';
import {homeOnFront} from '@/core/home-view';
import {networkLabel, useNetwork} from '@/core/network-store';
import {usePageWallets} from '@/core/page-wallets';
import {useSearchHistory} from '@/core/search-history';
import {actOn, useAllNetworks, useShowsAll} from '@/core/network-view';
import {fmtUsd} from '@/core/prices';
import {eachWallet, useVaults, vaultLabel, walletKeyOf} from '@/core/vault-store';
import {groupOf, useGroupWallets, walletRows, walletsOf} from '@/core/wallet-groups';
import {pickWallet} from '@/screens/WalletListScreen';
import {useWalletsHoldings} from '@/vault/all-holdings';
import {acrossServes} from '@/vault/bridge';
import {useFindDefi, type EarnFound} from '@/vault/find-defi';
import {tradePlace} from '@/vault/quote-for';
import {useWatchMarkets} from '@/vault/useWatchMarkets';
import {useWallet} from '@/wallet/store';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/** The most assets drawn: past that, more is typed. */
const MOST = 30;

type Found = {index: number; address: string; name: string; group: string; icon?: string; addresses: string[]};
const PAGE_LABEL: Record<Page, string> = {earn: 'mobile.app.earn', trade: 'mobile.app.trade', bridge: 'mobile.bridge.tab'};
type Part = {network: Network; address: string; asset: Asset};

/**
 * Home's search: a wallet on this phone, of any account, by its name or address, which opens its page; or an asset by
 * its ticker, name or contract, which opens Trade on it; or what is done with them: Earn, Trade, Bridge, or a protocol
 * (Aave, Uniswap, Across), which opens its page. Before anything is typed, what was looked for
 * before, to look for again or clear.
 */
export function SearchScreen() {
  const {t, company} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const {top, bottom} = useSafeAreaInsets();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [typed, setTyped] = useState('');
  const {past, add, clear} = useSearchHistory();

  const front = useNetwork((s) => s.network);
  // All of them, whichever Home is on: what is looked for may be on another. The one chosen comes first.
  const networks = useAllNetworks();
  const chosen = useShowsAll() ? null : front;
  const normal = useWalletMode(front);
  const vaults = useVaults((s) => s.vaults);
  const hidden = useHiddenWallets((s) => s.hidden);
  const groupName = useGroupName();
  const at = networks.join(',');

  const wallets = useMemo<Found[]>(() => {
    if (normal)
      return walletRows(vaults, hidden, 'shown').map((r) => ({
        index: r.entry.index,
        address: r.address,
        name: t('mobile.account.wallet_n', {n: walletNumber(r.entry, vaults)}),
        group: groupOf(r.entry, vaults),
        icon: r.entry.icon,
        addresses: [r.address],
      }));
    return [...new Set(eachWallet(vaults).map((v) => groupOf(v, vaults)))].flatMap((g) =>
      walletsOf(g, vaults).flatMap((v) => {
        const address = walletKeyOf(v.index, vaults);
        if (!address.startsWith('0x')) return [];
        // Its own on each network, and its owner's: either may be the one at hand.
        const its = networks.flatMap((n) => vaultAddressOf(v, n) ?? []);
        return [{index: v.index, address, name: vaultLabel(v, (n) => t('mobile.app.vault_n', {n})), group: g, icon: v.icon, addresses: [address, ...its, ...(v.owner ? [v.owner] : [])]}];
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `at` stands for the networks
  }, [normal, vaults, hidden, at, t]);

  // To trade with: the account's wallets, the one in front first.
  const own = useGroupWallets(normal);
  const active = useVaults((s) => s.activeIndex);
  const inFront = walletKeyOf(active, vaults);
  const traders = [...own].sort((a, b) => Number(walletKeyOf(b.index, vaults) === inFront) - Number(walletKeyOf(a.index, vaults) === inFront));
  // Read by Home, under this page: only looked at here.
  const {rows: held} = useWalletsHoldings(own, networks, false);

  const version = useCatalogVersion();
  const assets = useMemo(() => {
    const by = new Map<string, {symbol: string; name: string; on: Part[]}>();
    for (const network of networks) {
      if (!NETWORK_FEATURES[network].defi) continue;
      for (const asset of currentCatalog(network)) {
        const id = assetId(asset.symbol);
        const had = by.get(id) ?? {symbol: displaySymbol(asset.symbol), name: [company(asset.symbol, asset.tokenName), asset.fullName].filter(Boolean).join(' '), on: []};
        had.on.push({network, address: asset.address, asset});
        by.set(id, had);
      }
    }
    return [...by.values()];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the version stands for the catalogs
  }, [at, version, company]);

  /** Who trades it, and where: on the network chosen for Home, if it is there. */
  const placeOf = (on: Part[]) => tradePlace(on, {wallets: traders.map((w) => w.index), held, catalogOf: (p) => currentCatalog(p.network), front, chosen});

  const foundWallets = findWallets(wallets, typed);
  const foundAssets = findAssets(assets, typed)
    .slice(0, MOST)
    .flatMap((a) => {
      const place = placeOf(a.on);
      return place ? [{...a, place}] : [];
    });
  // What is done with money, by a wallet of the account that can.
  const doers = [...usePageWallets()].sort((a, b) => Number(b.index === active) - Number(a.index === active));
  const defi = useFindDefi(networks, typed);
  const venues = doers.length ? defi.venues : [];
  const pages = doers.length
    ? findPages({earn: t(PAGE_LABEL.earn), trade: t(PAGE_LABEL.trade), bridge: t(PAGE_LABEL.bridge)}, typed).filter((p) => networks.some((n) => (p === 'bridge' ? acrossServes(n) : NETWORK_FEATURES[n].defi)))
    : [];
  /** Where to earn with it: on the network chosen for Home if it pays there, else where the most of it is, else the best rate. */
  const earnAt = ({on}: EarnFound) =>
    doers
      .flatMap((w) =>
        on.map((o) => ({...o, wallet: w, has: held.reduce((sum, r) => sum + (r.wallet === w.index && r.network === o.network && r.symbol === o.route.asset.symbol && !r.viewOnly ? (r.usd ?? 0) : 0), 0)})),
      )
      .sort((a, b) => Number(b.network === chosen) - Number(a.network === chosen) || b.has - a.has || (b.apy ?? 0) - (a.apy ?? 0))[0];
  const earns = defi.earn
    .flatMap((e) => {
      const place = earnAt(e);
      return place ? [{...e, place}] : [];
    })
    .sort((a, b) => b.place.has - a.place.has || (b.place.apy ?? 0) - (a.place.apy ?? 0));
  const some = foundWallets.length + foundAssets.length + earns.length + venues.length + pages.length > 0;
  const markets = useWatchMarkets(foundAssets.map((a) => `${a.place.part.network}:${a.place.part.asset.symbol}`), 0);

  const toFront = (index: number, address: string) => {
    const {vaults: list, activeIndex} = useVaults.getState();
    if (normal) pickWallet(address as `0x${string}`, index);
    else if (walletKeyOf(activeIndex, list) !== walletKeyOf(index, list)) useWallet.getState().selectVault(index);
  };
  // Kept by what was opened, not the letters it took. An account is Home, on it alone.
  const openWallet = (w: Found) => {
    add(w.name);
    toFront(w.index, w.address);
    homeOnFront();
    toHome();
  };
  const openAsset = ({part, wallet, quote}: NonNullable<ReturnType<typeof placeOf>>) => {
    const w = own.find((x) => x.index === wallet);
    if (w) toFront(w.index, w.address);
    add(displaySymbol(part.asset.symbol));
    actOn(part.network);
    nav.replace('TradePair', {base: part.asset.symbol, quote});
  };

  const openEarn = ({shown, place: {wallet, network, route}}: (typeof earns)[number]) => {
    add(shown);
    toFront(wallet.index, wallet.address);
    actOn(network);
    nav.replace('EarnDetail', {protocol: route.protocol, asset: route.asset.address, symbol: route.asset.symbol, name: route.name, lend: route.kind === 'lending'});
  };
  /** The page, on the network in front where it works there (`on`), else on the first it does. */
  const openPage = (page: Page, said: string, on: Network[]) => {
    add(said);
    if (on.length && !on.includes(front)) actOn(on[0]);
    if (page === 'earn') nav.replace('AccountEarn');
    else nav.replace('AccountTrade', {tab: page});
  };

  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[styles.head, {paddingTop: top + 8}]}>
        <SearchField value={typed} onChange={setTyped} onSubmit={() => some && add(typed)} onClose={() => nav.goBack()} />
      </View>
      <ScrollView
        style={styles.list}
        contentContainerStyle={[styles.body, {paddingBottom: bottom + 16}]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        {!typed.trim() && past.length ? (
          <>
            <View style={styles.titleLine}>
              <Text style={[styles.title, styles.titleText]}>{t('mobile.widgets.search_history')}</Text>
              <Pressable onPress={clear} hitSlop={12} style={({pressed}) => pressed && styles.pressed} accessibilityRole="button" accessibilityLabel={`${t('mobile.home.clear')}: ${t('mobile.widgets.search_history')}`}>
                <Text style={[styles.title, styles.clear]}>{t('mobile.home.clear')}</Text>
              </Pressable>
            </View>
            <View style={styles.card}>
              {past.map((said, i) => (
                <Pressable key={said} onPress={() => setTyped(said)} style={({pressed}) => [styles.past, i > 0 && styles.line, pressed && styles.pressed]} accessibilityRole="button">
                  <ActionIcon name="history" color={c.subtext} size={18} />
                  <Text style={[styles.text, styles.name]} numberOfLines={1}>
                    {said}
                  </Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}
        {pages.length || earns.length || venues.length ? (
          <>
            <Text style={styles.title}>DeFi</Text>
            <View style={styles.card}>
              {[
                ...pages.map((p) => ({
                  key: p,
                  icon: <Glyph of={p} size={24} />,
                  name: t(PAGE_LABEL[p]),
                  sub: null as string | null,
                  rate: null as number | null,
                  open: () => openPage(p, t(PAGE_LABEL[p]), networks.filter((n) => (p === 'bridge' ? acrossServes(n) : NETWORK_FEATURES[n].defi))),
                })),
                ...earns.map((e) => ({
                  key: e.id,
                  icon: <ProtocolIcon name={e.place.route.name} size={30} />,
                  name: `${e.shown} · ${displaySymbol(e.place.route.asset.symbol)}`,
                  sub: `${t(PAGE_LABEL.earn)} · ${networkLabel(e.place.network, t)}`,
                  rate: e.place.apy,
                  open: () => openEarn(e),
                })),
                ...venues.map((v) => ({
                  key: v.name,
                  icon: <ProtocolIcon name={v.name} size={30} />,
                  name: v.shown,
                  sub: t(PAGE_LABEL[v.page]),
                  rate: null,
                  open: () => openPage(v.page, v.shown, v.on),
                })),
              ].map((r, i) => (
                <Pressable key={r.key} onPress={r.open} style={({pressed}) => [styles.wallet, i > 0 && styles.line, pressed && styles.pressed]} accessibilityRole="button">
                  <View style={styles.mark}>{r.icon}</View>
                  <View style={styles.text}>
                    <Text style={styles.name} numberOfLines={1}>
                      {r.name}
                    </Text>
                    {r.sub ? (
                      <Text style={styles.sub} numberOfLines={1}>
                        {r.sub}
                      </Text>
                    ) : null}
                  </View>
                  {r.rate != null ? (
                    <View style={styles.rate}>
                      <Text style={styles.rateText}>{t('mobile.earn.apy_rate', {rate: r.rate.toFixed(2)})}</Text>
                    </View>
                  ) : null}
                </Pressable>
              ))}
            </View>
          </>
        ) : null}
        {foundWallets.length ? (
          <>
            <Text style={styles.title}>{t('mobile.widgets.action_wallets')}</Text>
            <View style={styles.card}>
              {foundWallets.map((w, i) => (
                <Pressable key={w.index} onPress={() => openWallet(w)} style={({pressed}) => [styles.wallet, i > 0 && styles.line, pressed && styles.pressed]} accessibilityRole="button">
                  <WalletIcon icon={w.icon} of={w.index} size={30} />
                  <View style={styles.text}>
                    <Text style={styles.name} numberOfLines={1}>
                      {w.name}
                    </Text>
                    <Text style={styles.sub} numberOfLines={1}>{`${groupName(w.group)} · ${shortAddress(w.address as `0x${string}`)}`}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}
        {foundAssets.length ? (
          <>
            <Text style={styles.title}>{t('mobile.app.trade')}</Text>
            <View style={styles.card}>
              {foundAssets.map((a, i) => {
                const {network, asset} = a.place.part;
                return (
                  <AssetPickRow
                    key={a.symbol}
                    asset={asset}
                    network={network}
                    first={i === 0}
                    query={typed.trim()}
                    value={fmtUsd(markets.get(`${network}:${asset.symbol}`)?.price ?? null)}
                    onPress={() => openAsset(a.place)}
                  />
                );
              })}
            </View>
          </>
        ) : null}
        {typed.trim() && !some ? <Text style={styles.none}>{t('mobile.widgets.search_none')}</Text> : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    page: {flex: 1, backgroundColor: c.bg},
    list: {flex: 1},
    body: {paddingHorizontal: 16, gap: 8},
    head: {paddingHorizontal: 16, paddingBottom: 4},
    title: {color: c.subtext, fontSize: 13, fontWeight: '600', paddingHorizontal: 16, paddingTop: 8},
    titleLine: {flexDirection: 'row', alignItems: 'center'},
    titleText: {flex: 1},
    clear: {color: c.accent},
    past: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 10},
    card: {backgroundColor: c.card, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 2},
    wallet: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 10},
    line: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border},
    mark: {width: 30, alignItems: 'center'},
    rate: {backgroundColor: c.successSoft, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2},
    rateText: {color: c.success, fontSize: 12, fontWeight: '700'},
    text: {flex: 1, gap: 2},
    name: {color: c.text, fontSize: 16, fontWeight: '600'},
    sub: {color: c.subtext, fontSize: 12},
    none: {color: c.subtext, fontSize: 15, textAlign: 'center', paddingTop: 48},
    pressed: {opacity: 0.6},
  });

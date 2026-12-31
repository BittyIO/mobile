import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {Platform, Pressable, StyleSheet, Text, View} from 'react-native';
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {RootStackParamList} from '@/App';
import {useAsked} from '@/components/AccountPicker';
import {PhraseAvatar} from '@/components/PhraseAvatar';
import {PAGE_CARD_RADIUS} from '@/components/SheetCard';
import {WalletStack} from '@/components/WalletStack';
import {PickerList, RowsScroll, Tick} from '@/components/AssetPicker';
import {useBottomRoom, useTransparentHeaderInset} from '@/components/header-inset';
import {QuorumMark} from '@/components/QuorumMark';
import {FindButton, SearchField} from '@/components/SearchBar';
import {useWalletMode} from '@/core/account-mode';
import {vaultAddressOf} from '@/core/active-vault';
import {isAccount} from '@/core/find-account';
import {useNetwork} from '@/core/network-store';
import {useAllNetworks, useShowsAll} from '@/core/network-view';
import {getFlag, HIDE_BALANCES} from '@/core/prefs';
import {fmtValue} from '@/core/prices';
import {useVaults, walletKeyOf, type VaultRef} from '@/core/vault-store';
import {useGroup, useGroupWallets} from '@/core/wallet-groups';
import {useWalletsHoldings} from '@/vault/all-holdings';
import {useSharedQuorum} from '@/vault/useSharedQuorum';
import {useWatchOnly} from '@/vault/watch-only';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/** As long as the page takes to go, over the drawer. */
const DOWN_MS = 600;
/** The one chosen is put in front a beat after the tap (50 ms, WalletsSheet and QuickActions): what follows is to find it there. */
const FRONT_MS = 120;
/** This page goes only after that: the one under it is drawn anew while still covered, not once it is seen. */
const STAY_MS = 60;

/** Which account (AccountPicker): found by its name or an address, from the top right; All accounts is first, scrolled with them. */
export function ChooseAccountScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation();
  const menu = !!useRoute<RouteProp<RootStackParamList, 'ChooseAccount'>>().params?.menu;
  const top = useTransparentHeaderInset();
  const bottom = useBottomRoom();
  const asked = useAsked((s) => s.asked);
  const [typed, setTyped] = useState('');
  // The field comes with the button at the top right, and goes with its ✕.
  const [finding, setFinding] = useState(false);
  useLayoutEffect(() => {
    nav.setOptions({headerRight: finding ? undefined : () => <FindButton label={t('mobile.account.search_accounts')} onPress={() => setFinding(true)} />});
  }, [nav, t, finding]);
  const title = asked?.title;
  useLayoutEffect(() => {
    if (title) nav.setOptions({title});
  }, [nav, title]);
  const picked = useRef(false);
  const [chosen, setChosen] = useState<string | null>(null);

  const network = useNetwork((s) => s.network);
  const every = useAllNetworks();
  const networks = useShowsAll() ? every : [network];
  const normal = useWalletMode(network);
  const accounts = useGroupWallets(normal);
  const vaults = useVaults((s) => s.vaults);
  // Read from here: whoever asked is under this page, and learns nothing there.
  const totals = !!asked?.totals;
  const holdings = useWalletsHoldings(accounts, networks, totals);
  const entries = totals && !normal ? accounts.flatMap((w) => vaults.find((v) => v.index === w.index) ?? []) : [];
  useWatchOnly(entries, networks);
  const quorums = useSharedQuorum(entries, networks, totals);
  const [masked] = useState(() => getFlag(HIDE_BALANCES));
  const shown = (total: number | null) => (masked ? '••••••' : total == null ? undefined : fmtValue(total));
  const at = every.join(',');
  const addresses = useMemo(
    () =>
      new Map(
        accounts.map((w) => {
          const v = vaults.find((x) => x.index === w.index);
          return [String(w.index), [w.address, walletKeyOf(w.index, vaults), ...every.flatMap((n) => vaultAddressOf(v, n) ?? []), ...(v?.owner ? [v.owner] : [])]];
        }),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `at` stands for the networks
    [accounts, vaults, at],
  );

  // Gone, chosen or not: what it leads to comes after.
  useEffect(
    () => () => {
      const last = useAsked.getState().asked;
      useAsked.setState({asked: null});
      last?.onClose();
      // iOS drops a sheet asked for while this one is still on its way down.
      setTimeout(() => last?.onClosed?.(), menu && Platform.OS === 'ios' ? DOWN_MS : FRONT_MS);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as it was opened
    [],
  );

  const choose = (key: string) => {
    if (picked.current) return;
    picked.current = true;
    // Still here, with the drawer pushed back on its way out: it can be chosen again.
    setTimeout(() => (picked.current = false), 600);
    // Ticked at once, as what it changes takes a moment.
    setChosen(key);
    asked?.onSelect(key);
    setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => nav.isFocused() && nav.goBack())), STAY_MS);
  };
  if (!asked) return <View style={styles.page} />;
  const selected = chosen ?? asked.selected;
  const first = totals ? asked.first?.map((i) => ({...i, value: shown(holdings.ready && holdings.known ? holdings.total : null)})) : asked.first;
  const found = asked.items
    .filter((i) => isAccount(typed, i.label, addresses.get(i.key) ?? []))
    .map((i) => (totals ? {...i, value: shown(holdings.totalOf(Number(i.key))), after: <QuorumMark of={quorums.get(Number(i.key))} size={14} />} : i));
  const looking = !!typed.trim();
  const its = accounts.flatMap((w) => vaults.find((v) => v.index === w.index) ?? []);
  // All accounts, scrolled with the rest: a row more over them.
  const over = looking ? 0 : (first?.length ?? 0);
  return (
    <View style={[styles.page, {paddingTop: top + 8}]}>
      {finding ? <SearchField value={typed} onChange={setTyped} onClose={() => setFinding(false)} placeholder={t('mobile.account.search_accounts')} /> : null}
      {found.length ? (
        // Anew for a search and after it, so each starts where it should.
        <RowsScroll key={looking ? 'found' : 'all'} at={looking ? -1 : found.findIndex((i) => i.key === asked.selected) + over} count={found.length + over} bottom={bottom + 16}>
          {over ? (
            <View style={styles.first}>
              {first!.map((i) => (
                <Every key={i.key} label={i.label} value={i.value} wallets={its} on={i.key === selected} onPress={() => choose(i.key)} />
              ))}
            </View>
          ) : null}
          <PickerList apart items={found} selected={selected} onSelect={choose} />
        </RowsScroll>
      ) : (
        <Text style={styles.none}>{t('mobile.widgets.search_none')}</Text>
      )}
    </View>
  );
}

/** All accounts, over them: the wallet as its own page has it, its picture, what they hold together, and their icons with how many there are. */
function Every({label, value, wallets, on, onPress}: {label: string; value?: string; wallets: VaultRef[]; on: boolean; onPress: () => void}) {
  const c = useColors();
  const {t} = useT();
  const styles = useStyles(makeStyles);
  return (
    <Pressable
      onPress={onPress}
      style={({pressed}) => [styles.every, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityState={{selected: on}}
      accessibilityLabel={[label, value, t('mobile.phrases.wallets_count', {count: wallets.length})].filter(Boolean).join(', ')}>
      <PhraseAvatar group={useGroup()} size={56} />
      <View style={styles.text}>
        <Text style={styles.name} numberOfLines={1}>
          {label}
        </Text>
        {value ? (
          <Text style={styles.total} numberOfLines={1}>
            {value}
          </Text>
        ) : null}
      </View>
      <View style={styles.stack}>
        <WalletStack wallets={wallets} on={c.card} exact />
      </View>
      {on ? <Tick /> : null}
    </Pressable>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    page: {flex: 1, backgroundColor: c.bg, paddingHorizontal: 16, gap: 16},
    first: {marginBottom: 16},
    every: {flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: PAGE_CARD_RADIUS, backgroundColor: c.card},
    text: {flex: 1, gap: 4},
    name: {color: c.text, fontSize: 19, fontWeight: '600'},
    total: {color: c.subtext, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums']},
    stack: {flexShrink: 0},
    pressed: {opacity: 0.6},
    none: {color: c.subtext, fontSize: 15, textAlign: 'center', marginTop: 24},
  });

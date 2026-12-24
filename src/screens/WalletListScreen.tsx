import React, {useEffect, useLayoutEffect, useMemo, useState} from 'react';
import {Alert, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useIsFocused, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {Address} from 'viem';
import type {RootStackParamList} from '@/App';
import type {Network} from '@/core/chain';
import {useNetwork} from '@/core/network-store';
import {useVaults, type VaultRef} from '@/core/vault-store';
import {activeAccount, useAccountModes, useActiveAccount, useHiddenWallets, usePinnedWallets, walletAddressOf, walletNumber} from '@/core/account-mode';
import {followActiveVault} from '@/core/active-vault';
import {asShown} from '@/core/format';
import {hideOwnerWallets} from '@/vault/owner-wallets';
import {useWallet} from '@/wallet/store';
import {AddWalletButton, ManageWalletsButton, PinMark, WalletMore} from '@/components/WalletCard';
import {SwipeRow} from '@/components/SwipeRow';
import {makeSettingsStyles} from '@/components/SettingsRow';
import {useT} from '@/i18n';
import {MONO, useStyles, type Colors} from '@/theme';

export type WalletRow = {address: Address; number: number; entry: VaultRef};

/**
 * Every wallet the phone's list holds, one per KEY: a key's own vault and a vault it received are
 * two entries but one wallet. Safe vaults have none; entries removed from Choose vault are left out.
 * `which` picks the side of Manage wallets › Hidden wallets to list.
 */
export function walletRows(vaults: VaultRef[], hidden: string[], which: 'shown' | 'hidden'): WalletRow[] {
  const byKey = new Map<string, WalletRow>();
  for (const v of vaults) {
    if (v.hidden) continue;
    const address = walletAddressOf(v, vaults);
    if (!address) continue;
    const key = address.toLowerCase();
    if (hidden.includes(key) !== (which === 'hidden')) continue;
    const seen = byKey.get(key);
    // The key's own vault's entry over a received one: it is the entry the key was created as.
    if (!seen || (seen.entry.vault && !v.vault)) byKey.set(key, {address, number: walletNumber(v, vaults), entry: v});
  }
  return [...byKey.values()].sort((a, b) => a.number - b.number);
}

/** The header's ⋯, as on Choose vault: module scope so the header keeps one element type. */
/** The rows as the page lists them: pinned ones first, each part in the list's own order. */
function shownRows(vaults: VaultRef[], hidden: string[], pinned: string[]): WalletRow[] {
  const all = walletRows(vaults, hidden, 'shown');
  const top = (r: WalletRow) => pinned.includes(r.address.toLowerCase());
  return [...all.filter(top), ...all.filter((r) => !top(r))];
}

/**
 * Take a normal wallet off the list. The one in front hands over to the next on the list; with none
 * left, the app goes back to the smart wallet (a hidden wallet is not offered).
 */
export function hideWallet(address: Address, network: Network): void {
  const same = (a: string | null) => a?.toLowerCase() === address.toLowerCase();
  const wasFront = same(activeAccount(network).wallet);
  const {vaults} = useVaults.getState();
  useHiddenWallets.getState().hide(address);
  if (!wasFront) return;
  const next = shownRows(vaults, useHiddenWallets.getState().hidden, usePinnedWallets.getState().pinned)[0];
  if (!next) return;
  useAccountModes.getState().set(network, next.address, 'wallet');
  useWallet.getState().selectVault(next.entry.index);
  followActiveVault(network);
}

/**
 * Choose wallet: the header's page in wallet mode, laid out as Choose vault is — a card for
 * each wallet, with its address and a ⋯ to its details (the one in front has a check), swiped left to
 * remove; ＋ Add wallet on a card of its own, then Manage wallets (Hidden wallets are there).
 *
 * Choosing one puts its entry in front and keeps the page in wallet mode — the choice is per wallet
 * (core/account-mode), and on an EVM chain a wallet never shown before would otherwise open on its
 * vault. Removing one only takes it off this list (core/account-mode `useHiddenWallets`); its vault
 * stays on Choose vault.
 */
export function WalletListScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  useLayoutEffect(() => {
    nav.setOptions({headerRight: () => <ManageWalletsButton onPress={() => nav.navigate('ManageWallets')} />});
  }, [nav]);
  const network = useNetwork((s) => s.network);
  const vaults = useVaults((s) => s.vaults);
  const hidden = useHiddenWallets((s) => s.hidden);
  const current = useActiveAccount(network).wallet;
  const [swipeOpen, setSwipeOpen] = useState<string | null>(null);
  const focused = useIsFocused();
  // A multisig owner's imported key has no wallet of its own on the list (see {hideOwnerWallets}).
  useEffect(() => {
    if (focused) void hideOwnerWallets().catch(() => {});
  }, [focused]);

  const pinned = usePinnedWallets((s) => s.pinned);
  const rows = useMemo(() => shownRows(vaults, hidden, pinned), [vaults, hidden, pinned]);

  const choose = (r: WalletRow) => {
    useAccountModes.getState().set(network, r.address, 'wallet');
    useWallet.getState().selectVault(r.entry.index);
    // On this chain the entry in front is whichever holds the vault here (a received one, say).
    followActiveVault(network);
    nav.goBack();
  };

  /** Remove, asked first: off this list only. See {hideWallet}. */
  const remove = (r: WalletRow) => {
    const label = t('mobile.account.wallet_n', {n: r.number});
    Alert.alert(t('mobile.walletdetail.hide_title', {name: label}), t('mobile.account.hide_wallet_body'), [
      {text: t('common.cancel'), style: 'cancel'},
      {
        text: t('mobile.vaults.hide'),
        style: 'destructive',
        onPress: () => {
          setSwipeOpen(null);
          hideWallet(r.address, network);
        },
      },
    ]);
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}>
      {rows.map((r) => {
        const on = !!current && current.toLowerCase() === r.address.toLowerCase();
        const name = t('mobile.account.wallet_n', {n: r.number});
        return (
          <View key={r.address} style={styles.group}>
            <SwipeRow
              open={swipeOpen === r.address}
              onOpen={() => setSwipeOpen(r.address)}
              onClose={() => setSwipeOpen((o) => (o === r.address ? null : o))}
              actionLabel={t('mobile.vaults.hide')}
              onAction={() => remove(r)}>
              <Pressable
                style={({pressed}) => [styles.walletRow, pressed && styles.pressed]}
                // A row slid open closes on a tap, rather than choosing the wallet under the finger.
                onPress={() => (swipeOpen != null ? setSwipeOpen(null) : choose(r))}>
                <View style={styles.walletText}>
                  <View style={styles.nameLine}>
                    <Text style={styles.name} numberOfLines={1}>
                      {name}
                    </Text>
                    {pinned.includes(r.address.toLowerCase()) ? <PinMark /> : null}
                    {on ? <Text style={styles.check}>✓</Text> : null}
                  </View>
                  <Text style={styles.addr}>{asShown(r.address)}</Text>
                </View>
                <WalletMore name={name} onPress={() => nav.navigate('WalletDetail', {kind: 'wallet', index: r.entry.index})} />
              </Pressable>
            </SwipeRow>
          </View>
        );
      })}
      <AddWalletButton onPress={() => nav.navigate('AddWallet', {kind: 'wallet'})} />
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    ...makeSettingsStyles(c),
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 12, paddingBottom: 32},
    walletRow: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16, minHeight: 56},
    walletText: {flex: 1, gap: 3},
    nameLine: {flexDirection: 'row', alignItems: 'center', gap: 6},
    name: {color: c.text, fontSize: 15, fontWeight: '600', flexShrink: 1},
    addr: {color: c.subtext, fontSize: 13, fontFamily: MONO, fontWeight: '700', lineHeight: 18},
    pressed: {opacity: 0.6},
  });

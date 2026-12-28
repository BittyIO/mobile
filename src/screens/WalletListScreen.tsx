import React, {useEffect, useMemo, useState} from 'react';
import {Alert, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useIsFocused, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {Address} from 'viem';
import type {RootStackParamList} from '@/App';
import type {Network} from '@/core/chain';
import {useNetwork} from '@/core/network-store';
import {useVaults, type VaultRef} from '@/core/vault-store';
import {activeAccount, useAccountModes, useHiddenWallets, usePinnedWallets} from '@/core/account-mode';
import {groupOf, walletRows, type WalletRow} from '@/core/wallet-groups';
import {followActiveVault} from '@/core/active-vault';
import {asShown} from '@/core/format';
import {hideOwnerWallets} from '@/vault/owner-wallets';
import {useWallet} from '@/wallet/store';
import {PinMark, WalletMore} from '@/components/WalletCard';
import {WalletIconButton, WalletIconSheet} from '@/components/WalletIcon';
import {WalletQr} from '@/components/ReceiveSheet';
import {SwipeRow} from '@/components/SwipeRow';
import {makeSettingsStyles} from '@/components/SettingsRow';
import {useT} from '@/i18n';
import {MONO, useStyles, type Colors} from '@/theme';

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
  pickWallet(next.address, next.entry.index);
}

/** Put a normal wallet in front. It comes with the network it was last on. */
export function pickWallet(address: Address, index: number): void {
  useAccountModes.getState().set(useNetwork.getState().network, address, 'wallet');
  useWallet.getState().selectVault(index);
  const {network} = useNetwork.getState();
  useAccountModes.getState().set(network, address, 'wallet');
  // On this chain the entry in front is whichever holds the vault here (a received one, say).
  followActiveVault(network);
}

/**
 * An account's wallets in wallet mode (AccountDetailScreen): its normal ones, laid out as the smart ones are — a
 * card for each wallet, opening its own page, with its address and a ⋯ to its details, swiped left to
 * remove; between that page's `header` and `footer`.
 *
 * Choosing one puts its entry in front and keeps the page in wallet mode — the choice is per wallet
 * (core/account-mode), and on an EVM chain a wallet never shown before would otherwise open on its
 * vault. Removing one only takes it off this list (core/account-mode `useHiddenWallets`); its vault
 * stays on Choose vault.
 */
export function WalletListScreen({group, header, footer}: {group: string; header: React.ReactNode; footer: React.ReactNode}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const network = useNetwork((s) => s.network);
  const vaults = useVaults((s) => s.vaults);
  const hidden = useHiddenWallets((s) => s.hidden);
  const [swipeOpen, setSwipeOpen] = useState<string | null>(null);
  // Whose icon is being changed, apart from its sheet being open: it is still that one's on the way out.
  const [iconOf, setIconOf] = useState<number | null>(null);
  const [marking, setMarking] = useState(false);
  const mark = (index: number) => {
    setIconOf(index);
    setMarking(true);
  };
  const focused = useIsFocused();
  // A multisig owner's imported key has no wallet of its own on the list (see {hideOwnerWallets}).
  useEffect(() => {
    if (focused) void hideOwnerWallets().catch(() => {});
  }, [focused]);

  const pinned = usePinnedWallets((s) => s.pinned);
  const rows = useMemo(() => shownRows(vaults, hidden, pinned).filter((r) => groupOf(r.entry, vaults) === group), [vaults, hidden, pinned, group]);

  const choose = (r: WalletRow) => {
    pickWallet(r.address, r.entry.index);
    nav.navigate('WalletHome');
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
      {header}
      {rows.map((r) => {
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
                <WalletIconButton icon={r.entry.icon} name={name} onPress={() => mark(r.entry.index)} />
                <View style={styles.walletText}>
                  <View style={styles.nameLine}>
                    <Text style={styles.name} numberOfLines={1}>
                      {name}
                    </Text>
                    <WalletQr of={{name, address: r.address}} />
                    {pinned.includes(r.address.toLowerCase()) ? <PinMark /> : null}
                  </View>
                  <Text style={styles.addr}>{asShown(r.address)}</Text>
                </View>
                <WalletMore name={name} onPress={() => nav.navigate('WalletDetail', {kind: 'wallet', index: r.entry.index})} />
              </Pressable>
            </SwipeRow>
          </View>
        );
      })}
      {footer}
      <WalletIconSheet index={iconOf} visible={marking} onClose={() => setMarking(false)} />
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

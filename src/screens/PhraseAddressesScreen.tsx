import React, {useMemo, useState} from 'react';
import {ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useRoute, type RouteProp} from '@react-navigation/native';
import type {Address} from 'viem';
import type {RootStackParamList} from '@/App';
import {asShown} from '@/core/format';
import {useNetwork} from '@/core/network-store';
import {walletAddressOf} from '@/core/account-mode';
import {vaultAddressOf} from '@/core/active-vault';
import {keyIndexOf, phraseOf, useVaults, vaultLabel} from '@/core/vault-store';
import {ownerVaultAddress} from '@/vault/read';
import {hdPathName, hdPathOf, type HdPath} from '@/wallet/hd-path';
import {addressesUpTo} from '@/wallet/keyring';
import {keyPathOf} from '@/wallet/rotation-store';
import {WalletQr, type ReceiveOf} from '@/components/ReceiveSheet';
import {SettingsGroup, makeSettingsStyles} from '@/components/SettingsRow';
import {useT} from '@/i18n';
import {MONO, useColors, useStyles, type Colors} from '@/theme';

/** How many further accounts one tap of "Show more" derives. */
const MORE = 5;

type Entry = {path: HdPath; key: Address | null; wallets: {id: number; name: string; address: Address | null}[]; used?: boolean};

/**
 * Wallet details › Source: the addresses of the phrase this phone uses, in order. Opened from a smart
 * wallet, the smart wallets each key signs for (hidden ones too); from a normal wallet, each account's
 * own address: never both, so one is not taken for the other. A phrase has no last address, so "Show
 * more" derives the next accounts, behind Face ID, without adding them.
 */
export function PhraseAddressesScreen() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const {phrase, kind} = useRoute<RouteProp<RootStackParamList, 'PhraseAddresses'>>().params;
  const network = useNetwork((s) => s.network);
  const vaults = useVaults((s) => s.vaults);
  const [derived, setDerived] = useState<Address[]>([]);
  const [busy, setBusy] = useState(false);

  const entries = useMemo(() => {
    const out = new Map<string, Entry>();
    const at = (index: number, k?: number): Entry => {
      const path = hdPathOf(index, k);
      const e = out.get(path.path) ?? {path, key: null, wallets: []};
      out.set(path.path, e);
      return e;
    };
    derived.forEach((a, i) => (at(i).key = a));
    for (const v of vaults) {
      if (v.imported || phraseOf(v) !== phrase) continue;
      const signer = v.safe || v.vault ? v.signer : v.owner;
      const once = keyPathOf(signer);
      const account = at(keyIndexOf(v));
      account.used = true;
      account.key = walletAddressOf(v, vaults) ?? account.key ?? (once ? null : (signer ?? null));
      const e = once ? at(once.index, once.k) : account;
      if (once) e.key = signer!;
      const address = vaultAddressOf(v, network) ?? v.vault ?? null;
      e.wallets.push({id: v.index, name: vaultLabel(v, (n) => t('mobile.app.vault_n', {n}), vaults), address});
    }
    // By account, its one-time keys after its own.
    const order = (e: Entry) => e.path.path.replace(/\d+/g, (d) => d.padStart(9, '0'));
    return [...out.values()].sort((a, b) => (order(a) < order(b) ? -1 : 1));
  }, [vaults, phrase, network, derived, t]);

  // An account only just derived has no smart wallet on the list: the one the factory gives its key.
  const smart = kind === 'vault';
  const rows = entries.flatMap((e, i) => {
    if (!smart) return e.path.kind === 'one-time' ? [] : [{path: e.path, key: e.key, lines: [{id: 0, name: t('mobile.account.wallet'), address: e.key}]}];
    if (e.wallets.length) return [{path: e.path, key: e.key, lines: e.wallets}];
    // Its smart wallet moved to a one-time key, and is listed under that.
    if (e.used || !e.key) return [];
    return [{path: e.path, key: e.key, lines: [{id: -1 - i, name: t('mobile.account.vault'), address: ownerVaultAddress(e.key, network)}]}];
  });

  const accounts = entries.filter((e) => e.path.kind !== 'one-time').length;
  const onMore = async () => {
    setBusy(true);
    try {
      const next = await addressesUpTo(Math.max(accounts, derived.length) + MORE, phrase);
      if (next) setDerived(next);
    } catch {
      // cancelled biometric prompt
    } finally {
      setBusy(false);
    }
  };

  /** Whose address it is, for its QR code: a smart wallet's by its entry on the list, or by the key of one only just derived. */
  const payAt = (w: Entry['wallets'][number], key: Address | null): ReceiveOf | null => {
    if (!w.address) return null;
    if (!smart) return {name: w.name, address: w.address};
    const entry = vaults.find((v) => v.index === w.id) ?? (key ? {index: -1, name: '', owner: key} : null);
    return entry && {name: w.name, entry};
  };

  const line = (key: React.Key, title: string, address: Address | null, of: ReceiveOf | null, last: boolean) => (
    <View key={key} style={[styles.block, !last && styles.rowDivider]}>
      <View style={styles.head}>
        <Text style={styles.name} numberOfLines={1}>
          {title}
        </Text>
        {of ? <WalletQr of={of} /> : null}
      </View>
      {address ? (
        <Text style={styles.addr} selectable>
          {asShown(address)}
        </Text>
      ) : (
        <Text style={styles.rowSub}>{t('mobile.settings.vault_unlock_first')}</Text>
      )}
    </View>
  );

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}>
      {rows.map((e) => (
        <SettingsGroup key={e.path.path} label={hdPathName(e.path, t)}>
          {e.lines.map((w, i) => line(w.id, w.name, w.address, payAt(w, e.key), i === e.lines.length - 1))}
        </SettingsGroup>
      ))}
      <SettingsGroup>
        <Pressable style={styles.row} onPress={onMore} disabled={busy} accessibilityRole="button">
          <Text style={styles.link}>{t('mobile.walletdetail.more', {n: MORE})}</Text>
          {busy ? <ActivityIndicator color={c.subtext} /> : null}
        </Pressable>
      </SettingsGroup>
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    ...makeSettingsStyles(c),
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 12, paddingBottom: 32},
    block: {paddingVertical: 12, paddingHorizontal: 16, gap: 4},
    head: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8},
    name: {color: c.text, fontSize: 15, fontWeight: '600', flexShrink: 1},
    addr: {color: c.subtext, fontSize: 13, fontFamily: MONO, fontWeight: '700', lineHeight: 18},
    link: {color: c.accent, fontSize: 15, fontWeight: '600'},
  });

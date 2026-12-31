import React, {useState} from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {useRoute, type RouteProp} from '@react-navigation/native';
import type {RootStackParamList} from '@/App';
import {useVaults} from '@/core/vault-store';
import {useHiddenWallets} from '@/core/account-mode';
import {useNetwork} from '@/core/network-store';
import {hideWallet} from '@/screens/WalletListScreen';
import {asShown} from '@/core/format';
import {WalletQr} from '@/components/ReceiveSheet';
import {hiddenIn} from '@/components/hidden-groups';
import {HiddenSwitch} from '@/components/HiddenSwitch';
import {SettingsGroup} from '@/components/SettingsRow';
import {useT} from '@/i18n';
import {MONO, useStyles, type Colors} from '@/theme';
import {walletRows} from '@/core/wallet-groups';

/** Wallet details › Hidden accounts, in wallet mode: as {RemovedVaultsScreen} is for smart ones. */
export function HiddenWalletsScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const vaults = useVaults((s) => s.vaults);
  const hidden = useHiddenWallets((s) => s.hidden);
  const restore = useHiddenWallets((s) => s.restore);
  const {group} = useRoute<RouteProp<RootStackParamList, 'HiddenWallets'>>().params;
  const network = useNetwork((s) => s.network);
  const off = new Set(walletRows(vaults, hidden, 'hidden').map((r) => r.address));
  // Those hidden as the page was opened: one shown again stays where it is.
  const [rows] = useState(() => {
    const its = hiddenIn(group, vaults);
    return walletRows(vaults, hidden, 'hidden').filter((r) => its(r.entry));
  });

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="automatic" style={styles.container} contentContainerStyle={styles.body}>
      <SettingsGroup>
        {rows.map((r, i) => {
          const label = t('mobile.account.wallet_n', {n: r.number});
          return (
            <View key={r.address} style={[styles.row, i < rows.length - 1 && styles.rowDivider]}>
              <View style={styles.text}>
                <View style={styles.nameLine}>
                  <Text style={styles.name} numberOfLines={1}>
                    {label}
                  </Text>
                  <WalletQr of={{name: label, address: r.address}} />
                </View>
                <Text style={styles.addr}>{asShown(r.address)}</Text>
              </View>
              <HiddenSwitch hidden={off.has(r.address)} name={label} onPress={() => (off.has(r.address) ? restore(r.address) : hideWallet(r.address, network))} />
            </View>
          );
        })}
      </SettingsGroup>
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 20, paddingBottom: 32},
    row: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16, minHeight: 56},
    rowDivider: {borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border},
    text: {flex: 1, gap: 3},
    nameLine: {flexDirection: 'row', alignItems: 'center', gap: 8},
    name: {color: c.text, fontSize: 15, fontWeight: '600', flexShrink: 1},
    addr: {color: c.subtext, fontSize: 13, fontFamily: MONO, fontWeight: '700', lineHeight: 18},
  });

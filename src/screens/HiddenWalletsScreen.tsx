import React, {useEffect, useMemo} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {RootStackParamList} from '@/App';
import {useVaults} from '@/core/vault-store';
import {useHiddenWallets} from '@/core/account-mode';
import {asShown} from '@/core/format';
import {WalletQr} from '@/components/ReceiveSheet';
import {hiddenGroups, hiddenIn} from '@/components/hidden-groups';
import {SettingsGroup} from '@/components/SettingsRow';
import {useT} from '@/i18n';
import {MONO, useStyles, type Colors} from '@/theme';
import {walletRows} from '@/core/wallet-groups';

/**
 * Account details › Hidden wallets, in wallet mode: the normal wallets hidden from their list, by seed phrase,
 * each with Restore, as {RemovedVaultsScreen} is for smart ones. Closes itself once there is nothing left on it.
 */
export function HiddenWalletsScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation();
  const vaults = useVaults((s) => s.vaults);
  const hidden = useHiddenWallets((s) => s.hidden);
  const restore = useHiddenWallets((s) => s.restore);
  const {group} = useRoute<RouteProp<RootStackParamList, 'HiddenWallets'>>().params;
  const rows = useMemo(() => {
    const its = hiddenIn(group, vaults);
    return walletRows(vaults, hidden, 'hidden').filter((r) => its(r.entry));
  }, [vaults, hidden, group]);

  useEffect(() => {
    if (rows.length === 0) nav.goBack();
  }, [rows.length, nav]);

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="automatic" style={styles.container} contentContainerStyle={styles.body}>
      {hiddenGroups(rows, (r) => r.entry, t).map((g) => (
        <SettingsGroup key={g.id} label={g.label}>
          {g.items.map((r, i) => {
            const label = t('mobile.account.wallet_n', {n: r.number});
            return (
              <View key={r.address} style={[styles.row, i < g.items.length - 1 && styles.rowDivider]}>
                <View style={styles.text}>
                  <View style={styles.nameLine}>
                    <Text style={styles.name} numberOfLines={1}>
                      {label}
                    </Text>
                    <WalletQr of={{name: label, address: r.address}} />
                  </View>
                  <Text style={styles.addr}>{asShown(r.address)}</Text>
                </View>
                <Pressable
                  onPress={() => restore(r.address)}
                  hitSlop={8}
                  style={({pressed}) => [styles.restore, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={`${t('mobile.vaults.restore')}: ${label}`}>
                  <Text style={styles.restoreText}>{t('mobile.vaults.restore')}</Text>
                </Pressable>
              </View>
            );
          })}
        </SettingsGroup>
      ))}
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
    restore: {backgroundColor: c.accentSoft, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7},
    restoreText: {color: c.accent, fontSize: 14, fontWeight: '700'},
    pressed: {opacity: 0.6},
  });

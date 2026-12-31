import React, {useState} from 'react';
import {ScrollView, StyleSheet, Text, View} from 'react-native';
import {useRoute, type RouteProp} from '@react-navigation/native';
import type {RootStackParamList} from '@/App';
import {hideAccount} from '@/core/home-view';
import {eachWallet, useVaults, vaultLabel} from '@/core/vault-store';
import {vaultAddressOf} from '@/core/active-vault';
import {networkLabel, useNetwork} from '@/core/network-store';
import type {Network} from '@/core/chain';
import {asShown} from '@/core/format';
import {WalletQr} from '@/components/ReceiveSheet';
import {hiddenIn} from '@/components/hidden-groups';
import {HiddenSwitch} from '@/components/HiddenSwitch';
import {SettingsGroup} from '@/components/SettingsRow';
import {useT} from '@/i18n';
import {useStyles, type Colors, MONO} from '@/theme';

/**
 * Wallet details › Hidden accounts: what was hidden from the list, each to be shown again, or hidden once more ({HiddenSwitch}).
 *
 * Removing only ever hid an entry (see {VaultRef.hidden}), so showing it brings it back exactly as it
 * was — its name, its number, the key that signs for it — under the owner it was listed under.
 */
export function RemovedVaultsScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const network = useNetwork((s) => s.network);
  const all = useVaults((s) => s.vaults);
  const restore = useVaults((s) => s.restore);
  const {group} = useRoute<RouteProp<RootStackParamList, 'RemovedVaults'>>().params;
  // Those hidden as the page was opened: one shown again stays where it is.
  const [opened] = useState(() => eachWallet(all.filter((v) => v.hidden)).filter(hiddenIn(group, all)).map((v) => v.index));
  const list = opened.flatMap((index) => all.find((v) => v.index === index) ?? []);
  const label = (n: number) => t('mobile.app.vault_n', {n});

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="automatic" style={styles.container} contentContainerStyle={styles.body}>
      <SettingsGroup>
        {list.map((v, i) => {
          // A received vault exists on its own chain only: its address there, named by that chain.
          const here = vaultAddressOf(v, network);
          const elsewhere = !!v.vault && !here;
          const address = elsewhere ? v.vault! : here;
          return (
            <View key={v.index} style={[styles.row, i < list.length - 1 && styles.rowDivider]}>
              <View style={styles.text}>
                <View style={styles.nameLine}>
                  <Text style={styles.name} numberOfLines={1}>
                    {vaultLabel(v, label, all)}
                  </Text>
                  {address ? <WalletQr of={{name: vaultLabel(v, label, all), entry: v}} /> : null}
                </View>
                {address ? <Text style={styles.addr}>{asShown(address)}</Text> : null}
                {elsewhere && v.network ? <Text style={styles.sub}>{networkLabel(v.network as Network, t)}</Text> : null}
              </View>
              <HiddenSwitch hidden={!!v.hidden} name={vaultLabel(v, label, all)} onPress={() => (v.hidden ? restore(v.index) : hideAccount(v.index))} />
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
    sub: {color: c.subtext, fontSize: 12},
  });

import React from 'react';
import {ScrollView, StyleSheet} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {NetworkIcon} from '@/components/NetworkSwitcher';
import {SettingsGroup, SettingsRow} from '@/components/SettingsRow';
import {accountOn} from '@/core/account-mode';
import {networkLabel} from '@/core/network-store';
import {actOn, useAllNetworks} from '@/core/network-view';
import {useFeePayers} from '@/vault/useFeePayer';
import {useWatchedNetworks} from '@/vault/watch-only';
import {useT} from '@/i18n';
import {useStyles, type Colors} from '@/theme';

/**
 * A wallet's Network fee on every network, a row each: who pays there. One opens that network's own page
 * ({NetworkFeeScreen}), as the security level's rows do (PendingChangesScreen).
 */
export function NetworkFeesScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const payerOn = useFeePayers();
  // Those it has an address on that is this phone's to set.
  const networks = useAllNetworks().filter((n) => accountOn(n).address);
  const watched = useWatchedNetworks(networks);
  return (
    <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical contentInsetAdjustmentBehavior="automatic" style={styles.container} contentContainerStyle={styles.body}>
      <SettingsGroup>
        {networks.map((n, i) => (
          <SettingsRow
            key={n}
            icon="stableCoinAsGas"
            leading={<NetworkIcon network={n} size={29} />}
            title={networkLabel(n, t)}
            sub={t(watched.has(n) ? 'mobile.watch.label' : payerOn(n) === 'owner' ? 'mobile.fees.payer_owner' : 'mobile.fees.payer_vault')}
            onPress={() => {
              actOn(n);
              nav.navigate('NetworkFee');
            }}
            last={i === networks.length - 1}
          />
        ))}
      </SettingsGroup>
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, paddingBottom: 32},
  });

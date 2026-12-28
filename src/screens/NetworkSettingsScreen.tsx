import React from 'react';
import {ScrollView, StyleSheet} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {isShown, kindOf, NETWORKS, networkLabel, useNetwork} from '@/core/network-store';
import {setTestnets} from '@/core/network-view';
import {ALL_LABEL, AllNetworksIcon, NetworkIcon} from '@/components/NetworkSwitcher';
import {SettingsGroup, SettingsRow} from '@/components/SettingsRow';
import {useT} from '@/i18n';
import {useStyles, type Colors} from '@/theme';
import type {Network} from '@/core/chain';

/**
 * Settings › Network: this phone's view of the chains, the same for every vault and needing no
 * signature. First which networks the picker lists, mainnets and testnets apart. The app is on one kind
 * or the other: All testnets moves the whole of it, and only then is there which of them to list; then the way to the RPC nodes it reads each one from.
 */
export function NetworkSettingsScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const network = useNetwork((s) => s.network);
  const setShown = useNetwork((s) => s.setShown);
  const shown = useNetwork((s) => s.shown);
  const testnets = kindOf(network) === 'testnets';
  const listed = (n: Network) => isShown(shown, n);
  // The one in front stays listed, and so does the last of a kind: there is always one to be on.
  const stays = (n: Network) => n === network || (listed(n) && NETWORKS.filter((x) => kindOf(x) === kindOf(n) && listed(x)).length === 1);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.body} contentInsetAdjustmentBehavior="automatic">
      {(['mainnets', 'testnets'] as const).map((kind) => (
        <SettingsGroup key={kind} label={t(`mobile.settings.${kind}`)} footer={kind === 'testnets' ? t('mobile.settings.all_testnets_note') : undefined}>
        {kind === 'testnets' ? (
          <SettingsRow
            icon="network"
            leading={<AllNetworksIcon size={29} kind="testnets" />}
            title={t(ALL_LABEL.testnets)}
            toggle={{value: testnets, onValueChange: setTestnets}}
            last={!testnets}
          />
        ) : null}
        {NETWORKS.filter((n) => kindOf(n) === kind && (kind === 'mainnets' || testnets)).map((n, i, rows) => (
          <SettingsRow
            key={n}
            icon="network"
            leading={<NetworkIcon network={n} size={29} />}
            title={networkLabel(n, t)}
            toggle={{value: listed(n), onValueChange: (v) => setShown(n, v), disabled: stays(n)}}
            last={i === rows.length - 1}
          />
        ))}
      </SettingsGroup>
      ))}

      <SettingsGroup>
        <SettingsRow icon="network" title={t('mobile.rpc.title')} onPress={() => nav.navigate('RpcNodes')} last />
      </SettingsGroup>
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {flexGrow: 1, padding: 16, gap: 24},
  });

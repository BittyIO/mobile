import React from 'react';
import {Platform, ScrollView, StyleSheet} from 'react-native';
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {isTronNetwork} from '@/core/chain';
import {useNetwork} from '@/core/network-store';
import {useService} from '@/core/services-store';
import {BigCard} from '@/components/BigCard';
import {type SettingsIconName} from '@/components/SettingsIcon';
import {useStyles, type Colors} from '@/theme';
import {useT} from '@/i18n';

/**
 * Choose wallet › Add a new wallet: every way to get one, a large card each. A generated one (from a
 * seed phrase: {GenerateWalletScreen}), something the user has elsewhere (a key, a phrase, a
 * multisig), or a hardware wallet. The same page from both lists: `kind` is the one it was opened from.
 */
export function AddWalletScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {kind} = useRoute<RouteProp<RootStackParamList, 'AddWallet'>>().params;
  const network = useNetwork((s) => s.network);
  // Tron has no multisigs, and Settings › Services can switch them off.
  const multisig = useService('multisig') && !isTronNetwork(network);

  const card = (icon: SettingsIconName, title: string, onPress: () => void, sub?: string) => <BigCard icon={icon} title={title} sub={sub} onPress={onPress} />;

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}>
      {card('newKey', t('mobile.account.generate'), () => nav.navigate('GenerateWallet', {kind}))}
      {card('importKey', t('mobile.phrases.import_key'), () => nav.navigate('ImportPrivateKey'))}
      {card('importPhrase', t('mobile.phrases.import'), () => nav.navigate('AddRecoveryPhrase', {mode: 'import', toTop: true}))}
      {multisig ? card('importMultisig', t('mobile.safemode.import'), () => nav.navigate('AddSafeVault', {existing: true})) : null}
      {/* Smart wallets' list only: it is listed there. */}
      {kind === 'vault' && !isTronNetwork(network) ? card('watch', t('mobile.watch.title'), () => nav.navigate('WatchWallet')) : null}
      {/* By cable, on Android only: Bluetooth, all an iPhone has, is not supported yet. */}
      {Platform.OS === 'android' ? card('wallet', t('mobile.hardware.title'), () => nav.navigate('HardwareWallets'), 'USB') : null}
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 12, paddingBottom: 32},
  });

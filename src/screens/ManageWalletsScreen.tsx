import React from 'react';
import {ScrollView, StyleSheet} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {useNetwork} from '@/core/network-store';
import {useVaults} from '@/core/vault-store';
import {useGeneralWallet, useHiddenWallets, useWalletMode} from '@/core/account-mode';
import {BigCard} from '@/components/BigCard';
import {useStyles, type Colors} from '@/theme';
import {useT} from '@/i18n';
import {walletRows} from './WalletListScreen';

/**
 * Choose wallet › the header's cog: the seed phrases, the imported private keys, and what was hidden
 * from the list. Getting a wallet is Add a new wallet's, and everything about one
 * wallet its details'. The same page from the smart wallets' list and the normal wallets', but for
 * whose hidden ones it offers.
 */
export function ManageWalletsScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const network = useNetwork((s) => s.network);
  const vaults = useVaults((s) => s.vaults);
  const hidden = useHiddenWallets((s) => s.hidden);
  // What was removed from the list this page was opened from: normal wallets in wallet mode, smart
  // wallets otherwise. Offered only once there is something to restore.
  const wallet = useWalletMode(network);
  const general = useGeneralWallet((s) => s.enabled);
  const walletsRemoved = walletRows(vaults, hidden, 'hidden').length > 0;
  // With every normal wallet removed there is no switching to wallet mode, so theirs is offered here
  // as well: otherwise nothing could bring one back.
  const stranded = !wallet && general && walletsRemoved && walletRows(vaults, hidden, 'shown').length === 0;
  const removedVaults = !wallet && vaults.some((v) => v.hidden);
  const removedWallets = (wallet && walletsRemoved) || stranded;

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}>
      <BigCard icon="phrases" title={t('mobile.phrases.title')} onPress={() => nav.navigate('RecoveryPhrases')} />
      {/* Always here: every imported key, so none is ever out of reach (a multisig's second owner has no
          wallet of its own, a hidden wallet no details to open), and importing one. */}
      <BigCard icon="keys" title={t('mobile.phrases.imported_keys')} onPress={() => nav.navigate('PrivateKeys')} />
      {removedVaults ? <BigCard icon="hidden" title={t('mobile.vaults.hidden_wallets')} onPress={() => nav.navigate('RemovedVaults')} /> : null}
      {removedWallets ? (
        <BigCard icon="hidden" title={t('mobile.vaults.hidden_wallets')} sub={stranded ? t('mobile.account.wallet') : undefined} onPress={() => nav.navigate('HiddenWallets')} />
      ) : null}
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 12, paddingBottom: 32},
  });

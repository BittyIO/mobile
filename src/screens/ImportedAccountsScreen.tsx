import React, {useState} from 'react';
import {ScrollView, StyleSheet} from 'react-native';
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {PickerList} from '@/components/AssetPicker';
import {useGroupName} from '@/components/PhraseAvatar';
import {showToast} from '@/components/Toast';
import {WalletIcon} from '@/components/WalletIcon';
import {shortAddress} from '@/core/format';
import {useUserNames} from '@/core/user-names';
import {useVaults, vaultLabel, walletKeyOf} from '@/core/vault-store';
import {groupOf, importedElsewhere, importedInside, moveOut, moveToAccount, pickGroup, userKind} from '@/core/wallet-groups';
import {useT} from '@/i18n';
import {useStyles, type Colors} from '@/theme';

/** None for one only watched: its icon, the eye, says it. */
const KIND = {key: 'mobile.phrases.kind_key', safe: 'mobile.safemode.menu', watch: null} as const;

/**
 * The plus › From imported accounts: the imported keys, multisigs and watched addresses this phone has, to choose one;
 * nothing to import again. `into`, from a wallet's details: the ones in other wallets, and the one tapped moves into that
 * one. Without it, from Choose wallet: the ones inside a wallet, and the one tapped becomes a wallet of its own, named as any new one.
 */
export function ImportedAccountsScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const into = useRoute<RouteProp<RootStackParamList, 'ImportedAccounts'>>().params?.into;
  const walletName = useGroupName();
  // As they were when the page opened: the one tapped does not go from under the finger as the page leaves.
  const [vaults] = useState(() => useVaults.getState().vaults);
  const [found] = useState(() => (into ? importedElsewhere(into, vaults) : importedInside(vaults)));
  const [done, setDone] = useState(false);

  const items = found.map(({own, entry, alone}) => {
    const kind = userKind(own);
    const at = walletKeyOf(entry.index, vaults);
    const says = [kind === 'phrase' || !KIND[kind] ? null : t(KIND[kind]), at.startsWith('0x') ? shortAddress(at) : null, alone ? null : walletName(groupOf(entry, vaults))];
    return {
      key: own,
      // By itself, it goes by its wallet's name, as in Choose wallet.
      label: alone ? walletName(own) : vaultLabel(entry, (n) => t('mobile.app.vault_n', {n})),
      sub: says.filter(Boolean).join(' · '),
      icon: <WalletIcon icon={entry.icon} of={entry.index} size={36} />,
    };
  });

  const choose = (own: string) => {
    const it = found.find((x) => x.own === own);
    if (!it || done) return;
    setDone(true);
    if (!into) {
      moveOut(own);
      pickGroup(own);
      return nav.replace('NameWallet', {id: own});
    }
    const name = it.alone ? useUserNames.getState().of[own] : undefined;
    moveToAccount(own, into);
    // Its wallet's name would be gone with that wallet: the account keeps it, if it has none.
    if (name && !it.entry.name) useVaults.getState().rename(it.entry.index, name);
    showToast('success', t('mobile.walleticon.moved'));
    nav.goBack();
  };

  return (
    <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical contentInsetAdjustmentBehavior="automatic" style={styles.container} contentContainerStyle={styles.body}>
      <PickerList items={items} onSelect={choose} />
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, paddingBottom: 40},
  });

import React, {useState} from 'react';
import {Alert, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {Button} from '@/components/Button';
import {WalletIcon, WalletIconGrid} from '@/components/WalletIcon';
import {useAccountModes, useWalletMode, walletMode} from '@/core/account-mode';
import {useNetwork} from '@/core/network-store';
import {nextAccountOf, phraseOf, useVaults, vaultLabel} from '@/core/vault-store';
import {walletIcon, type WalletIconName} from '@/core/wallet-icons';
import {addressesUpTo} from '@/wallet/keyring';
import {useWallet} from '@/wallet/store';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/**
 * A wallet's name and icon. Account details › the plus: the next wallet of the seed phrase `group`, once it has its name and its icon. Nothing
 * is made until Add. From a wallet's pencil there (`index`), that wallet's own, kept by Save.
 *
 * One key, its wallet and its smart wallet. One Face ID prompt derives it, and fills in any account of the
 * phrase still without an address. The smart wallet is counterfactual until its first action, like every new one.
 */
export function NewWalletScreen() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {group, index: editing} = useRoute<RouteProp<RootStackParamList, 'NewWallet'>>().params;
  const walletOn = useWalletMode(useNetwork((s) => s.network));
  const [was] = useState(() => useVaults.getState().vaults.find((v) => v.index === editing));
  const makes = editing == null;
  const normal = makes && walletOn;
  // What it would be called unnamed. A normal wallet goes by its number and has no name to give.
  const [given] = useState(() => {
    if (was) return vaultLabel({...was, name: ''}, (n) => t('mobile.app.vault_n', {n}));
    const n = nextAccountOf(useVaults.getState().vaults, group ?? '') + 1;
    return t(normal ? 'mobile.account.wallet_n' : 'mobile.app.vault_n', {n});
  });
  const [name, setName] = useState(was?.name || given);
  const [icon, setIcon] = useState<WalletIconName>(walletIcon(was?.icon));
  const [busy, setBusy] = useState(false);

  const save = () => {
    if (editing == null) return;
    const {rename, setIcon: mark} = useVaults.getState();
    // Cleared, or left as it is numbered: unnamed.
    rename(editing, name.trim() === given ? '' : name);
    mark(editing, icon);
    nav.goBack();
  };

  const add = async () => {
    if (!group) return;
    setBusy(true);
    try {
      const {vaults, setOwner, add: list, rename, setIcon: mark} = useVaults.getState();
      const network = useNetwork.getState().network;
      const account = nextAccountOf(vaults, group);
      const missing = vaults.filter((v) => !v.owner && !v.safe && !v.vault && phraseOf(v) === group);
      const upTo = Math.max(account, ...missing.map((v) => v.account ?? v.index)) + 1;
      const addrs = await addressesUpTo(upTo, group);
      // Face ID turned down: still here, to try again.
      if (!addrs?.[account]) return;
      missing.forEach((v) => addrs[v.account ?? v.index] && setOwner(v.index, addrs[v.account ?? v.index]));
      const index = list(addrs[account], {phrase: group, account});
      // Left as it was, it stays unnamed, and is numbered in whichever language the app is in.
      if (name.trim() && name.trim() !== given) rename(index, name);
      mark(index, icon);
      if (walletMode(network)) useAccountModes.getState().set(network, addrs[account], 'wallet');
      useWallet.getState().selectVault(index);
      if (nav.isFocused()) nav.goBack();
    } catch (e) {
      Alert.alert(t('vault.failed'), String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}>
      <View style={styles.preview}>
        <WalletIcon icon={icon} of={editing} size={80} />
        {normal ? <Text style={styles.fixed}>{given}</Text> : null}
      </View>
      {normal ? null : (
        <View style={styles.part}>
          <Text style={styles.heading}>{t('mobile.walleticon.name')}</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder={given}
            placeholderTextColor={c.subtext}
            maxLength={40}
            autoCorrect={false}
            returnKeyType="done"
            clearButtonMode="while-editing"
            editable={!busy}
            style={styles.name}
            accessibilityLabel={t('mobile.walleticon.name')}
          />
        </View>
      )}
      <View style={styles.part}>
        <Text style={styles.heading}>{t('mobile.walleticon.title')}</Text>
        <View style={styles.card}>
          <WalletIconGrid value={icon} of={editing} onPick={setIcon} />
        </View>
      </View>
      <Button title={t(makes ? 'vault.add' : 'vault.save')} onPress={() => (makes ? void add() : save())} loading={busy} disabled={busy} />
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 20, paddingBottom: 40},
    preview: {alignItems: 'center', gap: 10, paddingTop: 8},
    fixed: {color: c.text, fontSize: 19, fontWeight: '600'},
    part: {gap: 8},
    heading: {color: c.subtext, fontSize: 13, fontWeight: '600', paddingHorizontal: 16},
    name: {color: c.text, fontSize: 17, minHeight: 56, backgroundColor: c.card, borderRadius: 20, paddingHorizontal: 16},
    card: {backgroundColor: c.card, borderRadius: 20, paddingHorizontal: 8, paddingVertical: 16},
  });

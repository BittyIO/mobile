import React, {useState} from 'react';
import {ActivityIndicator, Alert, ScrollView, StyleSheet} from 'react-native';
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {isTronNetwork} from '@/core/chain';
import {useNetwork} from '@/core/network-store';
import {useService} from '@/core/services-store';
import {useAccountModes} from '@/core/account-mode';
import {nextAccountOf, nextNumberOf, phraseOf, useVaults} from '@/core/vault-store';
import {addressesUpTo, listPhrases, phraseLabel} from '@/wallet/keyring';
import {useWallet} from '@/wallet/store';
import {SettingsGroup, SettingsRow as Row} from '@/components/SettingsRow';
import {useColors, useStyles, type Colors} from '@/theme';
import {useT} from '@/i18n';

/**
 * Add a new wallet › Generate a new wallet: the next account of a seed phrase already here, a new
 * phrase, or a new multisig. `kind` is the list it was opened from, and so what the account is put in front as.
 */
export function GenerateWalletScreen() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {kind} = useRoute<RouteProp<RootStackParamList, 'GenerateWallet'>>().params;
  const network = useNetwork((s) => s.network);
  const vaults = useVaults((s) => s.vaults);
  // Tron has no multisigs, and Settings › Services can switch them off.
  const multisig = useService('multisig') && !isTronNetwork(network);
  const [phrases] = useState(() => listPhrases());
  const [busy, setBusy] = useState<string | null>(null);

  /** The name the phrase's next wallet will have. Each phrase counts its own. */
  const nextName = (phrase: string) =>
    kind === 'vault'
      ? t('mobile.app.vault_n', {n: nextNumberOf(vaults, phrase)})
      : t('mobile.account.wallet_n', {n: nextAccountOf(vaults, phrase) + 1});

  /**
   * The phrase's next account: one key, its wallet and its smart wallet. One Face ID prompt derives
   * it, and fills in any account of the phrase still without an address. The smart wallet is
   * counterfactual until its first action, like every new one.
   */
  const generate = async (phrase: string) => {
    setBusy(phrase);
    try {
      const {setOwner, add} = useVaults.getState();
      const account = nextAccountOf(vaults, phrase);
      const missing = vaults.filter((v) => !v.owner && !v.safe && !v.vault && phraseOf(v) === phrase);
      const upTo = Math.max(account, ...missing.map((v) => v.account ?? v.index)) + 1;
      const addrs = await addressesUpTo(upTo, phrase);
      if (!addrs?.[account]) return;
      missing.forEach((v) => addrs[v.account ?? v.index] && setOwner(v.index, addrs[v.account ?? v.index]));
      const index = add(addrs[account], {phrase, account});
      if (kind === 'wallet') useAccountModes.getState().set(network, addrs[account], 'wallet');
      useWallet.getState().selectVault(index);
      nav.popToTop();
    } catch (e) {
      Alert.alert(t('vault.failed'), String((e as Error)?.message ?? e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}>
      {phrases.length ? (
        <SettingsGroup label={t('mobile.phrases.title')}>
          {phrases.map((p, i) => (
            <Row
              key={p.id}
              icon="phrases"
              title={phraseLabel(p, (n) => t('mobile.phrases.phrase_n', {n}))}
              sub={`＋ ${nextName(p.id)}`}
              right={busy === p.id ? <ActivityIndicator color={c.subtext} /> : undefined}
              chevron={false}
              onPress={busy ? undefined : () => void generate(p.id)}
              last={i === phrases.length - 1}
            />
          ))}
        </SettingsGroup>
      ) : null}
      <SettingsGroup>
        <Row icon="newKey" title={t('mobile.phrases.create')} onPress={busy ? undefined : () => nav.navigate('AddRecoveryPhrase', {mode: 'create', toTop: true})} last={!multisig} />
        {multisig ? <Row icon="multisig" title={t('mobile.safe.create_button')} onPress={busy ? undefined : () => nav.navigate('AddSafeVault')} last /> : null}
      </SettingsGroup>
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 20, paddingBottom: 32},
  });

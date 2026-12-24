import React, {useCallback, useState} from 'react';
import {ScrollView, StyleSheet} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {useT} from '@/i18n';
import {useStyles, type Colors} from '@/theme';
import {SettingsRow, SettingsGroup} from '@/components/SettingsRow';
import {getRiskConfig} from '@/vault/risk';
import {useVaultGate} from '@/vault/gate';
import {useWatching} from '@/vault/watch-only';
import {valuesInForce, type RiskValues} from '@/core/safety-levels';
import {RISK_TITLE, fmtRiskValue} from '@/components/riskFormat';
import {useWallet} from '@/wallet/store';
import {useNetwork} from '@/core/network-store';
import {useActiveVaultAddress} from '@/core/active-vault';
import {LOCK_ICON, LOCK_TITLE} from '@/core/lock-status';
import {isPhraseVerified} from '@/wallet/phrase-backup';
import {listPhrases} from '@/wallet/keyring';
import {useRotationOn} from '@/wallet/rotation-store';
import {useVaults} from '@/core/vault-store';
import {isTronNetwork} from '@/core/chain';

/**
 * Security — three groups of rows, each opening what it names: the timelock, the
 * allow list, Send to new in 24 hours, Market trade slippage in 24 hours and the whitelist; the asset
 * manager, Ownership (and from it, transferring it) and Quantum-safe keys; Lock status (temporarily / forever locked) and the recovery
 * phrase. The writes live on the pages the rows open.
 */
export function SecurityScreen() {
  const {t} = useT();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const styles = useStyles(makeStyles);
  const owner = useWallet((s) => s.address);
  // Re-read on focus: the Recovery phrase page is where it is verified.
  // Every phrase on the phone has to be checked for the row to say so.
  const allVerified = () => listPhrases().every((p) => isPhraseVerified(p.id));
  const [phraseOk, setPhraseOk] = useState(allVerified);
  const [phraseCount, setPhraseCount] = useState(() => listPhrases().length);
  useFocusEffect(
    useCallback(() => {
      setPhraseOk(allVerified());
      setPhraseCount(listPhrases().length);
    }, []),
  );
  const network = useNetwork((s) => s.network);
  const vault = useActiveVaultAddress(network);
  // Only watched: this phone's seed phrases have nothing to do with it, so their row is left out.
  const watching = useWatching(network);
  const activeSafe = useVaults((s) => s.vaults.find((v) => v.index === s.activeIndex));
  const isSafe = !!activeSafe?.safe;
  // An imported private key has no one-time keys of a phrase to hand the vault on to.
  const isImportedKey = useVaults((s) => !!s.vaults.find((v) => v.index === s.activeIndex)?.imported);
  const quantumOn = useRotationOn(network, vault);

  // The lock state answers the Vault lock row: the shared gate, read again on focus and whenever a
  // write settles — the row's own page changes it.
  const {lockLevel} = useVaultGate();
  // The risk numbers answer their rows: the timelock, and the two allowances.
  const [risk, setRisk] = useState<RiskValues | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!vault) return;
      getRiskConfig(vault, network).then((r) => setRisk(valuesInForce(r)));
    }, [vault, network]),
  );
  // Every row answers with plain text on the right, as every other settings row does.
  const riskValue = (f: keyof RiskValues) => (risk ? fmtRiskValue(f, risk[f], t) : undefined);

  const lockValue = lockLevel == null ? undefined : t(LOCK_TITLE[lockLevel]);

  return (
    <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical contentInsetAdjustmentBehavior="automatic" style={styles.container} contentContainerStyle={styles.body}>
      {/* What the vault may touch and pay. Its contract's version is on Settings, after Security. */}
      <SettingsGroup>
        <SettingsRow icon="allowlist" title={t('mobile.settings.allow_list')} onPress={() => nav.navigate('VaultAssets')} />
        {/* No Guard row: the Overview's Guard button opens the same page, one tap from home. */}
        <SettingsRow icon="whitelist" title={t('mobile.settings.whitelisted_addresses')} onPress={() => nav.navigate('VaultWhitelist')} last />
      </SettingsGroup>
      {/* Who else may act for it, and handing it to another key. */}
      <SettingsGroup>
        {/* No status here: who it is and what is pending live on the asset manager's own page. */}
        <SettingsRow icon="delegation" title={t('mobile.vault.delegation')} onPress={() => nav.navigate('VaultAssetManager')} />
        <SettingsRow icon="ownership" title={t('mobile.vault.ownership')} onPress={() => nav.navigate('VaultOwnership')} last={isImportedKey && isTronNetwork(network)} />
        {/* Multisig stays once the wallet is one: a key's smart wallet is made a multisig's here
            (this key and other owners), and a multisig's owners and threshold are managed here. */}
        {isTronNetwork(network) ? null : (
          <SettingsRow
            icon="multisig"
            title={t(isSafe ? 'mobile.multisigsetup.title' : 'mobile.walletdetail.make_multisig')}
            onPress={() =>
              activeSafe?.safe ? nav.navigate('ManageMultisig', {safe: activeSafe.safe, payer: activeSafe.signer}) : nav.navigate('MakeMultisig')
            }
            last={isSafe || isImportedKey}
          />
        )}
        {/* A Safe's keys are its owners' to manage: there is no one key here to retire. An imported
            key has no fresh keys of a phrase to move to. */}
        {isSafe || isImportedKey ? null : (
          <SettingsRow
            icon="newKey"
            title={t('mobile.quantum.title')}
            value={t(quantumOn ? 'mobile.quantum.on' : 'mobile.quantum.off')}
            onPress={() => nav.navigate('QuantumSafe')}
            last
          />
        )}
      </SettingsGroup>
      {/* The last resorts: freezing the vault, and the phrase that restores the key. */}
      <SettingsGroup>
        <SettingsRow icon={LOCK_ICON[lockLevel ?? 0]} title={t('mobile.vault.vault_lock')} value={lockValue} onPress={() => nav.navigate('VaultLock')} last={watching} />
        {watching ? null : (
          <SettingsRow
            icon="recovery"
            title={phraseCount > 1 ? t('mobile.phrases.title') : t('mobile.settings.recovery_phrase')}
            // "Verified" once the words have been checked; nothing otherwise — a standing "Not
            // verified" read as a fault on every visit, where the page itself is where to deal with it.
            value={phraseOk ? t('mobile.settings.phrase_verified') : undefined}
            onPress={() => nav.navigate('RecoveryPhrases')} last />
        )}
      </SettingsGroup>
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {flexGrow: 1, padding: 16, gap: 20},
  });

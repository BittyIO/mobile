import React, {useLayoutEffect, useState} from 'react';
import {Keyboard, ScrollView, StyleSheet, Text} from 'react-native';
import {useNavigation, useRoute, type RouteProp} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {privateKeyToAddress} from 'viem/accounts';
import type {RootStackParamList} from '@/App';
import {Button} from '@/components/Button';
import {ImportedKeys} from '@/components/ImportedKeys';
import {QrScanner} from '@/components/QrScanner';
import {ScanButton} from '@/components/ScanIcon';
import {SecretKeyInput} from '@/components/SecretKeyInput';
import {showToast} from '@/components/Toast';
import {alertIfBiometricsRequired} from '@/components/biometrics-alert';
import {useRevealGuard} from '@/core/device-security';
import {parsePrivateKey} from '@/wallet/keyring';
import {hideOwnerWallets} from '@/vault/owner-wallets';
import {multisigNames} from '@/components/delete-key';
import {useVaults, type VaultRef} from '@/core/vault-store';
import {afterAdding} from '@/core/new-wallet';
import {joinAccount} from '@/core/wallet-groups';
import {useWallet} from '@/wallet/store';
import {useT} from '@/i18n';
import {useStyles, type Colors, MONO} from '@/theme';

/**
 * Vaults › Import a private key: a key from another wallet, kept on this phone behind Face ID like a
 * recovery phrase, and the vault it owns (the one the factory derives from it) put in front, listed
 * under Imported private keys. Below, the ones imported before ({ImportedKeys}).
 *
 * The key is typed, pasted or scanned (the header's button) into a hidden field and lives in this
 * page's state only until it is stored. A scanned key is filled in, not imported: that takes the button.
 */
export function ImportPrivateKeyScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {into} = useRoute<RouteProp<RootStackParamList, 'ImportPrivateKey'>>().params ?? {};
  const importKey = useWallet((s) => s.importKey);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Hidden while the screen is recorded or mirrored, as the recovery phrase is.
  const reveal = useRevealGuard();
  const [scanning, setScanning] = useState(false);
  const captured = reveal.captured;
  useLayoutEffect(() => {
    nav.setOptions({headerRight: () => <ScanButton onPress={() => setScanning(true)} disabled={busy || captured} />});
  }, [nav, busy, captured]);

  const onImport = async () => {
    setError(null);
    const key = parsePrivateKey(draft);
    if (!key) return setError(t('mobile.safe.invalid_key'));
    setBusy(true);
    try {
      const {vaults: before} = useVaults.getState();
      await importKey(key);
      joinAccount(into, before);
      // An owner of a multisig here: its own wallet is not listed. Slow network: the list does it later.
      const multisigs = await Promise.race([
        hideOwnerWallets(privateKeyToAddress(key)).catch(() => []),
        new Promise<VaultRef[]>((done) => setTimeout(() => done([]), 8000)),
      ]);
      Keyboard.dismiss();
      setDraft('');
      showToast('success', multisigs.length ? t('mobile.phrases.key_owner_of', {names: multisigNames(multisigs, t)}) : t('mobile.phrases.key_added'));
      afterAdding(nav, before, into);
    } catch (e) {
      if (alertIfBiometricsRequired(e, t)) return;
      setError(String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}>
      {reveal.captured ? (
        <Text style={styles.warn}>{t('mobile.settings.phrase_hidden_capture')}</Text>
      ) : (
        <SecretKeyInput
          onPage
          value={draft}
          onChangeText={(v) => {
            setDraft(v);
            setError(null);
          }}
          onSubmit={onImport}
          error={!!error}
        />
      )}
      {error ? <Text style={styles.warn}>{error}</Text> : null}
      <Button title={t('mobile.phrases.import_key_btn')} onPress={onImport} loading={busy} disabled={busy || !draft || reveal.captured} />
      <ImportedKeys />
      {/* The camera would show the key's code, so it closes when a recording starts. */}
      {scanning && !captured ? (
        <QrScanner
          visible
          parse={parsePrivateKey}
          hint={t('mobile.scan.key_hint')}
          onScan={(key) => {
            setScanning(false);
            setDraft(key);
            setError(null);
          }}
          onClose={() => setScanning(false)}
        />
      ) : null}
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 16, paddingBottom: 32},
    warn: {color: c.danger, fontSize: 13, lineHeight: 18},
    inputWrap: {flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: c.input, borderRadius: 12, paddingHorizontal: 14, borderWidth: 1, borderColor: 'transparent'},
    inputError: {borderColor: c.danger},
    input: {flex: 1, color: c.text, fontSize: 15, fontFamily: MONO, paddingVertical: 14},
    pill: {backgroundColor: c.card, borderRadius: 999, paddingVertical: 6, paddingHorizontal: 12},
    pillText: {color: c.accent, fontSize: 13, fontWeight: '600'},
    pressed: {opacity: 0.6},
  });

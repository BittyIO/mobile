import React, {useLayoutEffect, useState} from 'react';
import {Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {getAddress, isAddress} from 'viem';
import type {RootStackParamList} from '@/App';
import {publicClientFor} from '@/core/chain';
import {useMainNetworks} from '@/core/network-view';
import {useVaults} from '@/core/vault-store';
import {AddressInput} from '@/components/AddressInput';
import {Button} from '@/components/Button';
import {QrScanner} from '@/components/QrScanner';
import {ScanButton} from '@/components/ScanIcon';
import {showToast} from '@/components/Toast';
import {useWallet} from '@/wallet/store';
import {useT} from '@/i18n';
import {MONO, useColors, useStyles, type Colors} from '@/theme';

/** The longest adding waits to learn whether the address is a plain one. */
const LOOK_MS = 5_000;

/**
 * Add a new wallet › Watch a wallet: any address, looked at without its key. Typed, pasted or scanned;
 * nothing secret is asked for. One already on this phone is put in front instead.
 */
export function WatchWalletScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const c = useColors();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const networks = useMainNetworks();
  const [draft, setDraft] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  useLayoutEffect(() => {
    nav.setOptions({headerRight: () => <ScanButton onPress={() => setScanning(true)} disabled={busy} />});
  }, [nav, busy]);

  const fill = (x: string) => {
    setDraft(x.trim());
    setError(null);
  };

  const onAdd = async () => {
    if (!isAddress(draft)) return setError(t('mobile.safe.invalid_address'));
    Keyboard.dismiss();
    setBusy(true);
    try {
      const address = getAddress(draft);
      // No contract at it on any network: a plain address, whose Earn positions are read as a normal wallet's.
      const plain = await Promise.race([
        Promise.all(networks.map((n) => publicClientFor(n).getCode({address}))).then(
          (codes) => codes.every((x) => !x || x === '0x' || x.startsWith('0xef0100')),
          () => false,
        ),
        new Promise<boolean>((done) => setTimeout(() => done(false), LOOK_MS)),
      ]);
      const {index, existing} = useVaults.getState().addWatch(address, plain, name);
      useWallet.getState().selectVault(index);
      showToast('success', t(existing ? 'mobile.watch.already' : 'mobile.watch.added'));
      nav.popToTop();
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
      <View style={[styles.field, !!error && styles.fieldError]}>
        <AddressInput value={draft} onChangeText={fill} placeholder={t('mobile.watch.address')} valid={isAddress(draft)} style={styles.input} editable={!busy} />
        {draft ? null : (
          <Pressable style={({pressed}) => [styles.pill, pressed && styles.pressed]} onPress={async () => fill(await Clipboard.getString())} hitSlop={6} accessibilityRole="button">
            <Text style={styles.pillText}>{t('mobile.safe.paste')}</Text>
          </Pressable>
        )}
      </View>
      {error ? <Text style={styles.warn}>{error}</Text> : null}
      {/* Left empty, it is numbered as the others are ("Watch-only wallet 1"). */}
      <View style={styles.field}>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder={t('mobile.payments.recipient_name')}
          placeholderTextColor={c.subtext}
          maxLength={40}
          autoCorrect={false}
          returnKeyType="done"
          editable={!busy}
          style={styles.name}
        />
      </View>
      <Button title={t('vault.add')} onPress={onAdd} loading={busy} disabled={busy || !draft} />
      <QrScanner
        visible={scanning}
        onClose={() => setScanning(false)}
        onScan={(address) => {
          setScanning(false);
          fill(address);
        }}
      />
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 16},
    field: {flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 56, backgroundColor: c.input, borderRadius: 14, paddingLeft: 14, paddingRight: 10, borderWidth: 1, borderColor: 'transparent'},
    fieldError: {borderColor: c.danger},
    input: {flex: 1, color: c.text, fontSize: 14, fontFamily: MONO, paddingVertical: 16},
    name: {flex: 1, color: c.text, fontSize: 15, paddingVertical: 16},
    pill: {paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: c.accentSoft},
    pillText: {color: c.accent, fontSize: 13, fontWeight: '600'},
    warn: {color: c.danger, fontSize: 13, lineHeight: 18},
    pressed: {opacity: 0.6},
  });

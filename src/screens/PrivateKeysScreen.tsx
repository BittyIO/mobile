import React, {useCallback, useEffect, useState} from 'react';
import {ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useFocusEffect, useIsFocused, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {importedKeys} from '@/wallet/keyring';
import {asShown} from '@/core/format';
import {useVaults} from '@/core/vault-store';
import {multisigsOwnedBy} from '@/vault/safe-owners';
import {confirmDeleteKey, multisigNames, signedBy} from '@/components/delete-key';
import {BigCard} from '@/components/BigCard';
import {CopyButton} from '@/components/CopyButton';
import {SettingsGroup, makeSettingsStyles} from '@/components/SettingsRow';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors, MONO} from '@/theme';

/** An address shortened to its first and last six: 0x111111…000000. */
const shortAddr = (a: string) => `${a.slice(0, 8)}…${a.slice(-6)}`;

/**
 * Manage wallets › Imported private keys: every one of them, to show, copy or delete, and importing another. Each says what it
 * is for: the smart wallets it signs for and the multisigs the chain says it is an owner of, or none, or
 * that this could not be checked. Nothing secret is on this page: a key is shown on its own, behind
 * Face ID.
 */
export function PrivateKeysScreen() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const vaults = useVaults((s) => s.vaults);
  const [keys, setKeys] = useState(() => importedKeys());
  useFocusEffect(useCallback(() => setKeys(importedKeys()), []));

  // What each key is for, once the chain has said; checked again on coming back.
  const [use, setUse] = useState<Record<string, string>>({});
  const focused = useIsFocused();
  const sig = keys.join(',');
  useEffect(() => {
    if (!focused || !sig) return;
    let live = true;
    for (const k of sig.split(',') as `0x${string}`[])
      multisigsOwnedBy(k).then(({owned, unknown}) => {
        const names = multisigNames(
          vaults.filter((v) => signedBy(v, k) || owned.includes(v)),
          t,
        );
        if (live) setUse((u) => ({...u, [k]: names ? t('mobile.phrases.key_owner_of', {names}) : t(unknown ? 'mobile.phrases.key_unchecked' : 'mobile.phrases.key_no_wallet')}));
      });
    return () => {
      live = false;
    };
  }, [sig, focused, t, vaults]);

  const onKey = (key: `0x${string}`) =>
    Alert.alert(shortAddr(key), key, [
      {text: t('mobile.phrases.show_key'), onPress: () => nav.navigate('ExportPrivateKey', {address: key, imported: key})},
      {
        text: t('mobile.phrases.key_delete'),
        style: 'destructive',
        onPress: () =>
          void confirmDeleteKey(key, t, () => setKeys(importedKeys())),
      },
      {text: t('common.cancel'), style: 'cancel'},
    ]);

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}>
      {keys.length > 0 ? (
        <SettingsGroup>
          {keys.map((k, i) => (
            <Pressable
              key={k}
              style={({pressed}) => [styles.row, i < keys.length - 1 && styles.rowDivider, pressed && styles.pressed]}
              onPress={() => onKey(k)}
              accessibilityRole="button">
              <View style={styles.text}>
                <Text style={styles.addr}>{asShown(k)}</Text>
                {use[k] ? <Text style={styles.sub}>{use[k]}</Text> : <ActivityIndicator size="small" color={c.subtext} style={styles.spin} />}
              </View>
              <CopyButton address={k} size={17} />
              <Text style={styles.chev}>›</Text>
            </Pressable>
          ))}
        </SettingsGroup>
      ) : null}
      <BigCard icon="importKey" title={t('mobile.phrases.import_key')} onPress={() => nav.navigate('ImportPrivateKey', {stay: true})} />
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    ...makeSettingsStyles(c),
    container: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 20, paddingBottom: 32},
    text: {flex: 1, gap: 4},
    sub: {color: c.subtext, fontSize: 13},
    spin: {alignSelf: 'flex-start'},
    addr: {color: c.text, fontSize: 13, fontFamily: MONO, fontWeight: '700', lineHeight: 18},
    pressed: {opacity: 0.6},
  });

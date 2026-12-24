import React, {useEffect, useState} from 'react';
import {asShown} from '@/core/format';
import {Alert, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useRoute, type RouteProp} from '@react-navigation/native';
import Clipboard from '@react-native-clipboard/clipboard';
import QRCode from 'react-native-qrcode-svg';
import type {RootStackParamList} from '@/App';
import {Button} from '@/components/Button';
import {SettingsGroup} from '@/components/SettingsRow';
import {showToast} from '@/components/Toast';
import {useRevealGuard} from '@/core/device-security';
import {exportAccountKey, exportImportedKey} from '@/wallet/keyring';
import {keyPathOf} from '@/wallet/rotation-store';
import {privateKeyToAddress} from 'viem/accounts';
import {useT} from '@/i18n';
import {useStyles, type Colors, MONO} from '@/theme';

/**
 * Recovery phrases › a key › Show private key: one owner key, to take to another wallet — a vault
 * owner's key from a phrase (`phrase` and `account`), or a key imported on its own (`imported`).
 *
 * Like the recovery phrase: nothing shows until Reveal is tapped and Face ID passes, it lives in
 * this page's state only, it is hidden while the screen is recorded, and a screenshot pulls it with
 * a warning. The QR code comes and goes with it. Copying puts it on the clipboard, which the page warns about first.
 */
export function ExportPrivateKeyScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const params = useRoute<RouteProp<RootStackParamList, 'ExportPrivateKey'>>().params;
  const [key, setKey] = useState<string | null>(null);
  const reveal = useRevealGuard();

  useEffect(() => {
    if (reveal.screenshotCount > 0 && key) {
      setKey(null);
      Alert.alert(t('mobile.settings.phrase_screenshot_title'), t('mobile.phrases.export_screenshot'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reveal.screenshotCount]);

  const onReveal = async () => {
    try {
      // A smart wallet moved to a one-time key is owned by that key, not by the account's own.
      const once = keyPathOf(params.address);
      const k = params.imported ? await exportImportedKey(params.imported) : await exportAccountKey(once?.index ?? params.account ?? 0, params.phrase, once?.k);
      if (!k) return;
      // Never a key for another address than the one on the page: it would be kept as this one's backup.
      if (privateKeyToAddress(k).toLowerCase() !== params.address.toLowerCase()) return Alert.alert(t('mobile.walletdetail.key_mismatch'));
      setKey(k);
    } catch {
      // cancelled biometric prompt
    }
  };

  const onCopy = () =>
    Alert.alert(t('mobile.phrases.copy_key_title'), t('mobile.phrases.copy_key_body'), [
      {text: t('common.cancel'), style: 'cancel'},
      {
        text: t('mobile.phrases.copy_key'),
        onPress: () => {
          if (!key) return;
          Clipboard.setString(key);
          showToast('success', t('mobile.phrases.key_copied'));
        },
      },
    ]);

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.body}>
      <SettingsGroup>
        <View style={styles.box}>
          <Text style={styles.addrLabel}>{asShown(params.address)}</Text>
          <Text style={styles.warn}>{t('mobile.phrases.export_warning')}</Text>
        </View>
      </SettingsGroup>
      <SettingsGroup>
        <View style={styles.box}>
          {!key ? (
            <Pressable style={({pressed}) => [styles.revealBtn, pressed && styles.off]} onPress={onReveal}>
              <Text style={styles.revealText}>{t('mobile.settings.reveal_face_id')}</Text>
            </Pressable>
          ) : reveal.captured ? (
            <Text style={styles.warn}>{t('mobile.phrases.export_hidden_capture')}</Text>
          ) : (
            <>
              <Text style={styles.key} selectable={false}>
                {key}
              </Text>
              {/* The same key, to scan into another phone: the import pages' scan button reads it. */}
              <View style={styles.qr}>
                <QRCode value={key} size={200} backgroundColor="white" />
              </View>
              <View style={styles.btns}>
                <Button title={t('mobile.settings.hide')} variant="secondary" style={styles.btn} onPress={() => setKey(null)} />
                <Button title={t('mobile.phrases.copy_key')} style={styles.btn} onPress={onCopy} />
              </View>
            </>
          )}
        </View>
      </SettingsGroup>
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    body: {flexGrow: 1, padding: 16, gap: 20},
    box: {padding: 16, gap: 12},
    addrLabel: {color: c.subtext, fontSize: 13, fontFamily: MONO, lineHeight: 18},
    warn: {color: c.danger, fontSize: 14, lineHeight: 20, fontWeight: '600'},
    key: {color: c.text, fontSize: 15, fontFamily: MONO, lineHeight: 22, backgroundColor: c.bg, borderRadius: 10, padding: 12},
    // White in dark mode too, with a margin: cameras need both.
    qr: {alignSelf: 'center', padding: 16, borderRadius: 16, backgroundColor: 'white'},
    revealBtn: {minHeight: 48, paddingVertical: 8, borderRadius: 24, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center'},
    revealText: {color: c.onAccent, fontSize: 15, fontWeight: '700'},
    off: {opacity: 0.5},
    btns: {flexDirection: 'row', gap: 12},
    btn: {flex: 1},
  });

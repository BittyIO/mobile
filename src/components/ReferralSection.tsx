import React, {useCallback, useState} from 'react';
import {ActivityIndicator, Platform, Pressable, StyleSheet, Text, TextInput, View} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';
import type {Address} from 'viem';
import type {Network} from '@/core/chain';
import {SettingsGroup, SettingsRow as Row} from '@/components/SettingsRow';
import {SettingsIcon} from '@/components/SettingsIcon';
import {codeExists, referralStatus, setTypedReferral, usePendingReferral, validCode, type ReferralStatus} from '@/vault/referral';

const MONO = Platform.select({ios: 'Menlo', default: 'monospace'});

/**
 * Settings › Premium, the referral section.
 *
 * The last section, no header. Activated: a "Referral program" row to the smart wallet's referral code, its
 * sharing and its history (screens/ReferralScreen). Not activated yet: the friend's code it will be
 * activated with. Nothing is claimed from here — the code waits on the phone and is claimed at the activation,
 * which needs a deposit (vault/referral). A code from a referral link is fixed; a typed one can be
 * changed until then.
 */
export function ReferralSection({vault, network}: {vault: Address; network: Network}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const pending = usePendingReferral((s) => s.pending);
  const [status, setStatus] = useState<ReferralStatus | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    let live = true;
    referralStatus(vault, network)
      .then((s) => live && setStatus(s))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [vault, network]);
  useFocusEffect(load);

  if (!status) return null;
  const months = String(status.months);

  // Keep a typed code, once the server knows it.
  const save = async () => {
    const code = validCode(input);
    if (!code || busy) return;
    setBusy(true);
    setError(null);
    try {
      const exists = await codeExists(code, network);
      if (exists === false) setError(t('mobile.premium.ref_err_unknown'));
      else if (exists === null) setError(t('mobile.premium.ref_err_failed'));
      else if (setTypedReferral(code)) setInput('');
    } finally {
      setBusy(false);
    }
  };

  // Activated: the smart wallet's own code, on a page of its own (screens/ReferralScreen).
  if (status.code) {
    return (
      <SettingsGroup>
        <Row icon="referral" title={t('mobile.premium.ref_title')} value={`${status.rewarded} / ${status.cap}`} onPress={() => nav.navigate('Referral')} last />
      </SettingsGroup>
    );
  }

  // Claimed at an activation still on its way: the code it was claimed with.
  if (status.claimed) {
    return (
      <SettingsGroup>
        <View style={[styles.card, styles.head]}>
          <SettingsIcon name="referral" />
          <Text style={styles.body}>{t('mobile.premium.ref_claimed', {code: status.claimed.code, months})}</Text>
        </View>
      </SettingsGroup>
    );
  }
  if (!status.canClaim) return null;

  // Not activated, a code kept: fixed when it came from a link, changeable when typed.
  if (pending) {
    return (
      <SettingsGroup>
        <Row
          icon="referral"
          title={t('mobile.premium.ref_friend_code')}
          right={
            <>
              <Text style={styles.codeValue}>{pending.code}</Text>
              {pending.fromLink ? null : (
                <Pressable onPress={() => setTypedReferral('')} hitSlop={8} accessibilityRole="button">
                  <Text style={styles.change}>{t('mobile.premium.ref_change')}</Text>
                </Pressable>
              )}
            </>
          }
          chevron={false}
          last
        />
      </SettingsGroup>
    );
  }

  // Not activated, no code yet: type a friend's.
  const ready = !!validCode(input) && !busy;
  return (
    <View>
      <SettingsGroup>
        <View style={styles.claim}>
          <SettingsIcon name="referral" />
          <TextInput
            value={input}
            onChangeText={(v) => {
              setInput(v);
              setError(null);
            }}
            placeholder={t('mobile.premium.ref_have')}
            placeholderTextColor={c.subtext}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={12}
            returnKeyType="done"
            onSubmitEditing={save}
            style={[styles.input, !input && styles.inputEmpty]}
          />
          <Pressable onPress={save} disabled={!ready} hitSlop={8} accessibilityRole="button" style={[styles.apply, !ready && styles.off]}>
            {busy ? <ActivityIndicator color={c.onAccent} size="small" /> : <Text style={styles.applyText}>{t('mobile.premium.ref_save')}</Text>}
          </Pressable>
        </View>
      </SettingsGroup>
      {error ? <Text style={[styles.footer, {color: c.danger}]}>{error}</Text> : null}
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    card: {padding: 16, gap: 14},
    head: {flexDirection: 'row', alignItems: 'flex-start', gap: 12},
    body: {flex: 1, fontSize: 14, lineHeight: 20, color: c.text},
    codeValue: {fontFamily: MONO, fontSize: 16, fontWeight: '400', letterSpacing: 1, color: c.text},
    claim: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 16},
    input: {flex: 1, fontSize: 17, fontFamily: MONO, letterSpacing: 2, color: c.text, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, backgroundColor: c.input},
    inputEmpty: {fontFamily: undefined, letterSpacing: 0, fontSize: 15},
    apply: {height: 36, minWidth: 72, paddingHorizontal: 14, borderRadius: 10, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center'},
    applyText: {fontSize: 15, fontWeight: '600', color: c.onAccent},
    off: {opacity: 0.4},
    change: {fontSize: 15, color: c.accent, marginLeft: 8},
    footer: {color: c.subtext, fontSize: 12, lineHeight: 17, paddingHorizontal: 16, marginTop: 6},
  });

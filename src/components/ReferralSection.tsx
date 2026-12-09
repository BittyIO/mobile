import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Platform, Pressable, Share, StyleSheet, Text, TextInput, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import Clipboard from '@react-native-clipboard/clipboard';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';
import type {Address} from 'viem';
import type {Network} from '@/core/chain';
import {SettingsGroup, SettingsRow as Row} from '@/components/SettingsRow';
import Svg, {Path, Rect} from 'react-native-svg';
import {SettingsIcon} from '@/components/SettingsIcon';
import {Sheet} from '@/components/Sheet';
import {codeExists, referralLink, referralStatus, setTypedReferral, usePendingReferral, validCode, type ReferralStatus} from '@/vault/referral';

const MONO = Platform.select({ios: 'Menlo', default: 'monospace'});

/**
 * Settings › Premium, the referral section.
 *
 * Activated: "Invite a friend", the smart wallet's referral code; tapped, a sheet to copy it or share
 * the referral link. Not activated yet: "Invited by a friend", the friend's code it will be activated
 * with. Nothing is claimed from here — the code waits on the phone and is claimed at the activation,
 * which needs a deposit (vault/referral). A code from a referral link is fixed; a typed one can be
 * changed until then.
 */
export function ReferralSection({vault, network}: {vault: Address; network: Network}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const pending = usePendingReferral((s) => s.pending);
  const [status, setStatus] = useState<ReferralStatus | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [about, setAbout] = useState(false);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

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

  const copy = () => {
    if (!status.code) return;
    Clipboard.setString(status.code);
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  };
  const share = () => {
    if (status.code) Share.share({message: t('mobile.premium.ref_message', {code: status.code, months, link: referralLink(status.code)})}).catch(() => {});
  };

  // Activated: the smart wallet's own code to hand out.
  if (status.code) {
    const granted = status.claimed?.granted ? t('mobile.premium.ref_granted', {code: status.claimed.code, months}) : undefined;
    return (
      <SettingsGroup label={t('mobile.premium.ref_title')} labelInfo={() => setAbout(true)} footer={granted}>
        <Row icon="referral" title={t('mobile.premium.ref_code')} right={<Text style={styles.codeValue}>{status.code}</Text>} onPress={() => setOpen(true)} last />
        <Sheet visible={open} title={t('mobile.premium.ref_code')} onClose={() => setOpen(false)}>
          <View style={styles.sheet}>
            <Text style={styles.code} selectable>
              {status.code}
            </Text>
            <View style={styles.actions}>
              <Pressable onPress={copy} style={({pressed}) => [styles.round, styles.roundSoft, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={copied ? t('common.copied') : t('common.copy')}>
                <CopyGlyph color={copied ? c.success : c.accent} done={copied} />
              </Pressable>
              <Pressable onPress={share} style={({pressed}) => [styles.round, styles.roundFill, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t('mobile.premium.ref_share')}>
                <ShareGlyph color={c.onAccent} />
              </Pressable>
            </View>
          </View>
        </Sheet>
        <Sheet visible={about} title={t('mobile.premium.ref_title')} onClose={() => setAbout(false)}>
          <Text style={styles.about}>{t('mobile.premium.ref_note', {months, cap: String(status.cap), used: String(status.rewarded)})}</Text>
        </Sheet>
      </SettingsGroup>
    );
  }

  // Claimed at an activation still on its way: the code it was claimed with.
  if (status.claimed) {
    return (
      <SettingsGroup label={t('mobile.premium.ref_invited')}>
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
    const note = [pending.fromLink ? t('mobile.premium.ref_link_fixed') : null, t('mobile.premium.ref_pending', {code: pending.code, months})].filter(Boolean).join(' ');
    return (
      <SettingsGroup label={t('mobile.premium.ref_invited')} footer={note}>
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
      <SettingsGroup label={t('mobile.premium.ref_invited')}>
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
      <Text style={[styles.footer, error ? {color: c.danger} : null]}>{error ?? t('mobile.premium.ref_hint', {months})}</Text>
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    card: {padding: 16, gap: 14},
    head: {flexDirection: 'row', alignItems: 'flex-start', gap: 12},
    body: {flex: 1, fontSize: 14, lineHeight: 20, color: c.text},
    codeValue: {fontFamily: MONO, fontSize: 16, fontWeight: '400', letterSpacing: 1, color: c.text},
    sheet: {alignItems: 'center', gap: 24, paddingTop: 8, paddingBottom: 32},
    code: {fontFamily: MONO, fontSize: 32, fontWeight: '400', letterSpacing: 3, color: c.text},
    actions: {flexDirection: 'row', gap: 28},
    round: {width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center'},
    roundSoft: {backgroundColor: c.accentSoft},
    roundFill: {backgroundColor: c.accent},
    pressed: {opacity: 0.6},
    about: {fontSize: 15, lineHeight: 22, color: c.text, paddingHorizontal: 4, paddingBottom: 24},
    claim: {flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 16},
    input: {flex: 1, fontSize: 17, fontFamily: MONO, letterSpacing: 2, color: c.text, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, backgroundColor: c.input},
    inputEmpty: {fontFamily: undefined, letterSpacing: 0, fontSize: 15},
    apply: {height: 36, minWidth: 72, paddingHorizontal: 14, borderRadius: 10, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center'},
    applyText: {fontSize: 15, fontWeight: '600', color: c.onAccent},
    off: {opacity: 0.4},
    change: {fontSize: 15, color: c.accent, marginLeft: 8},
    footer: {color: c.subtext, fontSize: 12, lineHeight: 17, paddingHorizontal: 16, marginTop: 6},
  });

const stroke = (color: string) => ({stroke: color, strokeWidth: 2, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const});

/** lucide Copy; a check for a moment once copied. */
function CopyGlyph({color, done}: {color: string; done: boolean}) {
  const k = stroke(color);
  return (
    <Svg width={26} height={26} viewBox="0 0 24 24">
      {done ? (
        <Path d="M20 6 9 17l-5-5" {...k} strokeWidth={2.5} />
      ) : (
        <>
          <Rect x={9} y={9} width={11} height={11} rx={2} {...k} />
          <Path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" {...k} />
        </>
      )}
    </Svg>
  );
}

/** lucide Share: a box with an arrow leaving it. */
function ShareGlyph({color}: {color: string}) {
  const k = stroke(color);
  return (
    <Svg width={26} height={26} viewBox="0 0 24 24">
      <Path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" {...k} />
      <Path d="M16 6l-4-4-4 4" {...k} />
      <Path d="M12 2v13" {...k} />
    </Svg>
  );
}

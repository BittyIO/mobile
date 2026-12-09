import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Platform, Pressable, ScrollView, Share, StyleSheet, Text, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import Clipboard from '@react-native-clipboard/clipboard';
import Svg, {Path, Rect} from 'react-native-svg';
import {useT} from '@/i18n';
import {useLanguage} from '@/core/language-store';
import {useNetwork} from '@/core/network-store';
import {useActiveVaultAddress} from '@/core/active-vault';
import {useColors, useStyles, type Colors} from '@/theme';
import {SettingsGroup, SettingsRow as Row} from '@/components/SettingsRow';
import {Sheet} from '@/components/Sheet';
import {referralLink, referralStatus, type ReferralStatus} from '@/vault/referral';

const MONO = Platform.select({ios: 'Menlo', default: 'monospace'});

/**
 * Settings › Premium › Referral program: the smart wallet's referral code, to copy or share as a
 * referral link (the rules behind its ⓘ); the friend's code it was activated with; and every friend who used it — when, and whether the months came (they
 * wait for the friend's activation, and stop at the yearly cap). Friends are not named: the server
 * gives dates and outcomes only (web api/referral).
 */
export function ReferralScreen() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const language = useLanguage((s) => s.language);
  const network = useNetwork((s) => s.network);
  const vault = useActiveVaultAddress(network);
  const [status, setStatus] = useState<ReferralStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [about, setAbout] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!vault) return;
      let live = true;
      referralStatus(vault, network)
        .then((s) => {
          if (!live) return;
          setStatus(s);
          setFailed(!s);
        })
        .catch(() => live && setFailed(true));
      return () => {
        live = false;
      };
    }, [vault, network]),
  );

  if (!status?.code) {
    return <View style={[styles.container, styles.center]}>{failed ? <Text style={styles.note}>{t('mobile.premium.ref_err_failed')}</Text> : <ActivityIndicator />}</View>;
  }
  const code = status.code;
  const months = String(status.months);
  // This year's invites: the friends rewarded in the last 365 days (as the server counts them), then
  // those still waiting for their activation, oldest first; the rest of the cap is open.
  const yearAgo = Date.now() / 1000 - 365 * 24 * 60 * 60;
  const history = [...(status.history ?? [])].reverse();
  const used = [...history.filter((h) => h.rewarded && h.grantedAt != null && h.grantedAt > yearAgo), ...history.filter((h) => h.grantedAt == null)];
  const slots = Array.from({length: status.cap}, (_, i) => used[i] ?? null);
  const day = (s: number) => new Date(s * 1000).toLocaleDateString(language);

  const copy = () => {
    Clipboard.setString(code);
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  };
  const share = () => {
    Share.share({message: t('mobile.premium.ref_message', {code, months, link: referralLink(code)})}).catch(() => {});
  };

  return (
    <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical contentInsetAdjustmentBehavior="automatic" style={styles.container} contentContainerStyle={styles.body}>
      <SettingsGroup label={t('mobile.premium.ref_code')}>
        <View style={styles.card}>
          <Text style={styles.code} selectable>
            {code}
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
        {/* The friend's code this smart wallet was activated with, bottom right. */}
        {status.claimed ? <Text style={styles.by}>{t('mobile.premium.ref_by', {code: status.claimed.code})}</Text> : null}
      </SettingsGroup>

      {/* The year's invites, one row each: used (when), waiting for the friend's activation, or open. */}
      <SettingsGroup label={t('mobile.premium.ref_invites')} labelInfo={() => setAbout(true)}>
        {slots.map((h, i) => (
          <Row
            key={i}
            icon="referral"
            title={t('mobile.premium.ref_slot', {n: String(i + 1)})}
            value={!h ? t('mobile.premium.ref_slot_open') : h.grantedAt == null ? t('mobile.premium.ref_h_waiting') : day(h.grantedAt)}
            chevron={false}
            last={i === slots.length - 1}
          />
        ))}
      </SettingsGroup>
      <Sheet visible={about} title={t('mobile.premium.ref_invites')} onClose={() => setAbout(false)}>
        <Text style={styles.about}>{t('mobile.premium.ref_offer', {cap: String(status.cap), months})}</Text>
      </Sheet>
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    center: {alignItems: 'center', justifyContent: 'center', padding: 24},
    body: {flexGrow: 1, padding: 16, gap: 20},
    card: {alignItems: 'center', gap: 24, paddingVertical: 28, paddingHorizontal: 16},
    code: {fontFamily: MONO, fontSize: 32, fontWeight: '400', letterSpacing: 3, color: c.text},
    actions: {flexDirection: 'row', gap: 28},
    by: {alignSelf: 'flex-end', fontSize: 13, color: c.subtext, paddingHorizontal: 16, paddingBottom: 12, marginTop: -8},
    round: {width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center'},
    roundSoft: {backgroundColor: c.accentSoft},
    roundFill: {backgroundColor: c.accent},
    pressed: {opacity: 0.6},
    note: {fontSize: 13, lineHeight: 18, color: c.subtext},
    about: {fontSize: 15, lineHeight: 22, color: c.text, paddingHorizontal: 4, paddingBottom: 24},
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

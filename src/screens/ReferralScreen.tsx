import React, {useCallback, useEffect, useRef, useState} from 'react';
import {ActivityIndicator, Linking, Platform, Pressable, ScrollView, Share, StyleSheet, Text, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import Clipboard from '@react-native-clipboard/clipboard';
import Svg, {Circle, Path, Rect} from 'react-native-svg';
import {useT} from '@/i18n';
import {useLanguage} from '@/core/language-store';
import {useNetwork} from '@/core/network-store';
import {useActiveVaultAddress} from '@/core/active-vault';
import {useColors, useStyles, type Colors} from '@/theme';
import {SettingsGroup, SettingsRow as Row} from '@/components/SettingsRow';
import {Sheet} from '@/components/Sheet';
import {showToast} from '@/components/Toast';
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
  const [direct, setDirect] = useState(false);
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
  const message = t('mobile.premium.ref_message', {code, months, link: referralLink(code)});
  const share = () => {
    Share.share({message}).catch(() => {});
  };

  // Each app's own compose link; the share sheet when it cannot open. Facebook takes only the link,
  // never prefilled text: the referral page it opens carries the code.
  const shareTo = (k: Social) => {
    const link = referralLink(code);
    const text = encodeURIComponent(message);
    const urls: Record<Social, string[]> = {
      sms: [Platform.OS === 'ios' ? `sms:&body=${text}` : `sms:?body=${text}`],
      whatsapp: [`whatsapp://send?text=${text}`, `https://wa.me/?text=${text}`],
      x: [`https://x.com/intent/post?text=${text}`],
      facebook: [`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`],
      instagram: ['instagram://app', 'https://www.instagram.com/'],
    };
    setDirect(false);
    // Instagram takes no text from a link: the invitation goes on the clipboard, to paste there.
    if (k === 'instagram') {
      Clipboard.setString(message);
      showToast('success', t('mobile.premium.ref_ig_copied'));
    }
    const tryOpen = async () => {
      for (const u of urls[k]) {
        try {
          await Linking.openURL(u);
          return;
        } catch {
          // Not installed: the next one.
        }
      }
      share();
    };
    tryOpen();
  };

  const SocialButton = ({k}: {k: Social}) => {
    const name = k === 'sms' ? t('mobile.premium.ref_messages') : NAMES[k];
    return (
      <Pressable onPress={() => shareTo(k)} style={({pressed}) => [styles.social, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={name}>
        <View style={[styles.socialIcon, {backgroundColor: BG[k]}]}>
          <SocialGlyph name={k} />
        </View>
        <Text style={styles.socialName} numberOfLines={1}>
          {name}
        </Text>
      </Pressable>
    );
  };

  return (
    <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical contentInsetAdjustmentBehavior="automatic" style={styles.container} contentContainerStyle={styles.body}>
      {/* The code, copied from its row; the friend's code this smart wallet was activated with below. */}
      <SettingsGroup footer={status.claimed ? t('mobile.premium.ref_by', {code: status.claimed.code}) : undefined}>
        <Row
          icon="referral"
          title={t('mobile.premium.ref_code')}
          right={
            <View style={styles.inline}>
              <Text style={styles.code} selectable>
                {code}
              </Text>
              <Pressable onPress={copy} hitSlop={10} style={({pressed}) => pressed && styles.pressed} accessibilityRole="button" accessibilityLabel={copied ? t('common.copied') : t('common.copy')}>
                <CopyGlyph color={copied ? c.success : c.accent} done={copied} />
              </Pressable>
            </View>
          }
          chevron={false}
          last
        />
      </SettingsGroup>

      {/* Post the invitation publicly; a friend row's share sends it to one person instead. */}
      <SettingsGroup>
        <View style={styles.socials}>
          {PUBLIC.map((k) => (
            <SocialButton key={k} k={k} />
          ))}
        </View>
      </SettingsGroup>

      {/* The year's invites, one row each: used (when), waiting for the friend's activation, or open. */}
      <SettingsGroup label={t('mobile.premium.ref_invites')} labelInfo={() => setAbout(true)}>
        {slots.map((h, i) => (
          <Row
            key={i}
            icon="friend"
            title={t('mobile.premium.ref_slot', {n: String(i + 1)})}
            value={h ? (h.grantedAt == null ? t('mobile.premium.ref_h_waiting') : day(h.grantedAt)) : undefined}
            right={
              h ? undefined : (
                <Pressable onPress={() => setDirect(true)} hitSlop={10} style={({pressed}) => pressed && styles.pressed} accessibilityRole="button" accessibilityLabel={t('mobile.premium.ref_share')}>
                  <View style={styles.inline}>
                    <Text style={styles.open}>{t('mobile.premium.ref_slot_open')}</Text>
                    <ShareGlyph color={c.accent} />
                  </View>
                </Pressable>
              )
            }
            chevron={false}
            last={i === slots.length - 1}
          />
        ))}
      </SettingsGroup>
      <Sheet visible={direct} title={t('mobile.premium.ref_share')} onClose={() => setDirect(false)}>
        <View style={[styles.socials, styles.sheetRow]}>
          {DIRECT.map((k) => (
            <SocialButton key={k} k={k} />
          ))}
        </View>
      </Sheet>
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
    inline: {flexDirection: 'row', alignItems: 'center', gap: 12},
    code: {fontFamily: MONO, fontSize: 16, fontWeight: '400', letterSpacing: 1, color: c.text},
    open: {fontSize: 15, color: c.subtext},
    socials: {flexDirection: 'row', justifyContent: 'space-around', paddingVertical: 16, paddingHorizontal: 8},
    social: {alignItems: 'center', gap: 8, width: 72},
    socialIcon: {width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center'},
    socialName: {fontSize: 12, color: c.text},
    sheetRow: {justifyContent: 'center', gap: 32, paddingBottom: 32},
    pressed: {opacity: 0.6},
    note: {fontSize: 13, lineHeight: 18, color: c.subtext},
    about: {fontSize: 15, lineHeight: 22, color: c.text, paddingHorizontal: 4, paddingBottom: 24},
  });

const stroke = (color: string) => ({stroke: color, strokeWidth: 2, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const});

/** lucide Copy; a check for a moment once copied. */
function CopyGlyph({color, done}: {color: string; done: boolean}) {
  const k = stroke(color);
  return (
    <Svg width={21} height={21} viewBox="0 0 24 24">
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
    <Svg width={21} height={21} viewBox="0 0 24 24">
      <Path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" {...k} />
      <Path d="M16 6l-4-4-4 4" {...k} />
      <Path d="M12 2v13" {...k} />
    </Svg>
  );
}

type Social = 'sms' | 'whatsapp' | 'x' | 'facebook' | 'instagram';
/** Posted for everyone: the section under the code. */
const PUBLIC: Social[] = ['x', 'facebook', 'instagram'];
/** Sent to one friend: a friend row's share. */
const DIRECT: Social[] = ['sms', 'whatsapp'];
const NAMES: Record<Social, string> = {sms: 'Messages', whatsapp: 'WhatsApp', x: 'X', facebook: 'Facebook', instagram: 'Instagram'};
const BG: Record<Social, string> = {sms: '#34C759', whatsapp: '#25D366', x: '#000000', facebook: '#1877F2', instagram: '#E1306C'};

/** Each app's mark in white: a speech bubble (lucide), and the WhatsApp, X, Facebook and Instagram logos. */
function SocialGlyph({name}: {name: Social}) {
  const fill = {fill: '#fff', stroke: 'none'};
  return (
    <Svg width={26} height={26} viewBox="0 0 24 24">
      {name === 'sms' ? (
        <Path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" stroke="#fff" strokeWidth={2} fill="none" strokeLinecap="round" strokeLinejoin="round" />
      ) : name === 'whatsapp' ? (
        <Path
          {...fill}
          d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"
        />
      ) : name === 'x' ? (
        <Path {...fill} d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      ) : name === 'instagram' ? (
        <>
          <Rect x={2.5} y={2.5} width={19} height={19} rx={5} stroke="#fff" strokeWidth={2} fill="none" />
          <Circle cx={12} cy={12} r={4.2} stroke="#fff" strokeWidth={2} fill="none" />
          <Circle cx={17.4} cy={6.6} r={1.2} fill="#fff" />
        </>
      ) : (
        <Path {...fill} d="M14 13.5h2.5l1-4H14v-2c0-1.03 0-2 2-2h1.5V2.14c-.326-.043-1.557-.14-2.857-.14C11.928 2 10 3.657 10 6.7v2.8H7v4h3V22h4v-8.5z" />
      )}
    </Svg>
  );
}

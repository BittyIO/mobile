import React from 'react';
import {Image, Pressable, StyleSheet, Text, View} from 'react-native';
import Svg, {Path} from 'react-native-svg';
import {useUserPictures} from '@/core/user-pictures';
import {CHROME_SCALE} from '@/core/text-scale';
import {useColors} from '@/theme';
import type {UserKind} from '@/core/group-rule';
import {useUserNames} from '@/core/user-names';
import {useVaults} from '@/core/vault-store';
import {kindOf, useNetwork} from '@/core/network-store';
import {groupOf, useGroup, userKind} from '@/core/wallet-groups';
import {listPhrases, phraseLabel, usePhrasesVersion} from '@/wallet/keyring';
import {useT} from '@/i18n';

/** White is read on each of these, light and dark theme alike. */
const TINTS = ['#2563EB', '#7C3AED', '#DB2777', '#C2410C', '#047857', '#0E7490', '#4D7C0F', '#B91C1C'];

/** Every user's while the whole app is on the testnets (Settings › Network › All testnets), its picture too: no money here is real. */
const ON_TESTNETS = '#6B7280';

/** Any other user's mark, on the 24x24 grid: lucide KeyRound, Users, Eye. */
const MARK: Record<Exclude<UserKind, 'phrase'>, string> = {
  key: 'M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4zM16.5 7.5h.01',
  safe: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  watch: 'M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
};

/**
 * A user's picture, if it was given one; else its mark, on a disc of its own colour: a seed phrase's number, or the first letter of the name it
 * was given; an imported key's, a multisig's or a watched address's says which of these it is.
 * Gray on the testnets; `own`: its own look even then, where its picture is changed. `picture`: that one, or null for none, before it is kept.
 */
export function PhraseAvatar({group, size, own, picture: shown}: {group: string; size: number; own?: boolean; picture?: string | null}) {
  usePhrasesVersion();
  const kind = userKind(group);
  const phrases = listPhrases();
  const at = Math.max(0, phrases.findIndex((p) => p.id === group));
  // Told apart by the end of the address, which stays as others come and go.
  const tint = kind === 'phrase' ? at : parseInt(group.slice(-4), 16) || 0;
  const name = phrases[at]?.name;
  const kept = useUserPictures((s) => s.of[group]);
  const picture = shown === undefined ? kept : shown;
  const gray = useNetwork((s) => kindOf(s.network) === 'testnets') && !own;
  if (picture && !gray) return <Image source={{uri: picture}} style={{width: size, height: size, borderRadius: size / 2}} resizeMode="cover" />;
  return (
    <View style={[styles.disc, {width: size, height: size, borderRadius: size / 2, backgroundColor: gray ? ON_TESTNETS : TINTS[tint % TINTS.length]}]}>
      {kind === 'phrase' ? (
        <Text style={[styles.mark, {fontSize: size * 0.48}]} allowFontScaling={false}>
          {name ? [...name][0].toUpperCase() : at + 1}
        </Text>
      ) : (
        <Svg width={size * 0.56} height={size * 0.56} viewBox="0 0 24 24">
          <Path d={MARK[kind]} stroke="#fff" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </Svg>
      )}
    </View>
  );
}

/** What an account of each kind goes by until it is named: "Watch only #1", as a phrase is "Wallet 1". */
const KIND: Record<Exclude<UserKind, 'phrase'>, string> = {key: 'mobile.phrases.kind_key', safe: 'mobile.safemode.menu', watch: 'mobile.watch.label'};

/** What an account is called: the name it was given on its details, never its wallets'. */
export function useGroupName(): (group: string) => string {
  const {t} = useT();
  const vaults = useVaults((s) => s.vaults);
  const names = useUserNames((s) => s.of);
  usePhrasesVersion();
  return (group) => {
    const p = listPhrases().find((x) => x.id === group);
    if (p) return phraseLabel(p, (n) => t('mobile.phrases.phrase_n', {n}));
    const kind = userKind(group);
    if (names[group] || kind === 'phrase') return names[group] ?? '';
    // Hidden ones count too, so hiding one renames no other.
    const alike = [...new Set(vaults.map((v) => groupOf(v, vaults)))].filter((g) => userKind(g) === kind);
    return `${t(KIND[kind])} #${Math.max(0, alike.indexOf(group)) + 1}`;
  };
}

/** The top left of Home: the wallet in front, its picture and its name, or its picture alone (`bare`); tapped, the drawer of them all (AccountDrawer). */
export function PhraseSwitcher({onPress, bare}: {onPress: () => void; bare?: boolean}) {
  const {t} = useT();
  const c = useColors();
  const group = useGroup();
  const nameOf = useGroupName();
  return (
    <Pressable
      onPress={onPress}
      style={styles.row}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={`${t('mobile.phrases.choose')}: ${nameOf(group)}`}>
      <PhraseAvatar group={group} size={38} />
      {bare ? null : (
        <Text style={[styles.name, {color: c.text}]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={CHROME_SCALE}>
          {nameOf(group)}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: 280, flexShrink: 1},
  name: {fontSize: 21, fontWeight: '500', flexShrink: 1},
  disc: {alignItems: 'center', justifyContent: 'center'},
  mark: {color: '#fff', fontWeight: '700'},
});

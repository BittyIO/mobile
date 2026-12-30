import React from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import Svg, {Path} from 'react-native-svg';
import {SheetCard} from '@/components/SheetCard';
import {Sheet} from '@/components/Sheet';
import {useVaults} from '@/core/vault-store';
import {WALLET_ICONS, walletIcon, type WalletIconName} from '@/core/wallet-icons';
import {useOnlyWatched} from '@/vault/watch-only';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/** lucide's, on the 24x24 grid; white is read on each colour, light and dark theme alike. */
const LOOK: Record<WalletIconName, {tint: string; d: string}> = {
  wallet: {tint: '#2563EB', d: 'M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4'},
  treasury: {tint: '#A16207', d: 'M10 18v-7M11.12 2.198a2 2 0 0 1 1.76.006l7.866 3.847c.476.233.31.949-.22.949H3.474c-.53 0-.695-.716-.22-.949zM14 18v-7M18 18v-7M3 22h18M6 18v-7'},
  saving: {tint: '#DB2777', d: 'M19 5c-1.5 0-2.8 1.4-3 2-3.5-1.5-11-.3-11 5 0 1.8 0 3 2 4.5V20h4v-2h3v2h4v-4c1-.5 1.7-1 2-2h2v-4h-2c0-1-.5-1.5-1-2V5zM2 9v1c0 1.1.9 2 2 2h1M16 11h.01'},
  investing: {tint: '#047857', d: 'M22 7 13.5 15.5 8.5 10.5 2 17M16 7h6v6'},
  spending: {tint: '#C2410C', d: 'M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4ZM3 6h18M16 10a4 4 0 0 1-8 0'},
  home: {tint: '#0E7490', d: 'M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'},
  family: {tint: '#7C3AED', d: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75'},
  travel: {tint: '#0369A1', d: 'M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z'},
  study: {tint: '#4F46E5', d: 'M21.42 10.922a1 1 0 0 0-.019-1.838L12.83 5.18a2 2 0 0 0-1.66 0L2.6 9.08a1 1 0 0 0 0 1.832l8.57 3.908a2 2 0 0 0 1.66 0zM22 10v6M6 12.5V16a6 3 0 0 0 12 0v-3.5'},
  work: {tint: '#92400E', d: 'M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16M4 6h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z'},
  health: {tint: '#BE185D', d: 'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7ZM3.22 12H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27'},
  emergency: {tint: '#4D7C0F', d: 'M22 12a10.06 10.06 1 0 0-20 0ZM12 12v8a2 2 0 0 0 4 0M12 2v1'},
};

/** lucide Eye: of a wallet this phone can only watch, in place of the first icon, which is every other's until one is chosen. */
const WATCHED = {tint: '#475569', d: 'M2.06 12.35a1 1 0 0 1 0-.7 10.75 10.75 0 0 1 19.88 0 1 1 0 0 1 0 .7 10.75 10.75 0 0 1-19.88 0M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0'};

/** The mark a wallet was given (vault-store `setIcon`), on a disc of its colour. The entry `of`, where it can only be watched: the eye until it is given another, which then has a little eye at its corner. */
export function WalletIcon({icon, size, of}: {icon: string | undefined; size: number; of?: number}) {
  const {t} = useT();
  const watched = useOnlyWatched(of);
  const c = useColors();
  const given = walletIcon(icon);
  const eye = watched && given === WALLET_ICONS[0];
  const {tint, d} = eye ? WATCHED : LOOK[given];
  const badge = Math.round(size * 0.46);
  return (
    <View accessible={watched} accessibilityLabel={watched ? t('mobile.watch.label') : undefined} style={{width: size, height: size, borderRadius: size / 2, backgroundColor: tint, alignItems: 'center', justifyContent: 'center'}}>
      <Svg width={size * 0.54} height={size * 0.54} viewBox="0 0 24 24">
        <Path d={d} stroke="#fff" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
      {watched && !eye ? (
        <View style={{position: 'absolute', right: -size * 0.1, bottom: -size * 0.1, width: badge, height: badge, borderRadius: badge / 2, backgroundColor: WATCHED.tint, borderWidth: size < 24 ? 0.5 : 1.5, borderColor: c.card, alignItems: 'center', justifyContent: 'center'}}>
          <Svg width={badge * 0.66} height={badge * 0.66} viewBox="0 0 24 24">
            <Path d={WATCHED.d} stroke="#fff" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </Svg>
        </View>
      ) : null}
    </View>
  );
}

/** Every icon with its name under it, the one of now ringed; for the entry `of`, whose first is the eye where it can only be watched. */
export function WalletIconGrid({value, of, onPick}: {value: WalletIconName; of?: number; onPick: (icon: WalletIconName) => void}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const watched = useOnlyWatched(of);
  return (
    <View style={styles.grid}>
      {WALLET_ICONS.map((x) => {
        const on = x === value;
        const first = x === WALLET_ICONS[0];
        return (
          <Pressable key={x} onPress={() => onPick(x)} style={({pressed}) => [styles.cell, pressed && styles.pressed]} accessibilityRole="button" accessibilityState={{selected: on}}>
            <View style={[styles.ring, on && styles.ringOn]}>
              <WalletIcon icon={x} of={first ? of : undefined} size={48} />
            </View>
            <Text style={[styles.label, on && styles.labelOn]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {t(first && watched ? 'mobile.watch.label' : `mobile.walleticon.${x}`)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** On an account's list of wallets: a wallet's icon, tapped to change it ({WalletIconSheet}). */
export function WalletIconButton({icon, of, name, onPress}: {icon: string | undefined; of?: number; name: string; onPress: () => void}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  return (
    <Pressable onPress={onPress} hitSlop={8} style={({pressed}) => pressed && styles.pressed} accessibilityRole="button" accessibilityLabel={`${t('mobile.walleticon.title')}: ${name}`}>
      <WalletIcon icon={icon} of={of} size={40} />
    </Pressable>
  );
}

/** Another icon for the wallet entry `index` is; closed by the choice. */
export function WalletIconSheet({index, visible, onClose}: {index: number | null; visible: boolean; onClose: () => void}) {
  const {t} = useT();
  const icon = useVaults((s) => s.vaults.find((v) => v.index === index)?.icon);
  return (
    <Sheet visible={visible} title={t('mobile.walleticon.title')} onClose={onClose}>
      <SheetCard>
      <WalletIconGrid
        value={walletIcon(icon)}
        of={index ?? undefined}
        onPick={(x) => {
          if (index != null) useVaults.getState().setIcon(index, x);
          onClose();
        }}
      />
      </SheetCard>
    </Sheet>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    grid: {flexDirection: 'row', flexWrap: 'wrap', rowGap: 16},
    cell: {width: '25%', alignItems: 'center', gap: 6, paddingHorizontal: 2},
    ring: {padding: 3, borderRadius: 30, borderWidth: 2, borderColor: 'transparent'},
    ringOn: {borderColor: c.accent},
    label: {color: c.subtext, fontSize: 13},
    labelOn: {color: c.text, fontWeight: '600'},
    pressed: {opacity: 0.6},
  });

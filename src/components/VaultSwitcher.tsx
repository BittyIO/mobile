import React from 'react';
import {Pressable, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {PhraseAvatar, useGroupName} from '@/components/PhraseAvatar';
import {WalletIcon} from '@/components/WalletIcon';
import {useGroup} from '@/core/wallet-groups';
import {QuorumMark} from '@/components/QuorumMark';
import {useVaults, vaultLabel} from '@/core/vault-store';
import {useNetwork} from '@/core/network-store';
import {useWalletMode, walletNumber} from '@/core/account-mode';
import {useT} from '@/i18n';
import {useColors} from '@/theme';
import {CHROME_SCALE} from '@/core/text-scale';
import {useSafeQuorum} from '@/vault/useSafeQuorum';
import {useSharedQuorum} from '@/vault/useSharedQuorum';
import {WatchMark} from '@/components/WatchMark';
import {useAllNetworks, useShowsAll} from '@/core/network-view';
import {useOnlyWatched, useWatchOnly} from '@/vault/watch-only';

/**
 * The account in front, at the top right of Earn, Trade and Bridge: a button where there is a list to open (`onWallet`), else only said. In
 * wallet mode, the wallet's: "Wallet 1", "Wallet 2" (core/account-mode `walletNumber`).
 */
export function VaultSwitcher({home = false, beside, onWallet}: {home?: boolean; beside?: number; onWallet?: () => void}) {
  const {width} = useWindowDimensions();
  const {t} = useT();
  const c = useColors();
  const network = useNetwork((s) => s.network);
  const wallet = useWalletMode(network);
  const current = useVaults((s) => s.vaults.find((v) => v.index === s.activeIndex) ?? s.vaults[0]);
  // This phone can only watch it: on every network the Overview shows, elsewhere on the one in front.
  const showsAll = useShowsAll() && home;
  const every = useAllNetworks();
  const watched = useWatchOnly(current && !wallet ? [current] : [], showsAll ? every : [network]);
  // A multisig's "2/3" after its name: how many owners must sign, of how many. With every network shown,
  // only where all it is activated on say the same.
  const one = useSafeQuorum(wallet || showsAll ? null : current?.safe, network);
  const shared = useSharedQuorum(current && !wallet ? [current] : [], showsAll ? every : [network], true);
  const quorum = (current && shared.get(current.index)) ?? one;
  const eye = useOnlyWatched(wallet ? undefined : current?.index);
  if (!current) return null;
  // The general wallet is "Wallet N", the smart one "Smart wallet N" (or the name it was given).
  const label = wallet ? t('mobile.account.wallet_n', {n: walletNumber(current)}) : vaultLabel(current, (n) => t('mobile.app.vault_n', {n}));
  const marks = (
    <>
      {/* Only where its own icon, the eye, is not already there. */}
      {watched.has(current.index) && !eye ? <WatchMark /> : null}
      <QuorumMark of={quorum} />
    </>
  );
  const spoken = `${label}${quorum === 'mixed' ? `, ${t('mobile.vaults.tag_safe')}` : quorum ? ` ${quorum.threshold}/${quorum.owners}` : ''}${watched.has(current.index) ? `, ${t('mobile.watch.label')}` : ''}`;
  return (
    // As wide as leaves the way back and the title their places: any wider and iOS folds that into a ⋯ of its own.
    <View style={[styles.row, {maxWidth: beside ? width - beside : width / 2}]}>
      <Pressable
        onPress={onWallet}
        disabled={!onWallet}
        hitSlop={6}
        style={({pressed}) => [styles.names, pressed && styles.pressed]}
        accessibilityRole={onWallet ? 'button' : 'header'}
        accessibilityLabel={spoken}>
        <View style={[styles.row, styles.wallet, onWallet && [styles.button, {backgroundColor: c.card}]]}>
          <WalletIcon icon={current.icon} of={wallet ? undefined : current.index} size={18} />
          <Text style={[styles.name, styles.gray, {color: c.subtext}]} numberOfLines={1} maxFontSizeMultiplier={CHROME_SCALE}>
            {label}
          </Text>
          {marks}
        </View>
      </Pressable>
    </View>
  );
}

/** In its place where the page is of all the wallet's accounts: the wallet, by its picture and name. */
export function WalletButton({beside, onPress}: {beside: number; onPress?: () => void}) {
  const {width} = useWindowDimensions();
  const {t} = useT();
  const c = useColors();
  const group = useGroup();
  const name = useGroupName()(group);
  return (
    <View style={[styles.row, {maxWidth: width - beside}]}>
      <Pressable onPress={onPress} hitSlop={6} style={({pressed}) => [styles.names, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={`${name}, ${t('mobile.account.all_accounts')}`}>
        <View style={[styles.row, styles.wallet, styles.button, {backgroundColor: c.card}]}>
          <PhraseAvatar group={group} size={20} />
          <Text style={[styles.name, styles.gray, {color: c.subtext}]} numberOfLines={1} maxFontSizeMultiplier={CHROME_SCALE}>
            {name}
          </Text>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center', gap: 8},
  names: {flexShrink: 1},
  wallet: {gap: 6},
  // As Home's Edit widgets.
  button: {height: 36, borderRadius: 18, paddingLeft: 10, paddingRight: 12},
  pressed: {opacity: 0.6},
  name: {flexShrink: 1, fontSize: 17, fontWeight: '700'},
  gray: {fontSize: 15, fontWeight: '600'},
});

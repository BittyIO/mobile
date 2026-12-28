import React from 'react';
import {Pressable, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {WalletIcon} from '@/components/WalletIcon';
import {PhraseAvatar} from '@/components/PhraseAvatar';
import {QuorumMark} from '@/components/QuorumMark';
import {useVaults, vaultLabel} from '@/core/vault-store';
import {useGroup} from '@/core/wallet-groups';
import {useNetwork} from '@/core/network-store';
import {useWalletMode, walletNumber} from '@/core/account-mode';
import {useT} from '@/i18n';
import {useColors} from '@/theme';
import {CHROME_SCALE} from '@/core/text-scale';
import {useSafeQuorum} from '@/vault/useSafeQuorum';
import {useSharedQuorum} from '@/vault/useSharedQuorum';
import {useAllNetworks, useShowsAll} from '@/core/network-view';
import {useWatchOnly} from '@/vault/watch-only';

/**
 * The vault in front, on the page about one wallet: its account's picture, then its name. In wallet mode, the wallet's: "Wallet 1", "Wallet 2" (core/account-mode `walletNumber`).
 *
 * Opposite the chain in the right-hand corner ({NetworkSwitcher}), because the two together say
 * whose money the page is showing: which vault, on which chain. The address is not here: it sits
 * under the total on the Overview, beside the vault / wallet switch, and is copied from there.
 *
 * `picker`: the wallet alone, at the top right of Earn, Trade and Bridge, a button where the account has others to choose (`onWallet`), else only said.
 */
export function VaultSwitcher({stack = false, home = false, picker = false, beside, onWallet}: {stack?: boolean; home?: boolean; picker?: boolean; beside?: number; onWallet?: () => void} = {}) {
  const {width} = useWindowDimensions();
  const {t} = useT();
  const c = useColors();
  const group = useGroup();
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
  if (!current) return null;
  // The general wallet is "Wallet N", the smart one "Smart wallet N" (or the name it was given).
  const label = wallet ? t('mobile.account.wallet_n', {n: walletNumber(current)}) : vaultLabel(current, (n) => t('mobile.app.vault_n', {n}));
  const marks = (
    <>
      {watched.has(current.index) ? (
        <Text style={[styles.watch, {color: c.subtext, borderColor: c.border}]} numberOfLines={1} maxFontSizeMultiplier={CHROME_SCALE}>
          {t('mobile.watch.label')}
        </Text>
      ) : null}
      <QuorumMark of={quorum} />
    </>
  );
  const spoken = `${label}${quorum === 'mixed' ? `, ${t('mobile.vaults.tag_safe')}` : quorum ? ` ${quorum.threshold}/${quorum.owners}` : ''}${watched.has(current.index) ? `, ${t('mobile.watch.label')}` : ''}`;
  if (picker) {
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
            <WalletIcon icon={current.icon} size={22} />
            <Text style={[styles.name, styles.gray, {color: c.subtext}]} numberOfLines={1} maxFontSizeMultiplier={CHROME_SCALE}>
              {label}
            </Text>
            {marks}
          </View>
        </Pressable>
      </View>
    );
  }
  // In the native bar (iOS, see App.tsx), which keeps its own inset: as wide as leaves the way back and the settings clear.
  return (
    <View style={[styles.row, stack ? {maxWidth: width - 160} : styles.pill]}>
      <View
        style={[styles.row, styles.nameBtn]}
        accessible
        accessibilityRole="header"
        accessibilityLabel={spoken}>
        <PhraseAvatar group={group} size={28} />
        <Text style={[styles.name, {color: c.text}]} numberOfLines={1} maxFontSizeMultiplier={CHROME_SCALE}>
          {label}
        </Text>
        {marks}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', alignItems: 'center', gap: 8},
  // The bar's own inset, on the side the control sits — the mirror of NetworkSwitcher's.
  pill: {marginLeft: 10, maxWidth: 250},
  nameBtn: {flexShrink: 1},
  names: {flexShrink: 1},
  wallet: {gap: 6},
  // As Home's Edit widgets.
  button: {height: 36, borderRadius: 18, paddingLeft: 7, paddingRight: 12},
  pressed: {opacity: 0.6},
  name: {flexShrink: 1, fontSize: 17, fontWeight: '700'},
  gray: {fontSize: 15, fontWeight: '600'},
  // Never cut: a long name gives way to it.
  watch: {flexShrink: 0, fontSize: 12, fontWeight: '600', borderWidth: StyleSheet.hairlineWidth, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden'},
});

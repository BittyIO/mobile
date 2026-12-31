import React, {useCallback, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import Svg, {Path} from 'react-native-svg';
import {useVaultVersionRow} from '@/components/useVaultVersionRow';
import {useWalletMode} from '@/core/account-mode';
import {useActiveVaultAddress} from '@/core/active-vault';
import {appAheadOfVault} from '@/core/app-version';
import {autoUpgradeVault, useAutoUpgradeVersion} from '@/core/auto-upgrade-store';
import {useNetwork} from '@/core/network-store';
import {checkVaultUpgrade} from '@/vault/manage';
import {useWatching} from '@/vault/watch-only';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/** Upgrade cards closed since the app opened, by `${network}:${vault}:${version}`. */
const UPGRADE_TIP_CLOSED = new Set<string>();

/** First on Home, where it is of one account. `reload`: counted up by a pull. */
export function UpgradeCard({reload}: {reload: number}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const network = useNetwork((s) => s.network);
  const walletOn = useWalletMode(network);
  const vault = useActiveVaultAddress(network);
  // Only watched on the network in front: not this phone's to upgrade.
  const watching = useWatching(network);
  /**
   * "Upgrade your smart wallet", at the top: the server offers a newer release this app runs, and
   * the app is a minor release ahead of the smart wallet (app 1.3.x on 1.2.x; not 1.2.1 on 1.2.0).
   *
   * An app update reaches the phone on its own; the smart wallet stays on the release it was created
   * or last upgraded on until its owner signs an upgrade. Each release the app is built for adds what
   * the smart wallet can do, and on an older one those parts are off or refused — so the Overview
   * says so where it is seen first, and a tap upgrades it after a confirmation. Only with Auto upgrade off. ✕ hides it until the app is
   * next opened; it is back while the smart wallet is still behind.
   */
  // Tagged with the network and smart wallet it was read for: a switch shows nothing until the new
  // one answers, rather than the last network's card.
  // Tapped, the card upgrades in place: the same confirmation (version jump, what is new, fee, Face
  // ID) and relayed upgrade as Settings › Smart contracts, without going there.
  const upgradeRow = useVaultVersionRow();
  const [upgradeDue, setUpgradeDue] = useState<{key: string; from: string | null; to: string | null} | null>(null);
  const upgradeKey = vault ? `${network}:${vault.toLowerCase()}` : null;
  useFocusEffect(
    useCallback(() => {
      if (walletOn || !vault) {
        setUpgradeDue(null);
        return;
      }
      let live = true;
      const key = `${network}:${vault.toLowerCase()}`;
      checkVaultUpgrade(vault, network)
        .then((u) => {
          if (!live) return;
          // No implementation read: the chain did not answer (or the smart wallet is not activated).
          // Keep what was known for this one, so a failed read does not take the card away.
          if (!u.current) return setUpgradeDue((cur) => (cur?.key === key ? cur : null));
          const due = !!u.latest && !!u.latestVersion && !!u.currentVersion && appAheadOfVault(u.currentVersion);
          setUpgradeDue({key, from: u.currentVersion, to: due ? u.latestVersion : null});
        })
        .catch(() => {});
      return () => {
        live = false;
      };
      // Read again when an upgrade from the card lands, so the card goes.
    }, [walletOn, vault, network, reload, upgradeRow.confirming]),
  );
  const [upgradeClosedTick, setUpgradeClosedTick] = useState(0);
  // With Auto upgrade on (the default) the next write carries the upgrade in front of it
  // (vault/auto-upgrade), so there is nothing to ask: only a smart wallet set to upgrade by hand.
  useAutoUpgradeVersion((s) => s.v);
  const autoOn = !!vault && autoUpgradeVault(network, vault);
  const showUpgrade =
    !watching && !autoOn && !!upgradeDue?.to && upgradeDue.key === upgradeKey && !UPGRADE_TIP_CLOSED.has(`${upgradeKey}:${upgradeDue.to}`);
  const closeUpgrade = () => {
    if (upgradeKey && upgradeDue?.to) UPGRADE_TIP_CLOSED.add(`${upgradeKey}:${upgradeDue.to}`);
    setUpgradeClosedTick(upgradeClosedTick + 1);
  };

  return (
    <>
      {showUpgrade ? (
        <Pressable onPress={upgradeRow.onPress} accessibilityRole="button" style={styles.feeTip}>
          <View style={styles.feeTipIcon}>
            <Svg width={20} height={20} viewBox="0 0 24 24">
              <Path d="M12 19V5M5 12l7-7 7 7" stroke={c.accent} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            </Svg>
          </View>
          <View style={styles.feeTipText}>
            <Text style={styles.feeTipTitle}>{t('mobile.home.upgrade_tip_title')}</Text>
            <Text style={styles.feeTipBody}>
              {t(upgradeDue!.from ? 'mobile.home.upgrade_tip_body' : 'mobile.home.upgrade_tip_body_short', {from: upgradeDue!.from ?? '', to: upgradeDue!.to!})}
            </Text>
            <Text style={styles.upgradeTipLink}>{t(upgradeRow.confirming ? 'mobile.settings.vault_upgrading' : 'mobile.home.upgrade_tip_action')}</Text>
          </View>
          <Pressable onPress={closeUpgrade} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('common.close')} style={styles.feeTipClose}>
            <Svg width={14} height={14} viewBox="0 0 24 24">
              <Path d="M6 6l12 12M18 6L6 18" stroke={c.subtext} strokeWidth={2.4} strokeLinecap="round" />
            </Svg>
          </Pressable>
        </Pressable>
      ) : null}
      {/* Its confirmation: the version jump, what is new, the fee, Face ID. */}
      {upgradeRow.sheet}
    </>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    // An announcement, not a card of the vault's own: tinted in the accent so it reads as news.
    feeTip: {flexDirection: 'row', alignItems: 'flex-start', gap: 12, backgroundColor: c.accentSoft, borderRadius: 20, padding: 16, paddingRight: 36},
    feeTipIcon: {width: 36, height: 36, borderRadius: 18, backgroundColor: c.card, alignItems: 'center', justifyContent: 'center'},
    feeTipText: {flex: 1, gap: 4},
    feeTipTitle: {color: c.text, fontSize: 15, fontWeight: '700'},
    feeTipBody: {color: c.textMuted, fontSize: 13, lineHeight: 18},
    feeTipClose: {position: 'absolute', top: 14, right: 14, padding: 2},
    upgradeTipLink: {color: c.accent, fontSize: 13, fontWeight: '600', marginTop: 2},
  });

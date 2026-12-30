import React, {useCallback, useState} from 'react';
import {ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {SheetCard} from '@/components/SheetCard';
import type {RootStackParamList} from '@/App';
import {networkLabel} from '@/core/network-store';
import {useT} from '@/i18n';
import {useLanguage} from '@/core/language-store';
import {useStyles, useColors, useSheetColors, type Colors} from '@/theme';
import {NATIVE} from '@/core/chain';
import {usePrices} from '@/vault/usePrices';
import {useAssetCatalog} from '@/core/asset-catalog';
import {SettingsGroup, SettingsRow as Row} from '@/components/SettingsRow';
import {TINT} from '@/components/SettingsIcon';
import {ServiceIcon} from '@/components/ServiceIcon';
import {Button} from '@/components/Button';
import {Sheet} from '@/components/Sheet';
import {useVaultWrite} from '@/components/useVaultWrite';
import {usePremium} from '@/components/usePremium';
import {useVaultGate} from '@/vault/gate';
import {
  buyPremium,
  premiumCoins,
  type PremiumCoin,
  BRIDGE_FEE_BPS_NORMAL,
  COW_FEE_BPS,
  PREMIUM_BRIDGE_FEE_BPS,
  PREMIUM_COW_FEE_BPS,
  PREMIUM_SALE,
  PREMIUM_SWAP_FEE_BPS,
  PREMIUM_YIELD_FEE_BPS,
  SWAP_FEE_BPS,
  YIELD_FEE_BPS,
} from '@/vault/premium';
import {BRIDGE_FEE_CAP_USD, PREMIUM_BRIDGE_FEE_CAP_USD} from '@/vault/bridge';
import {REFERRAL} from '@/vault/referral';
import {ReferralSection} from '@/components/ReferralSection';

const pct = (bps: number) => `${bps / 100}%`;

/**
 * Settings › Premium: a year of half fees, bought from the vault's own balance.
 *
 * What it halves, fee by fee; until when it runs, once bought; and the purchase — paid in a
 * stablecoin the vault holds (the guard's yearly price, $99 if unset). Bought while on, the year adds
 * after the current end. On a vault still on a release without premium, the upgrade rides in front of
 * the purchase, in the same transaction.
 */
export function PremiumScreen() {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const sheetColors = useSheetColors();
  const c = useColors();
  const language = useLanguage((s) => s.language);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {vault, network, busy, ready, run, sheet} = useVaultWrite(() => reload());
  const {status, on, account, arriving, needsUpgrade, reload} = usePremium(vault, network);
  const {lockLevel} = useVaultGate();
  const catalog = useAssetCatalog(network);
  const nativeSym = NATIVE[network].symbol;
  // Priced as ETH or as WETH, whichever answers: either is the coin the vault pays with.
  const px = usePrices(network, 0, [nativeSym, NATIVE[network].wrapped]);
  const nativeUsd = px.get(nativeSym) ?? px.get(NATIVE[network].wrapped) ?? 0;
  const price = status?.price ?? 99;

  // Every coin it may pay with — the stablecoins and the chain's coin — with what the vault holds of
  // each, free and in a position it can withdraw in the same transaction (vault/premium premiumCoins).
  const [coins, setCoins] = useState<PremiumCoin[] | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!vault) return;
      let live = true;
      premiumCoins(vault, network, price, nativeUsd)
        .then((cs) => live && setCoins(cs))
        .catch(() => live && setCoins([]));
      return () => {
        live = false;
      };
    }, [vault, network, price, nativeUsd]),
  );
  const iconOf = (sym: string) => catalog.find((a) => a.symbol === sym || (sym === nativeSym && a.symbol === NATIVE[network].wrapped))?.icon;
  const fmt = (v: number, a: PremiumCoin) => v.toLocaleString(undefined, {maximumFractionDigits: a.symbol === nativeSym ? 4 : 2});

  // The owner's premium, wherever it was bought: its end is what the first row says.
  const until = account ? new Date(account.until * 1000).toLocaleDateString(language) : null;
  const upgrade = !!status && !status.supported && status.offered;
  // Bought elsewhere and not here yet: a purchase here would start its own year from today, not add
  // after the one on its way. Extend once it has landed (or on the network it was bought on).
  const behind = arriving || needsUpgrade;
  const canBuy = ready && !!status?.offered && coins != null && (lockLevel ?? 0) === 0 && !behind;
  const from = account && account.network !== network ? networkLabel(account.network, t) : null;
  const title = on ? t('mobile.premium.extend') : t('mobile.premium.buy');

  // Buy opens the choice of what to pay with; a coin that cannot cover the price, free and in Earn
  // together, is shown but cannot be picked.
  const [choosing, setChoosing] = useState(false);
  const payWith = (coin: PremiumCoin) => {
    if (!coin.can || !vault) return;
    setChoosing(false);
    // After the sheet has gone: the confirm sheet is a sheet of its own.
    setTimeout(() => run('buy', title, (b) => buyPremium({account: b.account, vault: b.vault, network: b.network, coin, upgradeVault: upgrade})), 350);
  };
  const shown = coins ?? [];
  // "Your Premium from Base reaches this smart wallet once it is upgraded", the upgrade in blue.
  const [upgradeBefore, upgradeAfter = ''] = t('mobile.premium.needs_upgrade', {network: from ?? '', link: '\u0000'}).split('\u0000');

  if (!status) {
    return (
      <View style={[styles.container, styles.center]}>
        <ActivityIndicator />
      </View>
    );
  }

  return (
    <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical contentInsetAdjustmentBehavior="automatic" style={styles.container} contentContainerStyle={styles.body}>
      {/* First, where it stands: on, and until when; off, and what a year costs. */}
      <SettingsGroup>
        <Row
          icon="premium"
          title={account ? t('mobile.premium.on') : t('mobile.premium.off')}
          value={account && until ? t('mobile.premium.until', {date: until}) : PREMIUM_SALE ? t('mobile.premium.price', {price: `$${price}`}) : undefined}
          chevron={false}
          last
        />
      </SettingsGroup>
      {/* A pass carries it to the owner's vaults on the other networks (vault 1.3.2+); one that
          cannot take a pass waits for this vault's upgrade. */}
      {needsUpgrade && from ? (
        <Text style={styles.note}>
          {upgradeBefore}
          <Text style={styles.link} onPress={() => nav.navigate('VaultUpgrade')} suppressHighlighting>
            {t('mobile.premium.upgrade_link')}
          </Text>
          {upgradeAfter}
        </Text>
      ) : PREMIUM_SALE ? (
        // "One purchase covers…": about buying, so not where it is not sold.
        <Text style={styles.note}>{t('mobile.premium.everywhere')}</Text>
      ) : null}

      {/* Fee by fee, what it is now and what premium makes it. */}
      <SettingsGroup label={t('mobile.premium.halves')}>
        <Row icon="protocols" leading={<ServiceIcon name="Market" tint={TINT.protocols} />} title={t('mobile.premium.fee_trade')} value={`${pct(SWAP_FEE_BPS)} → ${pct(PREMIUM_SWAP_FEE_BPS)}`} chevron={false} />
        <Row icon="protocols" leading={<ServiceIcon name="Market" tint={TINT.timelock} />} title={t('mobile.premium.fee_orders')} value={`${pct(COW_FEE_BPS)} → ${pct(PREMIUM_COW_FEE_BPS)}`} chevron={false} />
        <Row icon="network" leading={<ServiceIcon name="Bridge" tint={TINT.network} />} title={t('mobile.bridge.tab')} value={`${pct(BRIDGE_FEE_BPS_NORMAL)} → ${pct(PREMIUM_BRIDGE_FEE_BPS)}\n${t('mobile.premium.max_amount', {amount: `$${BRIDGE_FEE_CAP_USD}`})} → ${t('mobile.premium.max_amount', {amount: `$${PREMIUM_BRIDGE_FEE_CAP_USD}`})}`} chevron={false} />
        <Row
          icon="autoYield"
          leading={<ServiceIcon name="Earn" tint={TINT.autoYield} />}
          title={t('mobile.premium.fee_earn')}
          value={`${pct(YIELD_FEE_BPS)} → ${pct(PREMIUM_YIELD_FEE_BPS)}`}
          chevron={false}
          last
        />
      </SettingsGroup>

      {/* Not sold in the iOS app: what premium it has is shown, nothing to buy or extend. */}
      {!PREMIUM_SALE ? null : !status.offered ? (
        <Text style={styles.note}>{t('mobile.premium.not_here')}</Text>
      ) : (
        <>
          <View style={styles.notes}>
            {(lockLevel ?? 0) > 0 ? <Text style={[styles.note, {color: c.danger}]}>{t('mobile.premium.locked')}</Text> : null}
          </View>

          <Button
            title={`${account ? t('mobile.premium.extend') : t('mobile.premium.buy')} · $${price}`}
            onPress={() => setChoosing(true)}
            loading={busy === 'buy'}
            disabled={!canBuy}
            locked={false}
          />
        </>
      )}
      {/* Last, the referral program: both get 3 months once the friend's smart wallet is activated. */}
      {REFERRAL && vault ? <ReferralSection vault={vault} network={network} /> : null}
      <Sheet visible={choosing} title={t('mobile.premium.pay_with')} onClose={() => setChoosing(false)}>
        <SheetCard style={styles.coins}>
        {coins == null ? (
          <View style={styles.pad}>
            <ActivityIndicator />
          </View>
        ) : shown.every((a) => !a.can) ? (
          <Text style={[styles.pad, styles.muted]}>{t('mobile.premium.need', {price: `$${price}`})}</Text>
        ) : null}
        {shown.map((a, i) => {
          const icon = iconOf(a.symbol);
          return (
            <Pressable
              key={a.asset}
              disabled={!a.can}
              onPress={() => payWith(a)}
              style={({pressed}) => [styles.coin, i > 0 && {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: sheetColors.border}, !a.can && styles.off, pressed && styles.off]}>
              {icon ? <Image source={{uri: icon}} style={styles.coinIcon} /> : <View style={styles.coinIcon} />}
              <Text style={styles.coinName}>{a.symbol}</Text>
              <View style={styles.amounts}>
                <Text style={styles.muted}>{fmt(a.free, a)}</Text>
                {/* What more sits in Earn, withdrawn with the purchase when the free balance is short. */}
                {a.inPositions > 0 ? <Text style={styles.small}>{t('mobile.premium.in_earn', {amount: fmt(a.inPositions, a)})}</Text> : null}
              </View>
            </Pressable>
          );
        })}
        </SheetCard>
      </Sheet>
      {sheet}
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    center: {alignItems: 'center', justifyContent: 'center'},
    body: {flexGrow: 1, padding: 16, gap: 20},
    pad: {padding: 16},
    coins: {padding: 0, gap: 0},
    muted: {fontSize: 15, color: c.subtext},
    coin: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingHorizontal: 16},
    coinIcon: {width: 28, height: 28, borderRadius: 14},
    coinName: {flex: 1, fontSize: 16, fontWeight: '600', color: c.text},
    amounts: {alignItems: 'flex-end'},
    small: {fontSize: 12, color: c.subtext},
    off: {opacity: 0.4},
    notes: {gap: 8, paddingHorizontal: 4},
    note: {fontSize: 13, lineHeight: 18, color: c.subtext},
    link: {color: c.accent, fontWeight: '600'},
  });

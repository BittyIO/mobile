import React, {useCallback, useState} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import type {Address} from 'viem';
import {useT} from '@/i18n';
import {useColors} from '@/theme';
import Svg, {Path} from 'react-native-svg';
import {TINT} from '@/components/SettingsIcon';
import {NATIVE, type Network} from '@/core/chain';
import {usePrices} from '@/vault/usePrices';
import {usePremium} from '@/components/usePremium';
import {pickPremiumCoin, premiumCalls, PREMIUM_SALE, PREMIUM_SHOWN, usePremiumOptIn, type PremiumCoin} from '@/vault/premium';
import {armPremiumRider, disarmPremiumRider} from '@/vault/premium-rider';

/**
 * The Premium box over a confirm button, and what it means for the page's fee.
 *
 * Shown where the vault can buy premium (its release sells it, or the server offers the upgrade that
 * does), is not premium yet, and holds enough to pay. Ticked, the operation buys a year of premium in
 * the same transaction ({armPremiumRider}) and runs at the premium fee, so the page shows the fee
 * halved. The tick is remembered ({usePremiumOptIn}).
 *
 * `halved`: the page's fee is the premium one — premium on, or being bought with this operation.
 */
export function usePremiumCheck(vault: Address | null | undefined, network: Network, walletOn: boolean) {
  const {status, on, account} = usePremium(walletOn ? null : vault, network);
  const optIn = usePremiumOptIn((s) => s.on);
  const setOptIn = usePremiumOptIn((s) => s.set);
  const sym = NATIVE[network].symbol;
  const px = usePrices(network, 0, [sym, NATIVE[network].wrapped]);
  const nativeUsd = px.get(sym) ?? px.get(NATIVE[network].wrapped) ?? 0;
  const [coin, setCoin] = useState<PremiumCoin | null>(null);
  // Not sold in this app: never offered here, so no box and nothing rides on a write.
  const offered = PREMIUM_SALE && !!status?.offered;
  const price = status?.price ?? 99;
  useFocusEffect(
    useCallback(() => {
      if (!vault || walletOn || !offered || on || account) {
        setCoin(null);
        return;
      }
      let live = true;
      pickPremiumCoin(vault, network, price, nativeUsd)
        .then((c) => live && setCoin(c))
        .catch(() => live && setCoin(null));
      return () => {
        live = false;
      };
    }, [vault, network, walletOn, offered, on, account, price, nativeUsd]),
  );

  // Not offered where the owner already has premium, bought on another network: it is on its way
  // here as a pass, and a purchase here before it lands would start a second year from today.
  const available = !walletOn && offered && !on && !account && !!coin;
  const buying = available && optIn;
  /** Before the operation's write: the purchase rides in front of it. */
  const arm = () => {
    if (buying && vault && coin) armPremiumRider(vault, network, {calls: premiumCalls(coin), upgrade: !status?.supported});
  };
  /** After it, gone through or not: nothing is left to ride on a later write. */
  const disarm = () => {
    if (vault) disarmPremiumRider(vault, network);
  };
  const element = available ? <PremiumToggle checked={optIn} price={price} onToggle={() => setOptIn(!optIn)} /> : null;
  // `crown`: the crown stands in for the fee label where premium is on — never, while the app does
  // not show premium (PREMIUM_SHOWN); the fee is still the one the vault pays.
  return {status, on, crown: on && PREMIUM_SHOWN, coin, buying, halved: on || buying, arm, disarm, element};
}

/**
 * The crown and the price, after the fee rate: tapped, it turns gold and this operation buys a year of
 * premium with it; tapped again, grey, and it does not. The choice is remembered.
 */
function PremiumToggle({checked, price, onToggle}: {checked: boolean; price: number; onToggle: () => void}) {
  const {t} = useT();
  const c = useColors();
  return (
    <Pressable
      onPress={onToggle}
      hitSlop={10}
      accessibilityRole="switch"
      accessibilityState={{checked}}
      accessibilityLabel={t('mobile.premium.title')}
      style={styles.toggle}>
      <PremiumIcon size={15} inline={false} color={checked ? TINT.premium : c.subtext} />
      <Text style={[styles.label, {color: checked ? TINT.premium : c.subtext}]}>{t('mobile.premium.price', {price: `$${price}`})}</Text>
    </Pressable>
  );
}

/**
 * A fee rate as the page states it: halved by premium, the full rate struck through before the half,
 * so what the box buys is seen where the fee is.
 */
export function FeeRate({full, half, halved, style}: {full: string; half: string; halved: boolean; style?: object}) {
  const c = useColors();
  if (!halved) return <Text style={style}>{full}</Text>;
  // Premium not shown: the rate the vault pays, stated plainly, nothing struck.
  if (!PREMIUM_SHOWN) return <Text style={style}>{half}</Text>;
  return (
    <Text style={style}>
      <Text style={[styles.struck, {color: c.subtext}]}>{full}</Text> <Text style={{color: c.accent}}>{half}</Text>
    </Text>
  );
}

/**
 * Bitty Premium's crown, in its gold, sized to sit in a line of text: where the fee is the premium
 * one, it stands in for the label.
 */
export function PremiumIcon({size = 15, inline = true, color = TINT.premium}: {size?: number; inline?: boolean; color?: string}) {
  const {t} = useT();
  return (
    <View accessible accessibilityLabel={t('mobile.premium.fee_label')} style={{width: size, height: size, transform: inline ? [{translateY: 2}] : []}}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path
          d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z"
          fill={color}
        />
        <Path d="M5 21h14" stroke={color} strokeWidth={2.5} strokeLinecap="round" />
      </Svg>
    </View>
  );
}

/**
 * Bitty's share of earnings, with the words said once: "~~5%~~ 2.5% of earnings", the struck rate and
 * the premium one where the translation puts the number ("收益的 ~~5%~~ 2.5%").
 */
export function EarnFeeRate({full, half, halved, style}: {full: number; half: number; halved: boolean; style?: object}) {
  const {t} = useT();
  const mark = '\u0001';
  const [before, after = ''] = t('mobile.earn.fee_of_earnings', {pct: mark}).split(`${mark}%`);
  return (
    <Text style={style}>
      {before}
      <FeeRate full={`${full}%`} half={`${half}%`} halved={halved} />
      {after}
    </Text>
  );
}

/** "Bitty Premium" beside a fee rate that premium has halved. */
export function PremiumTag({on}: {on: boolean}) {
  const {t} = useT();
  const c = useColors();
  if (!on || !PREMIUM_SHOWN) return null;
  return <Text style={[styles.tag, {color: c.accent}]}> · {t('mobile.premium.title')}</Text>;
}

const styles = StyleSheet.create({
  toggle: {flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 8},
  // As the network fee across from it reads: the same size, grey and figures.
  label: {fontSize: 12, fontVariant: ['tabular-nums']},
  tag: {fontSize: 13, fontWeight: '600'},
  struck: {textDecorationLine: 'line-through'},
});

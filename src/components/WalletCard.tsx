import React from 'react';
import {Pressable, StyleSheet} from 'react-native';
import Svg, {Path} from 'react-native-svg';
import {MoreIcon} from '@/components/TradeMenu';
import {useColors} from '@/theme';
import {useT} from '@/i18n';

/** The ⋯ at the right of a wallet's card on Choose wallet: opens its details (WalletDetailScreen). */
export function WalletMore({onPress, name}: {onPress: () => void; name: string}) {
  const {t} = useT();
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={({pressed}) => [styles.more, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${t('mobile.walletdetail.title')}: ${name}`}>
      <MoreIcon color={c.subtext} />
    </Pressable>
  );
}

/** lucide Pin, after the name of a wallet kept at the top of its list. */
export function PinMark() {
  const {t} = useT();
  const c = useColors();
  return (
    <Svg width={13} height={13} viewBox="0 0 24 24" accessibilityLabel={t('mobile.walletdetail.pin')}>
      <Path
        d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"
        stroke={c.subtext}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  more: {width: 36, height: 36, alignItems: 'center', justifyContent: 'center', marginRight: -8},
  pressed: {opacity: 0.6},
});

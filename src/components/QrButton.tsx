import React from 'react';
import {Pressable, StyleSheet} from 'react-native';
import Svg, {Path, Rect} from 'react-native-svg';
import {useT} from '@/i18n';
import {useColors} from '@/theme';

/** lucide QrCode. */
export function QrIcon({color, size}: {color: string; size: number}) {
  const st = {stroke: color, strokeWidth: 2, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const};
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect x={3} y={3} width={5} height={5} rx={1} {...st} />
      <Rect x={16} y={3} width={5} height={5} rx={1} {...st} />
      <Rect x={3} y={16} width={5} height={5} rx={1} {...st} />
      <Path d="M21 16h-3a2 2 0 0 0-2 2v3M21 21v.01M12 7v3a2 2 0 0 1-2 2H7M3 12h.01M12 3h.01M12 16v.01M16 12h1M21 12v.01M12 21v-1" {...st} />
    </Svg>
  );
}

/** A header button that puts an address up as a QR code (lucide QrCode). */
export function QrButton({onPress}: {onPress: () => void}) {
  const {t} = useT();
  const c = useColors();
  return (
    <Pressable
      style={({pressed}) => [styles.btn, pressed && styles.pressed]}
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={t('vault.receive')}>
      <QrIcon color={c.text} size={22} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: {width: 36, height: 36, alignItems: 'center', justifyContent: 'center'},
  pressed: {opacity: 0.5},
});

import React from 'react';
import {Pressable, StyleSheet, Text} from 'react-native';
import {EyeIcon} from '@/components/AssetList';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/** Hidden accounts, at the end of each: whether it is hidden or showing now. A tap makes it the other; it stays on the page, to be put back. */
export function HiddenSwitch({hidden, name, onPress}: {hidden: boolean; name: string; onPress: () => void}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const color = hidden ? c.subtext : c.accent;
  const word = t(hidden ? 'mobile.vaults.is_hidden' : 'mobile.vaults.is_showing');
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={({pressed}) => [styles.pill, {backgroundColor: hidden ? c.cardAlt : c.accentSoft}, pressed && styles.pressed]}
      accessibilityRole="switch"
      accessibilityState={{checked: !hidden}}
      accessibilityLabel={`${name}: ${word}`}>
      <EyeIcon off={hidden} color={color} size={16} />
      <Text style={[styles.word, {color}]}>{word}</Text>
    </Pressable>
  );
}

const makeStyles = (_: Colors) =>
  StyleSheet.create({
    pill: {flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7},
    word: {fontSize: 14, fontWeight: '700'},
    pressed: {opacity: 0.6},
  });

import React from 'react';
import {Pressable, StyleSheet, Text} from 'react-native';
import {useT} from '@/i18n';
import {useSheetStyles, type Colors} from '@/theme';

/** The ✕ at the top right of every popup sheet ({Sheet}, {FormSheet}). What was changed in one is kept already, or needs its own button: closing throws nothing away. */
export function SheetClose({onPress}: {onPress: () => void}) {
  const {t} = useT();
  const styles = useSheetStyles(makeStyles);
  return (
    <Pressable onPress={onPress} hitSlop={14} style={({pressed}) => pressed && styles.pressed} accessibilityRole="button" accessibilityLabel={t('vault.close')}>
      <Text style={styles.mark}>✕</Text>
    </Pressable>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    mark: {color: c.subtext, fontSize: 18},
    pressed: {opacity: 0.6},
  });

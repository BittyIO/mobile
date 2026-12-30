import React from 'react';
import {Pressable, StyleSheet, Text} from 'react-native';
import {useT} from '@/i18n';
import {useSheetStyles, type Colors} from '@/theme';

/** Done, at the top right of a popup sheet whose changes are already kept ({Sheet}, {FormSheet}): a button by its look, on the colour of the sheet's cards. */
export function DoneButton({onPress}: {onPress: () => void}) {
  const {t} = useT();
  const styles = useSheetStyles(makeStyles);
  return (
    <Pressable onPress={onPress} hitSlop={10} style={({pressed}) => [styles.button, pressed && styles.pressed]} accessibilityRole="button">
      <Text style={styles.text} numberOfLines={1}>
        {t('vault.done')}
      </Text>
    </Pressable>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    // Its end in line with the cards under it, and taller than the title without moving them down.
    button: {minHeight: 36, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 18, marginVertical: -7, marginRight: -8, backgroundColor: c.card},
    text: {color: c.accent, fontSize: 16, fontWeight: '600'},
    pressed: {opacity: 0.6},
  });

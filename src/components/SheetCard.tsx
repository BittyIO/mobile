import React from 'react';
import {StyleSheet, View, type StyleProp, type ViewStyle} from 'react-native';
import {useStyles, type Colors} from '@/theme';

/**
 * How every popup sheet looks: its top corners as round as the app's buttons read, the pages' ground
 * all over, its title too, and on that what it holds, in cards with a small corner.
 */
export const SHEET_RADIUS = 36;
export const SHEET_CARD_RADIUS = 12;

/**
 * Where the tallest sheets start: a little over the bar with the back button, so none of it shows
 * above them, and still under the clock. A phone with a short status bar has no room over the bar.
 */
export const sheetTop = (inset: number): number => (inset >= 44 ? inset - 6 : inset);

/** What a sheet holds, where it draws no card itself. `rows`: a list, each row with its own height. */
export function SheetCard({children, rows = false, style}: {children: React.ReactNode; rows?: boolean; style?: StyleProp<ViewStyle>}) {
  const styles = useStyles(makeStyles);
  return <View style={[styles.card, rows ? styles.rows : styles.text, style]}>{rows ? <View style={styles.lines}>{children}</View> : children}</View>;
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    card: {backgroundColor: c.card, borderRadius: SHEET_CARD_RADIUS, overflow: 'hidden'},
    text: {padding: 16, gap: 12},
    rows: {paddingHorizontal: 16},
    // The first row's own line over it is not to be seen.
    lines: {marginTop: -StyleSheet.hairlineWidth},
  });

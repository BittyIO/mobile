import React from 'react';
import {ActivityIndicator, StyleSheet, View} from 'react-native';
import {useTransparentHeaderInset} from '@/components/header-inset';
import {useColors, useStyles, type Colors} from '@/theme';

const ROWS = [0, 1, 2, 3, 4];

/** Home while another wallet comes in front (core/home-view `useHomeWaits`): its cards where they will be, with nothing in them yet. Light to draw, so the drawer goes at once. */
export function HomeLoading() {
  const c = useColors();
  const styles = useStyles(makeStyles);
  const top = useTransparentHeaderInset();
  return (
    <View style={[styles.page, {paddingTop: top + 8}]}>
      <View style={styles.card}>
        <View style={styles.total}>
          <ActivityIndicator color={c.subtext} />
        </View>
        <View style={styles.actions}>
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={styles.round} />
          ))}
        </View>
      </View>
      <View style={styles.card}>
        {ROWS.map((i) => (
          <View key={i} style={styles.row}>
            <View style={styles.icon} />
            <View style={styles.names}>
              <View style={styles.name} />
              <View style={styles.sub} />
            </View>
            <View style={styles.name} />
          </View>
        ))}
      </View>
    </View>
  );
}

const makeStyles = (c: Colors) => {
  const line = {backgroundColor: c.cardAlt, borderRadius: 6} as const;
  return StyleSheet.create({
    page: {flex: 1, backgroundColor: c.bg, paddingHorizontal: 16, gap: 16, overflow: 'hidden'},
    card: {backgroundColor: c.card, borderRadius: 20, padding: 20, gap: 20},
    // As high as the figure (OverviewScreen).
    total: {height: 41, alignItems: 'flex-start', justifyContent: 'center'},
    actions: {flexDirection: 'row', justifyContent: 'space-around'},
    round: {width: 48, height: 48, borderRadius: 24, backgroundColor: c.cardAlt},
    row: {flexDirection: 'row', alignItems: 'center', gap: 12},
    icon: {width: 36, height: 36, borderRadius: 18, backgroundColor: c.cardAlt},
    names: {flex: 1, gap: 8},
    name: {...line, width: 72, height: 13},
    sub: {...line, width: 48, height: 10},
  });
};

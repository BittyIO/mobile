import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {ActionIcon} from '@/components/ActionIcon';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/** An activity page with nothing on it yet, in the middle of the page: that there is none. */
export function NoActivity() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  return (
    <View style={styles.page}>
      <View style={styles.circle}>
        <ActionIcon name="history" color={c.accent} size={34} />
      </View>
      <Text style={styles.title}>{t('mobile.home.no_activity')}</Text>
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    // The room below puts it a little over the middle, clear of the header it is under.
    page: {flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingBottom: 140},
    circle: {width: 80, height: 80, borderRadius: 40, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentSoft, marginBottom: 20},
    title: {color: c.text, fontSize: 18, fontWeight: '700', textAlign: 'center'},
  });

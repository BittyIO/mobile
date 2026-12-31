import React from 'react';
import {ScrollView, StyleSheet} from 'react-native';
import {useAddWays} from '@/components/AddAccountSheet';
import {SettingsGroup, SettingsRow} from '@/components/SettingsRow';
import {useStyles, type Colors} from '@/theme';

/** The drawer's Add wallet: every way to get another, over the drawer as Settings is (App `OverPages`), so each way's own page comes back here. */
export function AddWalletScreen() {
  const styles = useStyles(makeStyles);
  const {items, second} = useAddWays();
  return (
    <ScrollView showsVerticalScrollIndicator={false} alwaysBounceVertical contentInsetAdjustmentBehavior="automatic" style={styles.page} contentContainerStyle={styles.body}>
      {[items, second].map((ways, k) =>
        ways.length ? (
          <SettingsGroup key={k}>
            {ways.map((w, i) => (
              <SettingsRow key={w.key} icon={w.icon} title={w.label} sub={w.sub} onPress={w.go} last={i === ways.length - 1} />
            ))}
          </SettingsGroup>
        ) : null,
      )}
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    page: {flex: 1, backgroundColor: c.bg},
    body: {padding: 16, gap: 20, paddingBottom: 32},
  });

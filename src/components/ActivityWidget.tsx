import React, {useMemo} from 'react';
import {ActivityIndicator, Pressable, StyleSheet, Text, View} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {ofLastDays} from '@/core/activity-feed';
import type {Network} from '@/core/chain';
import {networkLabel} from '@/core/network-store';
import {FailedOp, Op} from '@/screens/TransactionsScreen';
import {useAccountActivity, type ActivityWallet} from '@/vault/useAccountActivity';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/**
 * The Activity widget: the last `days` days of every wallet of the account, together in one section, `first` of them.
 * The rest, older ones too, is on the account's own page. Nothing of it while balances are hidden: every row is an amount.
 */
export function ActivityWidget({wallets, networks, reload, hidden, first, days}: {wallets: ActivityWallet[]; networks: Network[]; reload: number; hidden: boolean; first: number; days: number}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {feed, waiting, failed, readers} = useAccountActivity(wallets, networks, reload);
  const rows = useMemo(() => ofLastDays(feed, days).slice(0, first), [feed, days, first]);

  return (
    <View style={styles.card}>
      {readers}
      {hidden ? (
        <Text style={styles.note}>••••••</Text>
      ) : (
        <>
          {failed.length ? <Text style={styles.err}>{t('mobile.home.activity_incomplete', {networks: failed.map((n) => networkLabel(n, t)).join(', ')})}</Text> : null}
          {rows.map((row, i) => (
            <View key={row.key} style={i > 0 && styles.line}>
              {row.op ? (
                <Op
                  op={row.op}
                  network={row.network}
                  orders={row.h.orders}
                  details={row.h.details.get(row.op.txHash.toLowerCase())}
                  rates={row.h.rates}
                  placed={row.h.placedBy.get(row.op.txHash)}
                  brief
                />
              ) : (
                <FailedOp tx={row.tx!} network={row.network} brief />
              )}
            </View>
          ))}
          {rows.length === 0 ? waiting ? <ActivityIndicator color={c.accent} style={styles.wait} /> : <Text style={styles.note}>{t('mobile.widgets.activity_none', {n: days})}</Text> : null}
          {feed.length > rows.length ? (
            <Pressable onPress={() => nav.navigate('AccountActivity')} style={({pressed}) => [styles.line, styles.more, pressed && styles.pressed]} accessibilityRole="button">
              <Text style={styles.moreText}>{t('mobile.widgets.show_more')}</Text>
            </Pressable>
          ) : null}
        </>
      )}
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    card: {backgroundColor: c.card, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 2},
    line: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border},
    note: {color: c.subtext, fontSize: 14, paddingVertical: 16},
    wait: {paddingVertical: 16},
    err: {color: c.danger, fontSize: 13, paddingTop: 12},
    more: {alignItems: 'center', paddingVertical: 14},
    moreText: {color: c.accent, fontSize: 14, fontWeight: '600'},
    pressed: {opacity: 0.6},
  });

import React, {useCallback, useState} from 'react';
import {ActivityIndicator, Pressable, StyleSheet, Text, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import type {Address} from 'viem';
import {TokenIcon} from '@/components/TokenIcon';
import {useToasts} from '@/components/Toast';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';
import {isActivated} from '@/vault/activate';
import {getTestCoins, hoursUntil, testCoinsFor, type TestCoins} from '@/vault/test-coins';

/** Sepolia's Overview: some test dollars for an activated smart wallet, once a day. */
export function TestCoinsCard({vault, onGot}: {vault: Address; onGot: () => void}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const [state, setState] = useState<{vault: Address; coins: TestCoins} | null>(null);
  // By wallet: switched while one is being served, the other is not shown as busy.
  const [busy, setBusy] = useState<Address | null>(null);
  const read = useCallback(
    () =>
      Promise.all([isActivated(vault, 'sepolia'), testCoinsFor(vault)])
        .then(([active, coins]) => setState({vault, coins: active ? coins : {on: false, ok: false}}))
        // Not reached: what was known stands.
        .catch(() => {}),
    [vault],
  );
  useFocusEffect(
    useCallback(() => {
      read();
    }, [read]),
  );
  const coins = state?.vault === vault ? state.coins : null;
  if (!coins?.on) return null;

  const get = async () => {
    setBusy(vault);
    const toast = useToasts.getState();
    const id = toast.show({kind: 'pending', title: t('mobile.testcoins.get'), network: 'sepolia'});
    try {
      const r = await getTestCoins(vault);
      if (r.ok) {
        toast.update(id, {kind: 'success', hash: r.hashes?.[r.hashes.length - 1]});
        onGot();
      } else {
        toast.update(id, {kind: 'error', detail: t(r.reason === 'busy' ? 'mobile.testcoins.busy' : 'mobile.testcoins.failed')});
      }
    } catch {
      toast.update(id, {kind: 'error', detail: t('mobile.testcoins.failed')});
    }
    await read();
    setBusy(null);
  };
  const waiting = busy === vault;
  return (
    <Pressable style={styles.card} onPress={get} disabled={waiting || !coins.ok} accessibilityRole="button">
      <View style={styles.icons}>
        <TokenIcon symbol="tUSDC" size={24} />
        <View style={styles.second}>
          <TokenIcon symbol="tUSDT" size={24} />
        </View>
      </View>
      <View style={styles.text}>
        <Text style={styles.title}>{t('mobile.testcoins.title')}</Text>
        <Text style={styles.body}>{t('mobile.testcoins.body', {usd: coins.usd ?? 10})}</Text>
        {coins.ok ? (
          <Text style={styles.link}>{t('mobile.testcoins.get')}</Text>
        ) : coins.nextAt ? (
          <Text style={styles.body}>
            {t(coins.reason === 'day-limit' ? 'mobile.testcoins.none_left' : 'mobile.testcoins.again', {h: hoursUntil(coins.nextAt)})}
          </Text>
        ) : null}
      </View>
      {waiting ? <ActivityIndicator size="small" color={c.accent} /> : null}
    </Pressable>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    card: {flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.accentSoft, borderRadius: 20, padding: 16},
    icons: {flexDirection: 'row'},
    second: {marginLeft: -8},
    text: {flex: 1, gap: 2},
    title: {color: c.text, fontSize: 15, fontWeight: '700'},
    body: {color: c.textMuted, fontSize: 13, lineHeight: 18},
    link: {color: c.accent, fontSize: 13, fontWeight: '600', marginTop: 2},
  });

import React, {useCallback, useState} from 'react';
import {ActivityIndicator, Pressable, StyleSheet, Text, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import type {Address} from 'viem';
import {TokenIcon} from '@/components/TokenIcon';
import {useToasts} from '@/components/Toast';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';
import type {Network} from '@/core/chain';
import {useVaults} from '@/core/vault-store';
import {getTestCoins, hasTestCoins, testCoinsFor, type TestCoins} from '@/vault/test-coins';

type Props = {network: Network; vault: Address | null; onGot: () => void};

/** The test coins `vault` may have now, and asking for them. `ready` false: none now, or not on this network. */
function useTestCoins({network, vault, onGot}: Props) {
  const {t} = useT();
  const owner = useVaults((s) => s.vaults.find((v) => v.index === s.activeIndex)?.owner);
  // By wallet and network: switched while one is being served, the other is not shown as busy.
  const key = `${network}:${vault}`;
  const [state, setState] = useState<{key: string; coins: TestCoins} | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const read = useCallback(
    async () => {
      if (!vault || !hasTestCoins(network)) return;
      // Not reached: what was known stands.
      await testCoinsFor(network, vault, owner).then((coins) => setState({key, coins})).catch(() => {});
    },
    [network, vault, owner, key],
  );
  useFocusEffect(
    useCallback(() => {
      read();
    }, [read]),
  );
  const get = async () => {
    if (!vault || busy) return;
    setBusy(key);
    const toast = useToasts.getState();
    const id = toast.show({kind: 'pending', title: t('mobile.testcoins.get'), network});
    try {
      const r = await getTestCoins(network, vault, owner);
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
  const coins = state?.key === key ? state.coins : null;
  return {ready: hasTestCoins(network) && !!coins?.on && coins.ok, usd: coins?.usd ?? 100, waiting: busy === key, get};
}

/** A testnet's Overview: test dollars for a smart wallet, activated or not. Gone until there are some again. */
export function TestCoinsCard(props: Props) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const {ready, usd, waiting, get} = useTestCoins(props);
  if (!ready) return null;
  return (
    <Pressable style={styles.card} onPress={get} disabled={waiting} accessibilityRole="button">
      <View style={styles.icons}>
        <TokenIcon symbol="USDC" size={24} network={props.network} />
        <View style={styles.second}>
          <TokenIcon symbol="USDT" size={24} network={props.network} />
        </View>
      </View>
      <View style={styles.text}>
        <Text style={styles.title}>{t('mobile.testcoins.title')}</Text>
        <Text style={styles.body}>{t('mobile.testcoins.body', {usd})}</Text>
        <Text style={styles.link}>{t('mobile.testcoins.get')}</Text>
      </View>
      {waiting ? <ActivityIndicator size="small" color={c.accent} /> : null}
    </Pressable>
  );
}

/** The same as one line, under a trade that needs more than there is. */
export function TestCoinsLink(props: Props) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const {ready, waiting, get} = useTestCoins(props);
  if (!ready) return null;
  return (
    <Pressable onPress={get} disabled={waiting} hitSlop={8} accessibilityRole="button" style={styles.row}>
      <Text style={styles.link}>{t('mobile.testcoins.get')}</Text>
      {waiting ? <ActivityIndicator size="small" color={c.accent} /> : null}
    </Pressable>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    card: {flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.accentSoft, borderRadius: 20, padding: 16},
    icons: {flexDirection: 'row'},
    second: {marginLeft: -8},
    row: {flexDirection: 'row', alignItems: 'center', gap: 8},
    text: {flex: 1, gap: 2},
    title: {color: c.text, fontSize: 15, fontWeight: '700'},
    body: {color: c.textMuted, fontSize: 13, lineHeight: 18},
    link: {color: c.accent, fontSize: 13, fontWeight: '600', marginTop: 2},
  });

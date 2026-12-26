import React, {useCallback, useEffect, useState} from 'react';
import {ActivityIndicator, Pressable, StyleSheet, Text, View} from 'react-native';
import {useFocusEffect} from '@react-navigation/native';
import type {Address} from 'viem';
import {TokenIcon} from '@/components/TokenIcon';
import {useToasts} from '@/components/Toast';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';
import type {Network} from '@/core/chain';
import {useVaults} from '@/core/vault-store';
import {getTestCoins, hasTestCoins, rememberTestCoins, testCoinsFor, wantsTestCoins, type TestCoins, type TestCoinsAt} from '@/vault/test-coins';

type Props = {network: Network; vault: Address | null; onGot: () => void};

/** Asks for them, a toast telling how it goes. The networks they are there on, once they are; none if it failed. */
async function askFor(network: Network, vault: Address, owner: string | null | undefined, t: ReturnType<typeof useT>['t']): Promise<Network[]> {
  const toast = useToasts.getState();
  const id = toast.show({kind: 'pending', title: t('mobile.testcoins.get'), network});
  try {
    const r = await getTestCoins(network, vault, owner);
    if (r.ok) toast.update(id, {kind: 'success', hash: r.hashes?.[r.hashes.length - 1]});
    else toast.update(id, {kind: 'error', detail: t(r.reason === 'busy' ? 'mobile.testcoins.busy' : 'mobile.testcoins.failed')});
    const given = r.ok ? (r.networks ?? [network]) : [];
    for (const n of given) rememberTestCoins(n, vault);
    return given;
  } catch {
    toast.update(id, {kind: 'error', detail: t('mobile.testcoins.failed')});
    return [];
  }
}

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
    if ((await askFor(network, vault, owner, t)).length) onGot();
    await read();
    setBusy(null);
  };
  const coins = state?.key === key ? state.coins : null;
  return {ready: hasTestCoins(network) && !!coins?.on && coins.ok, waiting: busy === key, get};
}

/**
 * The Overview's: test dollars for a smart wallet, activated or not. One card and one tap for every testnet,
 * gone for good once it has had them (vault/test-coins).
 */
export function TestCoinsCard({at, onGot}: {at: TestCoinsAt[]; onGot: () => void}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const owner = useVaults((s) => s.vaults.find((v) => v.index === s.activeIndex)?.owner);
  const [offers, setOffers] = useState<Record<string, TestCoins>>({});
  const [busy, setBusy] = useState(false);
  const keyOf = (a: TestCoinsAt) => `${a.network}:${a.vault.toLowerCase()}`;
  const held = at.filter((a) => a.holds && hasTestCoins(a.network));
  const heldSig = held.map(keyOf).join(',');
  useEffect(() => {
    // Spent later, they still count as had.
    for (const a of held) rememberTestCoins(a.network, a.vault);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heldSig]);
  const wanted = wantsTestCoins(at);
  const sig = wanted.map(keyOf).join(',');
  const read = useCallback(() => {
    for (const a of wanted)
      testCoinsFor(a.network, a.vault, owner)
        .then((coins) => {
          // Given some already, from another phone say.
          if (coins.reason === 'wallet-limit') rememberTestCoins(a.network, a.vault);
          setOffers((o) => ({...o, [keyOf(a)]: coins}));
        })
        .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, owner]);
  useFocusEffect(read);
  const ready = wanted.filter((a) => offers[keyOf(a)]?.on && offers[keyOf(a)].ok);
  if (!ready.length) return null;
  const get = async () => {
    if (busy) return;
    setBusy(true);
    // One request gives them on every testnet; an older server, on the one asked for, so the next is asked too.
    const given = new Set<Network>();
    for (const a of ready) if (!given.has(a.network)) for (const n of await askFor(a.network, a.vault, owner, t)) given.add(n);
    setBusy(false);
    read();
    onGot();
  };
  return (
    <Pressable style={styles.card} onPress={get} disabled={busy} accessibilityRole="button">
      <View style={styles.icons}>
        <TokenIcon symbol="USDC" size={24} network={ready[0].network} />
        <View style={styles.second}>
          <TokenIcon symbol="USDT" size={24} network={ready[0].network} />
        </View>
      </View>
      <View style={styles.text}>
        <Text style={styles.title}>{t('mobile.testcoins.get')}</Text>
        <Text style={styles.body}>{t('mobile.testcoins.body')}</Text>
      </View>
      {busy ? <ActivityIndicator size="small" color={c.accent} /> : null}
    </Pressable>
  );
}

/** The same as one line, under a trade that needs more than there is, for a wallet that has had none. */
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
    title: {color: c.accent, fontSize: 15, fontWeight: '700'},
    body: {color: c.textMuted, fontSize: 13, lineHeight: 18},
    link: {color: c.accent, fontSize: 13, fontWeight: '600', marginTop: 2},
  });

import React, {useEffect, useMemo, useState} from 'react';
import {ActivityIndicator, ScrollView, StyleSheet, Text, View} from 'react-native';
import {PositionPanel} from '@/components/PositionPanel';
import {TokenIcon} from '@/components/TokenIcon';
import {currentCatalog, useCatalogVersion} from '@/core/asset-catalog';
import {displaySymbol} from '@/core/format';
import {DistributionMenu} from '@/components/DistributionMenu';
import {useDistributionData} from '@/vault/distribution-store';
import {fmtValue} from '@/core/prices';
import {fetchPositions, mergePositions, type Position} from '@/vault/position';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/**
 * Overview › Distribution › Positions — every holding's position, a card each, largest first.
 *
 * Its own page, pushed from the Positions row under the donut: the list runs long, and the
 * distribution reads better as the donut alone. It shows what the top right says — the same choice
 * as Distribution's, shared with it (see {useDistributionData}): one network, or All networks with
 * each asset's positions on every chain merged into one card. The positions are the server's, one request per
 * network (see {fetchPositions}). Stablecoins are left out: a dollar has no cost or P&L worth a card.
 */
export function PositionsScreen() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  // The choice made at the top right — here or on Distribution — and the holdings read for it.
  const {parts, holdings, loadingAny} = useDistributionData();
  const total = holdings?.total ?? 0;
  // Re-read the catalogs when any of them changes, so a stablecoin is known as one.
  const catalogVersion = useCatalogVersion();

  // Per part: `undefined` while its request is out, `null` when it failed, else the list.
  const [lists, setLists] = useState<(Position[] | null | undefined)[]>([]);
  const asks = useMemo(
    () =>
      parts.map((p) => {
        const network = p.network;
        const catalog = currentCatalog(network);
        const symbols = p.held.map((h) => h.symbol).filter((sym) => catalog.find((a) => a.symbol === sym)?.kind !== 'stable');
        return {network, vault: p.vault, symbols};
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [parts, catalogVersion],
  );
  const key = asks.map((a) => `${a.network}:${a.vault}:${a.symbols.join(',')}`).join('|');
  useEffect(() => {
    let live = true;
    setLists(asks.map(() => undefined));
    asks.forEach((a, i) => {
      const read = a.vault ? fetchPositions(a.vault, a.network, a.symbols) : Promise.resolve([] as Position[]);
      read
        .catch(() => null)
        .then((list) => live && setLists((ls) => ls.map((x, k) => (k === i ? list : x))));
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Still reading the holdings, or the positions for them.
  const waiting = loadingAny || lists.length !== asks.length || lists.some((l) => l === undefined);
  // Under All networks the same asset on two chains is one position: its amounts, value, cost and P&L
  // summed (see {mergePositions}). One network's list passes through as it is.
  const merged = useMemo(
    () => mergePositions(lists.filter((l): l is Position[] => !!l).map((l) => l.filter((p) => p.amount > 0))).sort((x, y) => (y.marketValue ?? 0) - (x.marketValue ?? 0)),
    [lists],
  );
  const iconOf = (symbol: string) => parts.map((p) => p.held.find((h) => h.symbol === symbol)?.icon).find((x) => !!x);
  const anyShown = merged.length > 0;

  return (
    <ScrollView
      style={styles.container}
      contentInsetAdjustmentBehavior="automatic"
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      contentContainerStyle={styles.body}>
      <DistributionMenu title={t('vault.positions')} />
      {/* One card per asset, every network's position in it added up; largest first. */}
      {merged.map((p) => (
        <View key={p.symbol} style={styles.card}>
          <View style={styles.head}>
            <TokenIcon symbol={p.symbol} size={24} uri={iconOf(p.symbol)} />
            <Text style={styles.sym}>{displaySymbol(p.symbol)}</Text>
            <Text style={styles.val}>{fmtValue(p.marketValue ?? 0)}</Text>
          </View>
          <PositionPanel position={p} portfolioValue={total} bare noPercent />
        </View>
      ))}
      {waiting ? (
        <ActivityIndicator color={c.accent} style={styles.spinner} />
      ) : !anyShown ? (
        <Text style={styles.empty}>{t('vault.none')}</Text>
      ) : null}
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    // The Earn and Overview cards' frame: 16 between cards, 20 on top inside one, 16 elsewhere.
    body: {padding: 16, gap: 16, paddingBottom: 40},
    card: {backgroundColor: c.card, borderRadius: 20, padding: 16, paddingTop: 20, gap: 16},
    head: {flexDirection: 'row', alignItems: 'center', gap: 8},
    sym: {color: c.text, fontSize: 16, fontWeight: '600', flex: 1},
    val: {color: c.text, fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums']},
    spinner: {marginTop: 32},
    empty: {color: c.subtext, fontSize: 15, textAlign: 'center', marginTop: 32},
  });

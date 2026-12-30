import React, {useEffect, useMemo, useState} from 'react';
import {ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useWalletMode} from '@/core/account-mode';
import {networkLabel, useNetwork} from '@/core/network-store';
import {useAllNetworks, useShowsAll} from '@/core/network-view';
import {useGroupWallets} from '@/core/wallet-groups';
import {useAccountActivity} from '@/vault/useAccountActivity';
import {CATEGORY_ORDER, categoryName, FailedOp, Op, type Category} from '@/screens/TransactionsScreen';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/** Rows drawn at a time: each is a card, and a history can be hundreds. */
const PAGE = 10;

/**
 * Everything the account in front did, all its wallets together: behind "Show more" on Home's Activity widget. On the
 * networks Home is on. One wallet's own is TransactionsScreen, which this looks like.
 */
export function AccountActivityScreen() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const network = useNetwork((s) => s.network);
  const every = useAllNetworks();
  const networks = useShowsAll() ? every : [network];
  const wallets = useGroupWallets(useWalletMode(network));
  const [reload, setReload] = useState(0);
  const {feed, scope, waiting, loading, failed, readers} = useAccountActivity(wallets, networks, reload);

  const [pulled, setPulled] = useState(false);
  useEffect(() => {
    if (!loading) setPulled(false);
  }, [loading]);

  const [picked, setPicked] = useState<Category | 'all'>('all');
  const present = useMemo(() => new Set(feed.flatMap((r) => (r.op ? (r.h.categories.get(r.op.txHash) ?? []) : []))), [feed]);
  const tabs: (Category | 'all')[] = ['all', ...CATEGORY_ORDER.filter((cat) => present.has(cat))];
  // One that has emptied out is All again.
  const tab = tabs.includes(picked) ? picked : 'all';
  // A failure moved nothing, so it has no category: it is under every one, as on a wallet's own page.
  const rows = useMemo(() => (tab === 'all' ? feed : feed.filter((r) => !r.op || r.h.categories.get(r.op.txHash) === tab)), [feed, tab]);

  const [pages, setPages] = useState(1);
  useEffect(() => setPages(1), [tab, scope]);
  const visible = useMemo(() => rows.slice(0, pages * PAGE), [rows, pages]);
  const more = visible.length < rows.length;

  return (
    <FlatList
      data={visible}
      keyExtractor={(row) => row.key}
      renderItem={({item: row}) =>
        row.op ? (
          <Op
            op={row.op}
            network={row.network}
            orders={row.h.orders}
            details={row.h.details.get(row.op.txHash.toLowerCase())}
            rates={row.h.rates}
            placed={row.h.placedBy.get(row.op.txHash)}
          />
        ) : (
          <FailedOp tx={row.tx!} network={row.network} />
        )
      }
      ListHeaderComponent={
        <>
          {readers}
          {tabs.length > 2 ? (
            <View style={styles.tabStrip}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabRow}>
                {tabs.map((x) => (
                  <Pressable key={x} style={styles.tab} onPress={() => setPicked(x)} accessibilityRole="button" accessibilityState={{selected: tab === x}}>
                    <Text style={[styles.tabText, tab === x && styles.tabTextOn]}>{t(x === 'all' ? 'vault.all' : categoryName(x))}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          ) : null}
          {failed.length ? <Text style={styles.err}>{t('mobile.home.activity_incomplete', {networks: failed.map((n) => networkLabel(n, t)).join(', ')})}</Text> : null}
        </>
      }
      ListEmptyComponent={waiting ? <ActivityIndicator color={c.accent} /> : <Text style={styles.note}>{t('mobile.home.no_activity')}</Text>}
      onEndReached={() => more && setPages((n) => n + 1)}
      onEndReachedThreshold={0.6}
      ListFooterComponent={more || (waiting && rows.length > 0) ? <ActivityIndicator color={c.subtext} style={styles.more} /> : null}
      initialNumToRender={PAGE}
      windowSize={7}
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      contentInsetAdjustmentBehavior="automatic"
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={pulled && loading}
          onRefresh={() => {
            setPulled(true);
            setReload((n) => n + 1);
          }}
          tintColor={c.text}
          colors={[c.accent]}
        />
      }
    />
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    content: {flexGrow: 1, padding: 16, gap: 16, paddingBottom: 32},
    tabStrip: {marginTop: -4, marginBottom: -8},
    tabRow: {flexDirection: 'row', alignItems: 'flex-end', gap: 20, paddingHorizontal: 4},
    tab: {alignItems: 'center', paddingVertical: 6},
    tabText: {color: c.subtext, fontSize: 15, fontWeight: '600'},
    tabTextOn: {color: c.text, fontWeight: '700'},
    note: {color: c.subtext, fontSize: 14},
    err: {color: c.danger, fontSize: 13},
    more: {paddingVertical: 8},
  });

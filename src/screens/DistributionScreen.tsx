import React, {useState} from 'react';
import {ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import Svg, {Circle, Path} from 'react-native-svg';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {DistributionNetworkPicker} from '@/components/DistributionNetworkPicker';
import {NetworkIcon} from '@/components/NetworkSwitcher';
import {PortfolioPie, type PieMode} from '@/components/PortfolioPie';
import {SettingsGroup, SettingsRow} from '@/components/SettingsRow';
import {networkLabel} from '@/core/network-store';
import {getPref, setPref} from '@/core/prefs';
import {fmtValue} from '@/core/prices';
import {useDistribution, useDistributionData} from '@/vault/distribution-store';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/** Chart or list, as last chosen: the page opens the way it was left. */
const MODE_KEY = 'distribution.mode';

const fmtPct = (p: number): string => (p > 0 && p < 0.01 ? '< 0.01%' : `${p.toFixed(2)}%`);

/**
 * How the holdings split — pushed from the pie on the Overview's total.
 *
 * What the page is about is chosen at the top right, as the Trade tab chooses its network: All
 * networks, so one place shows what the same account holds on every chain at once, then each network
 * the picker lists. It opens on the network in front, whose figure arrives as the Overview had it
 * when it was tapped, so the numbers match the total the user just read. The choice and what has
 * been read for it are shared with Positions (see {useDistributionData}).
 *
 * The holdings show as a ring, each slice named beside it, or as a list — a switch at the top,
 * remembered. All networks adds each chain's total and share under them; tap one to look at it
 * alone. Positions follows the choice: one network's, or every network's under its own heading.
 */
export function DistributionScreen() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const setPick = useDistribution((s) => s.setPick);
  const {pick, slots, done, networks, loadingAny, holdings: shownHoldings, parts: positionParts} = useDistributionData();

  const [mode, setModeState] = useState<PieMode>(() => (getPref(MODE_KEY) === 'list' ? 'list' : 'circle'));
  const setMode = (m: PieMode) => {
    setPref(MODE_KEY, m);
    setModeState(m);
  };
  const failed = pick !== 'all' && slots[pick] === 'error';

  // Each network's total and share under All networks, largest first; one still reading or failed
  // sorts after those that answered.
  // A network found to hold nothing is left out; one still reading shows its spinner until it says.
  const byNetwork = networks
    .map((n) => ({n, h: done(n), slot: slots[n]}))
    .filter(({h}) => !h || h.total > 0)
    .sort((x, y) => (y.h?.total ?? -1) - (x.h?.total ?? -1));
  const allTotal = shownHoldings?.total ?? 0;

  return (
    <ScrollView
      style={styles.container}
      contentInsetAdjustmentBehavior="automatic"
      showsVerticalScrollIndicator={false}
      alwaysBounceVertical
      contentContainerStyle={styles.body}>
      <View style={styles.card}>
        {/* How it is shown. What it is OF is the header's top right. */}
        <View style={styles.cardHead}>
          <View style={styles.seg}>
            {(['circle', 'list'] as const).map((m) => (
              <Pressable
                key={m}
                onPress={() => setMode(m)}
                style={[styles.segBtn, mode === m && styles.segOn]}
                hitSlop={4}
                accessibilityRole="button"
                accessibilityState={{selected: mode === m}}
                accessibilityLabel={t(m === 'circle' ? 'mobile.trade.view_chart' : 'mobile.trade.view_list')}>
                <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={mode === m ? c.text : c.subtext} strokeWidth={2.2} strokeLinecap="round">
                  {m === 'circle' ? (
                    <>
                      <Circle cx={12} cy={12} r={8.5} />
                      <Path d="M12 3.5V12l6 6" />
                    </>
                  ) : (
                    <Path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
                  )}
                </Svg>
              </Pressable>
            ))}
          </View>
        </View>

        {shownHoldings && (pick !== 'all' || !loadingAny || shownHoldings.held.length > 0) ? (
          shownHoldings.held.length ? (
            <PortfolioPie slices={shownHoldings.held} total={shownHoldings.total} mode={mode} />
          ) : (
            <Text style={styles.note}>{fmtValue(0)}</Text>
          )
        ) : failed ? (
          <Text style={styles.note}>—</Text>
        ) : (
          <ActivityIndicator color={c.subtext} style={styles.spinner} />
        )}
        {pick === 'all' && loadingAny && shownHoldings && shownHoldings.held.length > 0 ? <ActivityIndicator color={c.subtext} size="small" /> : null}
      </View>

      {pick === 'all' ? (
        <View style={[styles.card, styles.netCard]}>
          {byNetwork.map(({n, h, slot}) => (
            <Pressable key={n} style={styles.netItem} onPress={() => setPick(n)} accessibilityRole="button">
              <View style={styles.netRow}>
                <NetworkIcon network={n} size={24} />
                <Text style={styles.netName} numberOfLines={1}>
                  {networkLabel(n, t)}
                </Text>
                {h ? (
                  <>
                    <Text style={styles.netPct}>{fmtPct(allTotal > 0 ? (h.total / allTotal) * 100 : 0)}</Text>
                    <Text style={styles.netVal}>{fmtValue(h.total)}</Text>
                  </>
                ) : slot === 'error' ? (
                  <Text style={styles.netVal}>—</Text>
                ) : (
                  <ActivityIndicator color={c.subtext} size="small" />
                )}
              </View>
              {/* Its share of everything, as the list's rows carry theirs. */}
              <View style={styles.track}>
                <View style={[styles.bar, {width: `${h && allTotal > 0 ? Math.max(1.5, (h.total / allTotal) * 100) : 0}%`}]} />
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}

      {positionParts.length ? (
        <SettingsGroup>
          <SettingsRow
            icon="assets"
            title={t('vault.positions')}
            onPress={() => nav.navigate('Positions')}
            last
          />
        </SettingsGroup>
      ) : null}

      <DistributionNetworkPicker />
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    container: {flex: 1, backgroundColor: c.bg},
    // The Earn and Overview cards' frame: 16 between cards, 20 on top inside one, 16 elsewhere.
    body: {padding: 16, gap: 20, paddingBottom: 40},
    card: {backgroundColor: c.card, borderRadius: 20, padding: 16, paddingTop: 16, gap: 16},
    cardHead: {flexDirection: 'row', justifyContent: 'flex-end'},
    seg: {flexDirection: 'row', backgroundColor: c.cardAlt, borderRadius: 10, padding: 2},
    segBtn: {width: 40, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center'},
    segOn: {backgroundColor: c.card, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 3, shadowOffset: {width: 0, height: 1}},
    netCard: {gap: 4, paddingTop: 12, paddingBottom: 12},
    netItem: {gap: 8, paddingVertical: 6},
    netRow: {flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 28},
    netName: {color: c.text, fontSize: 15, fontWeight: '600', flex: 1},
    netPct: {color: c.subtext, fontSize: 14, fontVariant: ['tabular-nums'], width: 68, textAlign: 'right'},
    netVal: {color: c.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'], minWidth: 72, textAlign: 'right'},
    track: {height: 4, borderRadius: 2, backgroundColor: c.neutralSoft, marginLeft: 34, overflow: 'hidden'},
    bar: {height: 4, borderRadius: 2, backgroundColor: c.accent},
    spinner: {paddingVertical: 60},
    note: {color: c.subtext, fontSize: 15, textAlign: 'center', paddingVertical: 60},
  });

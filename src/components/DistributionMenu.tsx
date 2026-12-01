import React, {useLayoutEffect, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import Svg, {Circle, Path} from 'react-native-svg';
import {useNavigation} from '@react-navigation/native';
import {PickerList} from '@/components/AssetPicker';
import {NetworkIcon} from '@/components/NetworkSwitcher';
import type {PieMode} from '@/components/PortfolioPie';
import {Sheet} from '@/components/Sheet';
import {MoreIcon} from '@/components/TradeMenu';
import type {Network} from '@/core/chain';
import {networkLabel} from '@/core/network-store';
import {useChoiceNetworks, useDistribution, type Choice} from '@/vault/distribution-store';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/** All networks' mark: four of the networks in a 2x2 grid — "every chain" without a word. */
export function AllNetworksIcon({networks, size}: {networks: Network[]; size: number}) {
  const styles = useStyles(makeStyles);
  const cell = Math.floor((size - 2) / 2);
  return (
    <View style={[styles.grid, {width: size, height: size}]}>
      {networks.slice(0, 4).map((n) => (
        <NetworkIcon key={n} network={n} size={cell} />
      ))}
    </View>
  );
}

/** The ring or the list, as a 22pt stroke mark for the style rows. */
function StyleIcon({mode, color}: {mode: PieMode; color: string}) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round">
      {mode === 'circle' ? (
        <>
          <Circle cx={12} cy={12} r={8.5} />
          <Path d="M12 3.5V12l6 6" />
        </>
      ) : (
        <Path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />
      )}
    </Svg>
  );
}

/**
 * Distribution's and Positions' header top right: one ⋯, opening a sheet with what the page is
 * shown as (Distribution only — chart or list) and which network it is of, All networks first. Both
 * pages share the network choice (see {useDistribution}), so Positions follows what Distribution
 * was on, and the other way back. A choice applies at once and closes the sheet.
 *
 * Renders the sheet; the button is put in the header by the hook inside.
 */
export function DistributionMenu({title, mode, onMode}: {title: string; mode?: PieMode; onMode?: (m: PieMode) => void}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const nav = useNavigation();
  const networks = useChoiceNetworks();
  const pick = useDistribution((s) => s.pick);
  const setPick = useDistribution((s) => s.setPick);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    nav.setOptions({
      headerRight: () => (
        <Pressable
          onPress={() => setOpen(true)}
          style={styles.headerBtn}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={t('mobile.trade.more')}>
          <MoreIcon color={c.text} />
        </Pressable>
      ),
    });
  }, [nav, t, c.text, styles.headerBtn]);

  return (
    <Sheet visible={open} title={title} onClose={() => setOpen(false)}>
      <ScrollView showsVerticalScrollIndicator={false} bounces={false} contentContainerStyle={styles.body}>
        {mode && onMode ? (
          <>
            <Text style={styles.group}>{t('mobile.trade.view_style')}</Text>
            <PickerList
              items={(['circle', 'list'] as const).map((m) => ({
                key: m,
                label: t(m === 'circle' ? 'mobile.trade.view_chart' : 'mobile.trade.view_list'),
                icon: <StyleIcon mode={m} color={c.subtext} />,
              }))}
              selected={mode}
              onSelect={(k) => {
                onMode(k as PieMode);
                setOpen(false);
              }}
            />
          </>
        ) : null}
        <Text style={styles.group}>{t('mobile.settings.network')}</Text>
        <PickerList
          items={[
            {key: 'all', label: t('mobile.trade.all_networks'), icon: <AllNetworksIcon networks={networks} size={30} />},
            ...networks.map((n) => ({key: n, label: networkLabel(n, t), icon: <NetworkIcon network={n} size={30} />})),
          ]}
          selected={pick}
          onSelect={(k) => {
            setPick(k as Choice);
            setOpen(false);
          }}
        />
      </ScrollView>
    </Sheet>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    grid: {flexDirection: 'row', flexWrap: 'wrap', gap: 2, alignContent: 'center', justifyContent: 'center'},
    // Pushed header: sized to the bar's full 44, as the Trade tab's network switcher is.
    headerBtn: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
    body: {gap: 8, paddingBottom: 8},
    group: {color: c.subtext, fontSize: 13, fontWeight: '600', paddingHorizontal: 4, paddingTop: 8},
  });

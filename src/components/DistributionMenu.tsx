import React, {useLayoutEffect, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import Svg, {Circle, Path} from 'react-native-svg';
import {useNavigation} from '@react-navigation/native';
import {PickerList} from '@/components/AssetPicker';
import {ALL_LABEL, AllNetworksIcon, NetworkIcon} from '@/components/NetworkSwitcher';
import type {PieMode} from '@/components/PortfolioPie';
import {Sheet} from '@/components/Sheet';
import {MoreIcon} from '@/components/TradeMenu';
import {kindOf, networkLabel} from '@/core/network-store';
import {useChoiceNetworks, useDistribution, type Choice} from '@/vault/distribution-store';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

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
 * shown as (Distribution only — chart or list) and which network it is of, All networks and All testnets before their own. Both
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
          items={(['mainnets', 'testnets'] as const).flatMap((kind) => {
            const those = networks.filter((n) => kindOf(n) === kind);
            if (!those.length) return [];
            return [
              {key: kind, label: t(ALL_LABEL[kind]), icon: <AllNetworksIcon size={30} kind={kind} />},
              ...those.map((n) => ({key: n, label: networkLabel(n, t), icon: <NetworkIcon network={n} size={30} />})),
            ];
          })}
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
    // Pushed header: sized to the bar's full 44, as the Trade tab's network switcher is.
    headerBtn: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
    body: {gap: 8, paddingBottom: 8},
    group: {color: c.subtext, fontSize: 13, fontWeight: '600', paddingHorizontal: 4, paddingTop: 8},
  });

import React, {useLayoutEffect, useState} from 'react';
import {Pressable, StyleSheet, View} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {PickerSheet} from '@/components/AssetPicker';
import {NetworkIcon} from '@/components/NetworkSwitcher';
import type {Network} from '@/core/chain';
import {networkLabel} from '@/core/network-store';
import {useChoiceNetworks, useDistribution, type Choice} from '@/vault/distribution-store';
import {useT} from '@/i18n';

/** All networks' mark: four of the networks in a 2x2 grid — "every chain" without a word. */
export function AllNetworksIcon({networks, size}: {networks: Network[]; size: number}) {
  const cell = Math.floor((size - 2) / 2);
  return (
    <View style={[styles.grid, {width: size, height: size}]}>
      {networks.slice(0, 4).map((n) => (
        <NetworkIcon key={n} network={n} size={cell} />
      ))}
    </View>
  );
}

/**
 * Distribution's and Positions' chooser, at the header's top right: the choice's own mark, opening
 * the network sheet with All networks first. Both pages share the choice (see {useDistribution}),
 * so Positions follows what Distribution was on, and the other way back.
 *
 * Renders the sheet; the button is put in the header by the hook inside.
 */
export function DistributionNetworkPicker() {
  const {t} = useT();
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
          accessibilityLabel={pick === 'all' ? t('mobile.trade.all_networks') : networkLabel(pick, t)}>
          {pick === 'all' ? <AllNetworksIcon networks={networks} size={24} /> : <NetworkIcon network={pick} size={22} />}
        </Pressable>
      ),
    });
  }, [nav, pick, networks, t]);

  return (
    <PickerSheet
      visible={open}
      title={t('mobile.settings.choose_network')}
      items={[
        {key: 'all', label: t('mobile.trade.all_networks'), icon: <AllNetworksIcon networks={networks} size={30} />},
        ...networks.map((n) => ({key: n, label: networkLabel(n, t), icon: <NetworkIcon network={n} size={30} />})),
      ]}
      selected={pick}
      onSelect={(k) => setPick(k as Choice)}
      onClose={() => setOpen(false)}
    />
  );
}

const styles = StyleSheet.create({
  grid: {flexDirection: 'row', flexWrap: 'wrap', gap: 2, alignContent: 'center', justifyContent: 'center'},
  // Pushed header: sized to the bar's full 44, as the Trade tab's network switcher is.
  headerBtn: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
});

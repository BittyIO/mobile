import React, {useState} from 'react';
import {Pressable, StyleSheet, Text} from 'react-native';
import Svg, {Path} from 'react-native-svg';
import {PickerSheet} from '@/components/AssetPicker';
import {NetworkIcon} from '@/components/NetworkSwitcher';
import type {Network} from '@/core/chain';
import {networkLabel, useNetwork, useNetworks} from '@/core/network-store';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/** The network it is and its arrow, tapped for the others: the first thing on the QR code sheet, as wide as its name, and on Trade, the arrow at the far end. With no `onPress` it is only said. */
export function NetworkBar({network, onPress, onPage}: {network: Network; onPress?: () => void; /** On a page rather than in a sheet: a card as wide as the ones under it. */ onPage?: boolean}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const name = networkLabel(network, t);
  return (
    <Pressable
      disabled={!onPress}
      onPress={onPress}
      style={({pressed}) => [styles.bar, onPage && styles.onPage, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${t('mobile.settings.network')}: ${name}`}>
      <NetworkIcon network={network} size={22} />
      <Text style={[styles.name, onPage && styles.wide]} numberOfLines={1}>
        {name}
      </Text>
      {onPress ? (
        <Svg width={16} height={16} viewBox="0 0 24 24">
          <Path d="m6 9 6 6 6-6" stroke={c.subtext} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </Svg>
      ) : null}
    </Pressable>
  );
}

/** The list {NetworkBar} opens. */
export function NetworkPicker({visible, networks, network, onSelect, onClose}: {visible: boolean; networks: Network[]; network: Network; onSelect: (n: Network) => void; onClose: () => void}) {
  const {t} = useT();
  return (
    <PickerSheet
      visible={visible}
      title={t('mobile.settings.choose_network')}
      items={networks.map((n) => ({key: n, label: networkLabel(n, t), icon: <NetworkIcon network={n} size={30} />}))}
      selected={network}
      onSelect={(n) => onSelect(n as Network)}
      onClose={onClose}
    />
  );
}

/** On a page: the network in front, changed here. `only`: those to choose from, where not all listed will do. */
export function FrontNetworkBar({only}: {only?: Network[]}) {
  const network = useNetwork((s) => s.network);
  const setNetwork = useNetwork((s) => s.setNetwork);
  const listed = useNetworks();
  const [open, setOpen] = useState(false);
  return (
    <>
      <NetworkBar network={network} onPress={() => setOpen(true)} onPage />
      <NetworkPicker visible={open} networks={only ?? listed} network={network} onSelect={setNetwork} onClose={() => setOpen(false)} />
    </>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    bar: {flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'center', maxWidth: '100%', minHeight: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: c.card},
    onPage: {alignSelf: 'stretch', minHeight: 52, paddingHorizontal: 16},
    name: {color: c.text, fontSize: 15, fontWeight: '600', flexShrink: 1},
    wide: {flex: 1},
    pressed: {opacity: 0.6},
  });

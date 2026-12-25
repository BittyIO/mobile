import React, {useState} from 'react';
import {Image, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {Sheet} from '@/components/Sheet';
import {SwipeRow} from '@/components/SwipeRow';
import {useT} from '@/i18n';
import {kindOf, useNetwork, useNetworks, networkLabel, type NetworkKind} from '@/core/network-store';
import {useNetworkView, useShowsAll} from '@/core/network-view';
import Svg, {Circle, G, Path, Rect} from 'react-native-svg';
import {useColors, useIsDark} from '@/theme';
import type {Network} from '@/core/chain';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';

// Static requires (Metro can't resolve dynamic paths). Icons vendored from the web repo (public/icons).
const ICONS: Record<Exclude<Network, 'base' | 'base-sepolia' | 'robinhood' | 'tron' | 'tron-nile'>, number> = {
  mainnet: require('@/assets/networks/ethereum.png'),
  sepolia: require('@/assets/networks/sepolia.png'),
  arbitrum: require('@/assets/networks/arbitrum.png'),
  bsc: require('@/assets/networks/bsc.png'),
};

const BASE_BLUE = '#0052FF';
const TESTNET_GREY = '#8E8E93';

// Base's mark is a blue square on a white disc. On the light theme the white disc vanishes into the
// header and the square floats alone, so there the disc goes Base blue and the square white: the same
// shape, inverted, and it reads in both themes.
// Base Sepolia has no mark of its own: Base's square on grey, as Nile is Tron's on grey, so it reads
// as Base and plainly not the one with real money on it.
function BaseIcon({size, testnet}: {size: number; testnet?: boolean}) {
  const dark = useIsDark();
  const disc = testnet ? TESTNET_GREY : dark ? '#FFFFFF' : BASE_BLUE;
  const square = testnet ? '#FFFFFF' : dark ? BASE_BLUE : '#FFFFFF';
  return (
    <Svg width={size} height={size} viewBox="0 0 256 256">
      <Circle cx={128} cy={128} r={128} fill={disc} />
      <Rect x={64} y={64} width={128} height={128} rx={10} fill={square} />
    </Svg>
  );
}

// Robinhood's feather on its brand green, the same mark the web switcher uses. Brand colours, so it
// is the same in both themes.
function RobinhoodIcon({size}: {size: number}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32">
      <Circle cx={16} cy={16} r={16} fill="#CCFF00" />
      <G transform="translate(8 5.5) scale(0.5)">
        <Path
          d="M0.237711 42H1.14916C1.31483 42 1.48056 41.9157 1.53587 41.7753C8.41284 23.9672 15.8974 15.1474 20.5926 9.86673C20.786 9.64201 20.7031 9.47355 20.4269 9.47355H12.0309C11.727 9.47355 11.4702 9.59707 11.2576 9.86673L5.23667 17.4507C4.3529 18.5742 4.13199 19.6134 4.13199 21.1021V28.8546C2.17104 34.4442 0.92819 38.2362 0.0168015 41.663C-0.038442 41.882 0.0444232 42 0.237711 42ZM30.5353 1.13119C29.2372 -0.273195 23.3821 -0.329391 20.6754 0.738011C20.1121 0.959852 19.5707 1.33622 19.3221 1.5525C16.8364 3.71537 15.1794 5.4288 13.6051 7.11409C13.4117 7.31068 13.4947 7.50727 13.7709 7.50727H23.0783C23.9345 7.50727 24.4316 8.01291 24.4316 8.88359V19.5573C24.4316 19.8382 24.6525 19.9225 24.8183 19.6696L30.4248 12.2261C31.3362 11.0183 31.6124 10.6532 31.8609 8.96792C32.1924 6.49613 31.999 2.70423 30.5353 1.13119ZM18.5212 29.4445L22.3601 23.0121C22.4431 22.8437 22.4706 22.647 22.4706 22.5066V11.7767C22.4706 11.4958 22.2773 11.3836 22.0841 11.6082C16.3118 18.1529 11.8099 25.0346 7.6395 33.3207C7.53455 33.5285 7.66712 33.7139 7.91572 33.6297L16.5327 30.9332C17.5048 30.6298 18.0517 30.231 18.5212 29.4445Z"
          fill="#000"
        />
      </G>
    </Svg>
  );
}

/**
 * TRON's official mark — the faceted triangle, path as published in its brand assets (64×64) — in
 * white on the brand red #FF060A, the way wallets show it. Nile, the testnet, has no logo of its
 * own: the same mark on grey, so it reads as Tron and plainly not the one with real money on it.
 * Placed by its visual centre (area centroid ≈ 31.1, 26.0 in the 64-unit space), not its bounding
 * box: the triangle is top-heavy, and box-centred it sat visibly high in the disc.
 */
const TRON_MARK =
  'M61.55,19.28c-3-2.77-7.15-7-10.53-10l-.2-.14a3.82,3.82,0,0,0-1.11-.62l0,0C41.56,7,3.63-.09,2.89,0a1.4,1.4,0,0,0-.58.22L2.12.37a2.23,2.23,0,0,0-.52.84l-.05.13v.71l0,.11C5.82,14.05,22.68,53,26,62.14c.2.62.58,1.8,1.29,1.86h.16c.38,0,2-2.14,2-2.14S58.41,26.74,61.34,23a9.46,9.46,0,0,0,1-1.48A2.41,2.41,0,0,0,61.55,19.28ZM36.88,23.37,49.24,13.12l7.25,6.68Zm-4.8-.67L10.8,5.26l34.43,6.35ZM34,27.27l21.78-3.51-24.9,30ZM7.91,7,30.3,26,27.06,53.78Z';

/** The Tron mark on its red disc (grey for a testnet): the network's icon, and TRX's own (see TokenIcon). */
export function TronIcon({size, testnet}: {size: number; testnet?: boolean}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32">
      <Circle cx={16} cy={16} r={16} fill={testnet ? TESTNET_GREY : '#FF060A'} />
      <G transform="translate(7.29 8.71) scale(0.28)">
        <Path d={TRON_MARK} fill="#FFFFFF" />
      </G>
    </Svg>
  );
}

/**
 * Sepolia: Ethereum's diamond in white on the testnet grey, as Nile is Tron's mark and Base Sepolia
 * Base's square, so the three testnets read alike and plainly not as the networks with real money.
 * The diamond is ethereum.org's (256 x 417), its facets told apart by opacity as in the brand mark.
 */
function SepoliaIcon({size}: {size: number}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32">
      <Circle cx={16} cy={16} r={16} fill={TESTNET_GREY} />
      <G transform="translate(10 6.25) scale(0.0468)" fill="#FFFFFF">
        <Path fillOpacity={0.6} d="M127.96 0 125.17 9.5V285.17L127.96 287.96 255.92 212.32Z" />
        <Path d="M127.96 0 0 212.32 127.96 287.96V154.16Z" />
        <Path fillOpacity={0.6} d="M127.96 312.19 126.39 314.11V412.31L127.96 416.91 256 236.59Z" />
        <Path d="M127.96 416.91V312.19L0 236.59Z" />
        <Path fillOpacity={0.2} d="M127.96 287.96 255.92 212.32 127.96 154.16Z" />
        <Path fillOpacity={0.6} d="M0 212.32 127.96 287.96V154.16Z" />
      </G>
    </Svg>
  );
}

export function NetworkIcon({network, size}: {network: Network; size: number}) {
  if (network === 'sepolia') return <SepoliaIcon size={size} />;
  if (network === 'tron') return <TronIcon size={size} />;
  if (network === 'tron-nile') return <TronIcon size={size} testnet />;
  if (network === 'base') return <BaseIcon size={size} />;
  if (network === 'base-sepolia') return <BaseIcon size={size} testnet />;
  if (network === 'robinhood') return <RobinhoodIcon size={size} />;
  return <Image source={ICONS[network]} style={{width: size, height: size}} resizeMode="contain" />;
}

/** What every network of a kind at once is called. */
export const ALL_LABEL: Record<NetworkKind, string> = {mainnets: 'mobile.trade.all_networks', testnets: 'mobile.trade.all_testnets'};

/** All networks' mark: one globe, drawn on the same 24x24 grid as the other line icons. All testnets' is the same in the testnets' grey. */
export function AllNetworksIcon({size, kind}: {size: number; kind: NetworkKind}) {
  const c = useColors();
  const line = {stroke: kind === 'testnets' ? TESTNET_GREY : c.text, strokeWidth: 1.8, fill: 'none', strokeLinecap: 'round' as const};
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={10} {...line} />
      <Path d="M2 12h20" {...line} />
      <Path d="M12 2c2.7 2.8 4 6.2 4 10s-1.3 7.2-4 10c-2.7-2.8-4-6.2-4-10s1.3-7.2 4-10z" {...line} />
    </Svg>
  );
}

/**
 * Network selector for the nav header — the current chain's icon, opening the same picker sheet as the asset selectors.
 * `home`: the Overview's and Earn's, which offer every network at once too (core/network-view).
 */
export function NetworkSwitcher({stack = false, home = false}: {stack?: boolean; home?: boolean} = {}) {
  const {t} = useT();
  const network = useNetwork((s) => s.network);
  const setNetwork = useNetwork((s) => s.setNetwork);
  const [open, setOpen] = useState(false);
  // Nile last, beside the other testnets (see {NETWORKS}).
  const networks = useNetworks();
  const showsAll = useShowsAll();
  const {setAll, setOne} = useNetworkView.getState();
  const all = home && showsAll;

  return (
    <>
      {/* 22, not 26. It sits opposite a 17pt vault name, and at 26 the chain's logo was taller
          than the text's cap height — the loudest thing in a bar whose job is to be quiet. The
          hit area is unchanged: hitSlop carries it past 44. */}
      <Pressable onPress={() => setOpen(true)} style={stack ? styles.stack : styles.pill} hitSlop={12}>
        {all ? <AllNetworksIcon size={22} kind={kindOf(network)} /> : <NetworkIcon network={network} size={22} />}
      </Pressable>
      <NetworkSheet
        visible={open}
        networks={networks}
        front={network}
        all={home ? {on: all, onSelect: setAll} : undefined}
        onSelect={(n) => {
          if (home) setOne();
          setNetwork(n);
        }}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

function Tick({color}: {color: string}) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24">
      <Path d="M20 6 9 17l-5-5" stroke={color} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

/**
 * The network picker: the mainnets, and once a testnet is turned on, the testnets in a column beside
 * them. No title row: swiped down, or closed from the backdrop. A row swiped left offers Hide, which takes the network off the picker — the
 * same switch as Settings › Network, where it can be turned back on. The network in front cannot
 * be hidden (the picker always lists where you are), so its row does not slide.
 */
function NetworkSheet({
  visible,
  networks,
  front,
  all,
  onSelect,
  onClose,
}: {
  visible: boolean;
  networks: Network[];
  front: Network;
  /** On the Overview and Earn: every network at once, a row above the mainnets and one above the testnets. */
  all?: {on: boolean; onSelect: (kind: NetworkKind) => void};
  onSelect: (n: Network) => void;
  onClose: () => void;
}) {
  const {t} = useT();
  const c = useColors();
  const setShown = useNetwork((s) => s.setShown);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [swipeOpen, setSwipeOpen] = useState<Network | null>(null);
  const close = () => {
    setSwipeOpen(null);
    onClose();
  };

  const columns = (['mainnets', 'testnets'] as const)
    .map((kind) => ({kind, those: networks.filter((n) => kindOf(n) === kind)}))
    .filter(({those}) => those.length > 0);
  // Half the width each: a little tighter, and a long name takes a second line.
  const narrow = columns.length > 1;
  const icon = narrow ? 26 : 30;
  const row = [styles.row, narrow && styles.narrowRow];
  const label = [styles.label, narrow && styles.narrowLabel, {color: c.text}];
  const line = {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border};

  return (
    <Sheet visible={visible} title={t('mobile.settings.choose_network')} onClose={close} bare>
      <ScrollView showsVerticalScrollIndicator={false} bounces={false} contentContainerStyle={styles.sheetBody}>
        <View style={styles.columns}>
          {columns.map(({kind, those}) => (
            <View key={kind} style={[styles.list, {backgroundColor: c.card}]}>
              {all ? (
                <Pressable
                  onPress={() => {
                    if (swipeOpen != null) return setSwipeOpen(null);
                    all.onSelect(kind);
                    close();
                  }}
                  style={({pressed}) => [row, pressed && styles.pressed]}>
                  <AllNetworksIcon size={icon} kind={kind} />
                  <Text style={label} numberOfLines={narrow ? 2 : 1}>
                    {t(ALL_LABEL[kind])}
                  </Text>
                  {all.on && kindOf(front) === kind ? <Tick color={c.accent} /> : null}
                </Pressable>
              ) : null}
              {those.map((n, i) => (
                <SwipeRow
                  key={n}
                  open={swipeOpen === n}
                  onOpen={() => setSwipeOpen(n)}
                  onClose={() => setSwipeOpen((o) => (o === n ? null : o))}
                  actionLabel={t('mobile.settings.hide')}
                  onAction={() => setShown(n, false)}
                  disabled={n === front}>
                  <Pressable
                    // A row slid open closes on a tap, rather than switching to the network under it.
                    onPress={() => {
                      if (swipeOpen != null) return setSwipeOpen(null);
                      onSelect(n);
                      close();
                    }}
                    style={({pressed}) => [row, (i > 0 || !!all) && line, pressed && styles.pressed]}>
                    <NetworkIcon network={n} size={icon} />
                    <Text style={label} numberOfLines={narrow ? 2 : 1}>
                      {networkLabel(n, t)}
                    </Text>
                    {n === front && !all?.on ? <Tick color={c.accent} /> : null}
                  </Pressable>
                </SwipeRow>
              ))}
            </View>
          ))}
        </View>
        {/* The hint's own "Settings › Network" is the link to that page — where hidden networks come
            back and the RPC nodes live — in blue, not a row of its own. */}
        {(() => {
          const hint = t('mobile.settings.network_swipe_hint');
          const link = `${t('vault.settings')} › ${t('mobile.settings.network')}`;
          const at = hint.indexOf(link);
          const before = at < 0 ? `${hint} ` : hint.slice(0, at);
          const after = at < 0 ? '' : hint.slice(at + link.length);
          const open = () => {
            close();
            nav.navigate('NetworkSettings');
          };
          return (
            <Text style={[styles.hint, {color: c.subtext}]}>
              {before}
              <Text accessibilityRole="link" onPress={open} style={{color: c.accent}}>
                {link}
              </Text>
              {after}
            </Text>
          );
        })()}
      </ScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  // The bar's own inset, on the side the control sits.
  pill: {marginRight: 16},
  /**
   * Pushed header: sized to the bar's full 44, not to the glyph. No vertical nudge: since
   * react-native-screens 4.19 the bar button's custom view is centred in iOS 26's glass capsule by
   * auto layout, so the 6pt that once lifted it off the bottom edge now pushed it above the middle.
   */
  stack: {width: 44, height: 44, alignItems: 'center', justifyContent: 'center'},
  sheetBody: {gap: 8, paddingBottom: 8},
  // The picker's card and 56pt rows (see {PickerList}), one SwipeRow per row.
  list: {flex: 1, borderRadius: 20, overflow: 'hidden'},
  /** Each column as tall as its own rows. */
  columns: {flexDirection: 'row', alignItems: 'flex-start', gap: 10},
  row: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 12, paddingHorizontal: 16},
  narrowRow: {gap: 8, paddingHorizontal: 12},
  narrowLabel: {fontSize: 15},
  pressed: {opacity: 0.6},
  label: {flex: 1, fontSize: 16, fontWeight: '600'},
  hint: {fontSize: 12, lineHeight: 17, paddingHorizontal: 16},
});

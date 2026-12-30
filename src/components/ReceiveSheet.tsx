import React, {useEffect, useRef, useState} from 'react';
import {Pressable, ScrollView, Share, StyleSheet, Text, View} from 'react-native';
import Clipboard from '@react-native-clipboard/clipboard';
import QRCode from 'react-native-qrcode-svg';
import Svg, {Path} from 'react-native-svg';
import type {Address} from 'viem';
import {create} from 'zustand';
import {SHEET_CARD_RADIUS} from '@/components/SheetCard';
import {FormSheet} from '@/components/FormSheet';
import {NetworkBar, NetworkPicker} from '@/components/NetworkBar';
import {NetworkIcon} from '@/components/NetworkSwitcher';
import {QrIcon} from '@/components/QrButton';
import {receivePlaces} from '@/core/receive-places';
import {vaultAddressOf} from '@/core/active-vault';
import {isTronNetwork, type Network} from '@/core/chain';
import {asShown} from '@/core/format';
import {networkLabel, useNetwork} from '@/core/network-store';
import {useAllNetworks} from '@/core/network-view';
import type {VaultRef} from '@/core/vault-store';
import {useGivenAway, useWatchOnly} from '@/vault/watch-only';
import {useT} from '@/i18n';
import {MONO, useColors, useSheetStyles, useStyles, type Colors} from '@/theme';

/**
 * Whose address: a smart wallet's by its `entry`, which says where it is; else a plain `address`, the same on
 * every network of its kind, or the one that counts, `only`.
 */
export type ReceiveOf = {name: string; entry: VaultRef} | {name: string; address: string; only?: Network};

const useShown = create<{open: boolean; of: ReceiveOf | null}>(() => ({open: false, of: null}));

/** Puts a wallet's address up as a QR code. */
export const showAddress = (of: ReceiveOf): void => useShown.setState({open: true, of});

/** After a wallet's name: its address as a QR code ({showAddress}). */
export function WalletQr({of, size = 16}: {of: ReceiveOf; size?: number}) {
  const {t} = useT();
  const c = useColors();
  return (
    <Pressable
      onPress={() => showAddress(of)}
      hitSlop={10}
      style={({pressed}) => pressed && {opacity: 0.6}}
      accessibilityRole="button"
      accessibilityLabel={t('mobile.home.address_of', {name: of.name})}>
      <QrIcon color={c.subtext} size={size} />
    </Pressable>
  );
}

const NO_ENTRIES: VaultRef[] = [];

/** Where the wallet can be paid, and its address there. */
function usePlaces(of: ReceiveOf | null): {network: Network; address: string}[] {
  const networks = useAllNetworks();
  const front = useNetwork((s) => s.network);
  const entry = of && 'entry' in of ? of.entry : null;
  // Who owns it on each: read here too, for one no page has asked about.
  const [asked, setAsked] = useState(NO_ENTRIES);
  useEffect(() => setAsked(entry && entry.index >= 0 ? [entry] : NO_ENTRIES), [entry]);
  useWatchOnly(asked, networks);
  const givenAway = useGivenAway();
  if (!of) return [];
  if ('address' in of) {
    const {address, only} = of;
    if (only) return [{network: only, address}];
    // Tron's addresses are its own.
    return networks.filter((n) => (isTronNetwork(front) ? n === front : !isTronNetwork(n))).map((network) => ({network, address}));
  }
  return receivePlaces(of.entry, networks, vaultAddressOf, givenAway);
}

/**
 * A wallet's address as a QR code, with the address under it in two lines of its width, for one network at a time: which one is chosen at the
 * top, marked in the middle of the code and named in the warning. As tall as Edit widgets.
 *
 * Once in the app (App.tsx), opened by {showAddress}: its buttons sit in rows and in the header, no place for a sheet.
 */
export function ReceiveHost() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const sheetStyles = useSheetStyles(makeStyles);
  const {open, of} = useShown();
  const front = useNetwork((s) => s.network);
  const places = usePlaces(of);
  const [picked, setPicked] = useState<Network | null>(null);
  const [choosing, setChoosing] = useState(false);
  // Opened again: on the first, not the one last looked at.
  useEffect(() => {
    if (open) setPicked(null);
  }, [open]);
  // Ethereum, the first of the list (Ethereum Sepolia among testnets), whichever the app was last on: with all of them shown
  // that one is not to be seen. Tron's address is its own, so there it is Tron.
  const at = places.find((p) => p.network === picked) ?? (isTronNetwork(front) ? places.find((p) => p.network === front) : undefined) ?? places[0];
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  if (!of || !at) return null;

  const address = asShown(at.address as Address);
  const network = networkLabel(at.network, t);
  const copy = () => {
    Clipboard.setString(address);
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  };
  // The system sheet, so the address can go to any app the phone has — the common way it leaves
  // this screen is into a message to whoever is sending the funds.
  const share = () => Share.share({message: address}).catch(() => {});
  const several = places.length > 1;
  const half = Math.ceil(address.length / 2);

  return (
    <FormSheet
      visible={open}
      title={t('vault.receive')}
      onClose={() => useShown.setState({open: false})}
      overlay={
        <NetworkPicker visible={choosing} networks={places.map((p) => p.network)} network={at.network} onSelect={setPicked} onClose={() => setChoosing(false)} />
      }>
      <ScrollView showsVerticalScrollIndicator={false} bounces={false} contentContainerStyle={sheetStyles.body}>
        <NetworkBar network={at.network} onPress={several ? () => setChoosing(true) : undefined} />
        {/* White in both themes, for the camera reading it. */}
        <View style={sheetStyles.code}>
          <View>
            {/* Level H: read even with its middle under the network's mark. */}
            <QRCode value={address} size={CODE} ecl="H" backgroundColor="white" />
            <View style={sheetStyles.markAt} pointerEvents="none">
              <View style={sheetStyles.mark}>
                <NetworkIcon network={at.network} size={36} />
              </View>
            </View>
          </View>
          {/* In two halves, each as wide as the code: the letters are sized to it, whatever the phone's text size. */}
          <View accessible accessibilityLabel={address}>
            {[address.slice(0, half), address.slice(half)].map((part) => (
              <Text key={part} style={[sheetStyles.addr, {fontSize: CODE / (half * MONO_WIDTH)}]} numberOfLines={1} allowFontScaling={false}>
                {part}
              </Text>
            ))}
          </View>
        </View>
        <View style={sheetStyles.warning}>
          <Svg width={20} height={20} viewBox="0 0 24 24">
            <Path
              d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01"
              stroke={c.warning}
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </Svg>
          <Text style={sheetStyles.warningText}>{t('mobile.home.only_send', {network})}</Text>
        </View>
        <View style={sheetStyles.actions}>
          {/* Green while "Copied" shows, so it reads as done at a glance, not only by its word. */}
          <Pressable style={[sheetStyles.btn, copied && sheetStyles.btnCopied]} onPress={copy} accessibilityRole="button">
            <ButtonIcon d={copied ? CHECK : COPY} color={copied ? c.onAccent : c.text} />
            <Text style={[sheetStyles.btnText, copied && sheetStyles.btnTextCopied]}>{copied ? t('common.copied') : t('common.copy')}</Text>
          </Pressable>
          <Pressable style={sheetStyles.btn} onPress={share} accessibilityRole="button">
            <ButtonIcon d={SHARE} color={c.text} />
            <Text style={sheetStyles.btnText}>{t('mobile.home.share_address')}</Text>
          </Pressable>
        </View>
      </ScrollView>
    </FormSheet>
  );
}

/** lucide Copy, Check and Share. */
const COPY = 'M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2zM4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2';
const CHECK = 'M20 6 9 17l-5-5';
const SHARE = 'M12 2v13M16 6l-4-4-4 4M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8';

function ButtonIcon({d, color}: {d: string; color: string}) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24">
      <Path d={d} stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

const CODE = 230;
/** How wide a letter of the fixed-width font is, to its size; a hair over, so a line is never cut. */
const MONO_WIDTH = 0.606;

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    body: {gap: 14, paddingBottom: 34},
    // The code and its address are one thing: one card.
    code: {alignItems: 'center', gap: 16, paddingVertical: 24, paddingHorizontal: 16, borderRadius: SHEET_CARD_RADIUS, backgroundColor: 'white'},
    markAt: {...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center'},
    mark: {width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'white'},
    // In full: the one place someone reads an address off the screen to check it. Black on the card's white.
    addr: {color: '#0A0A0A', fontFamily: MONO, textAlign: 'center', lineHeight: 25},
    warning: {flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: SHEET_CARD_RADIUS, backgroundColor: c.warningSoft},
    warningText: {flex: 1, color: c.warning, fontSize: 14, fontWeight: '600', lineHeight: 19},
    // Twice the gap between the rest: the buttons are apart from the warning.
    actions: {flexDirection: 'row', gap: 10, marginTop: 14},
    btn: {flex: 1, minHeight: 48, paddingVertical: 6, borderRadius: 24, backgroundColor: c.card, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center'},
    btnText: {color: c.text, fontSize: 15, fontWeight: '600'},
    btnCopied: {backgroundColor: c.success},
    btnTextCopied: {color: c.onAccent},
  });

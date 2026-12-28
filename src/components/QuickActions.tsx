import React, {useRef, useState} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {RootStackParamList} from '@/App';
import {ActionIcon} from '@/components/ActionIcon';
import {PickerSheet} from '@/components/AssetPicker';
import {ChooseList} from '@/components/ChooseList';
import {FormSheet} from '@/components/FormSheet';
import type {WalletSum} from '@/components/HomeWidgets';
import {showAddress} from '@/components/ReceiveSheet';
import {TabIcon} from '@/components/TabIcon';
import {WalletIcon} from '@/components/WalletIcon';
import {useWalletMode} from '@/core/account-mode';
import {QUICK_ACTIONS, shownActions, useQuickActions, type QuickAction} from '@/core/home-widgets';
import {useNetwork} from '@/core/network-store';
import {useAllNetworks, useShowsAll} from '@/core/network-view';
import {usePageWallets} from '@/core/page-wallets';
import {fmtValue} from '@/core/prices';
import {acrossServes} from '@/vault/bridge';
import {useGuardedWallets} from '@/vault/account-guards';
import {useGuardSummary} from '@/vault/all-guards';
import {useWatchOnly} from '@/vault/watch-only';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

const LABEL: Record<QuickAction, string> = {send: 'vault.send', receive: 'vault.receive', bridge: 'mobile.bridge.tab', earn: 'mobile.app.earn', trade: 'mobile.app.trade', security: 'mobile.app.security'};
const GLYPH = {send: 'send', receive: 'receive', bridge: 'bridge', security: 'guard'} as const;
/** Earn and Trade wear the marks of a wallet's own tabs. */
export const Glyph = ({of, size}: {of: QuickAction; size?: number}) => {
  const c = useColors();
  return of === 'earn' || of === 'trade' ? <TabIcon name={of === 'earn' ? 'Earn' : 'Market'} color={c.accent} size={size ?? 24} /> : <ActionIcon name={GLYPH[of]} color={c.accent} size={size} />;
};
/** How many are seen at once: up to five fill the card, more go in one line dragged sideways, the half one saying so. */
const inView = (n: number) => (n <= 5 ? n : 4.5);

/** Those there are: Guard is a smart wallet's, a normal one has none, nor an account with only plain addresses to watch; Bridge is on the networks it serves. */
function useOffered(): readonly QuickAction[] {
  const network = useNetwork((s) => s.network);
  const normal = useWalletMode(network);
  const none = useGuardedWallets().length === 0;
  const some = usePageWallets().length > 0;
  const there = {security: !normal && !none, earn: some, trade: some, bridge: some && acrossServes(network)};
  return QUICK_ACTIONS.filter((a) => (a in there ? there[a as keyof typeof there] : true));
}

/**
 * Home's Quick actions: what is done most, for the whole account. Send and Receive ask which wallet first, where there is
 * more than one it could be; which there are is chosen in Edit widgets; Security says how many changes wait, never a level: that differs by wallet and by network.
 */
export function QuickActions({group, wallets, hidden, reload, toFront}: {group: string; wallets: WalletSum[]; hidden: boolean; reload: number; toFront: (index: number) => void}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const network = useNetwork((s) => s.network);
  const normal = useWalletMode(network);
  const every = useAllNetworks();
  const networks = useShowsAll() ? every : [network];
  const actions = shownActions(useQuickActions((s) => s.of[group]), useOffered());

  const guard = useGuardSummary(useGuardedWallets().flatMap((w) => w.sources), actions.includes('security'), reload);
  // What this phone can only look at sends nothing.
  const watched = useWatchOnly(wallets.flatMap((w) => w.entry ?? []), networks);

  // What the wallet is chosen for, apart from the sheet being open: it still says it on the way out.
  type Asks = 'send' | 'receive';
  const [picking, setPicking] = useState<Asks>('send');
  const [open, setOpen] = useState(false);
  const [across, setAcross] = useState(0);
  const some = actions.length > 5;
  const each = across / inView(actions.length);
  const then = useRef<(() => void) | null>(null);
  const go = (what: Asks, w: WalletSum) => {
    if (what === 'receive') return showAddress(w.entry ? {name: w.name, entry: w.entry} : {name: w.name, address: w.address});
    return normal ? nav.navigate('WalletSend') : nav.navigate('Payees');
  };
  const press = (a: QuickAction) => {
    if (a === 'security') return nav.navigate('AccountSecurity');
    // Their pages have the wallet to choose.
    if (a === 'bridge') return nav.navigate('AccountTrade', {tab: 'bridge'});
    if (a === 'earn') return nav.navigate('AccountEarn');
    if (a === 'trade') return nav.navigate('AccountTrade');
    // One wallet, or for Send one that can: nothing to ask. A lone one only watched goes too: Send has its button off.
    const can = a === 'send' ? wallets.filter((w) => !watched.has(w.index)) : wallets;
    const only = wallets.length === 1 ? wallets[0] : can.length === 1 ? can[0] : null;
    if (only) {
      // Its address is only shown: the wallet in front stays.
      if (a !== 'receive') toFront(only.index);
      return go(a, only);
    }
    setPicking(a);
    setOpen(true);
  };

  return (
    <View>
      <View style={styles.card}>
        <ScrollView horizontal scrollEnabled={some} showsHorizontalScrollIndicator={false} style={styles.line} contentContainerStyle={styles.inLine} onLayout={(e) => setAcross(e.nativeEvent.layout.width)}>
          {(each ? actions : []).map((a) => (
            <Pressable key={a} onPress={() => press(a)} style={({pressed}) => [styles.action, {width: each}, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={t(LABEL[a])}>
              <View style={styles.circle}>
                <Glyph of={a} />
                {a === 'security' && guard && guard.waiting > 0 ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{guard.waiting}</Text>
                  </View>
                ) : null}
              </View>
              <Text style={styles.label} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                {t(LABEL[a])}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>
      <PickerSheet
        visible={open}
        title={t(picking === 'send' ? 'mobile.widgets.send_from' : 'mobile.account.choose_wallet')}
        items={wallets.map((w) => {
          const off = picking === 'send' && watched.has(w.index);
          return {
            key: String(w.index),
            label: w.name,
            sub: off ? t('mobile.watch.label') : undefined,
            icon: <WalletIcon icon={w.icon} size={32} />,
            value: hidden ? '••••••' : w.total == null ? undefined : fmtValue(w.total),
            disabled: off,
          };
        })}
        onSelect={(key) => {
          const w = wallets.find((x) => x.index === Number(key));
          if (!w) return;
          then.current = () => go(picking, w);
          // While the sheet slides away, a beat in; the page after it has gone.
          if (picking !== 'receive') setTimeout(() => toFront(w.index), 50);
        }}
        onClose={() => setOpen(false)}
        onClosed={() => {
          const next = then.current;
          then.current = null;
          next?.();
        }}
      />
    </View>
  );
}

/** Which of them, and in what order; one at least. */
export function ChooseActions({group, visible, onClose}: {group: string; visible: boolean; onClose: () => void}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const set = useQuickActions((s) => s.set);
  const offered = useOffered();
  const shown = shownActions(useQuickActions((s) => s.of[group]), offered);
  const item = (a: QuickAction) => ({
    key: a,
    name: t(LABEL[a]),
    icon: (
      <View style={styles.small}>
        <Glyph of={a} size={18} />
      </View>
    ),
  });
  return (
    <FormSheet visible={visible} bare onClose={onClose}>
      <ChooseList
        shown={shown.map(item)}
        rest={offered.filter((a) => !shown.includes(a)).map(item)}
        least={1}
        note={t('mobile.widgets.actions_note')}
        more={t('mobile.widgets.more')}
        onAdd={(a) => set(group, [...shown, a as QuickAction])}
        onChange={(as) => set(group, as as QuickAction[])}
      />
    </FormSheet>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    // As the actions on a wallet's own page.
    // As tall as the circle, its label and their space, before its width is known too.
    card: {minHeight: 114, backgroundColor: c.card, borderRadius: 20, paddingHorizontal: 16},
    // Dragged, it stays between the card's sides, as wide as the line over it.
    line: {flexGrow: 0},
    // The space over and under is inside it: Security's number stands out over its circle.
    inLine: {paddingVertical: 18},
    action: {alignItems: 'center', gap: 8, minWidth: 0},
    circle: {width: 54, height: 54, borderRadius: 27, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center'},
    small: {width: 36, height: 36, borderRadius: 18, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center'},
    label: {color: c.text, fontSize: 13, fontWeight: '600'},
    badge: {position: 'absolute', top: -2, right: -2, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: c.danger, alignItems: 'center', justifyContent: 'center'},
    badgeText: {color: '#fff', fontSize: 12, fontWeight: '700'},
    pressed: {opacity: 0.6},
  });

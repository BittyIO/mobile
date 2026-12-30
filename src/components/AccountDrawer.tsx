import React, {memo, useEffect, useState} from 'react';
import {BackHandler, Dimensions, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import Animated, {Easing, makeMutable, runOnJS, useAnimatedStyle, withTiming} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Svg, {Path} from 'react-native-svg';
import {create} from 'zustand';
import {AddAccountSheet} from '@/components/AddAccountSheet';
import {AccountQr} from '@/components/AccountQr';
import {DragList} from '@/components/DragList';
import {SideSwipe, type SideDrag} from '@/components/SideSwipe';
import {PhraseAvatar, useGroupName} from '@/components/PhraseAvatar';
import {TabIcon} from '@/components/TabIcon';
import {WalletStack} from '@/components/WalletStack';
import {MoreIcon} from '@/components/TradeMenu';
import {navigationRef} from '@/core/open-link';
import {keepListsOf} from '@/core/favorites-store';
import {keepWidgetsOf} from '@/core/home-widgets';
import {keepNamesOf} from '@/core/user-names';
import {keepPicturesOf} from '@/core/user-pictures';
import {useVaults} from '@/core/vault-store';
import {groupOf, otherUsers, ownGroupOf, pickGroup, useGroup, walletsOf} from '@/core/wallet-groups';
import {backIn, inOrder, keepOrderOf, useWalletOrder} from '@/core/wallet-order';
import {listPhrases, usePhrasesVersion} from '@/wallet/keyring';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/** Whether the drawer is out, or on its way there. `ready`: its list is there, off the screen, from soon after Home is. */
const useDrawer = create<{open: boolean; ready: boolean}>(() => ({open: false, ready: false}));
/** Every wallet, as they were put: the one in front too, which the list leaves out. */
const everyWallet = (vaults = useVaults.getState().vaults, order = useWalletOrder.getState().order) => inOrder([...listPhrases().map((p) => p.id), ...otherUsers(vaults)], order);
const keepOrder = (ids: string[]) => useWalletOrder.getState().set(backIn(ids, everyWallet()));
/** How far out it is, 0 to 1. Only ever moved on the screen's own thread, by the finger or {slide}. */
const shown = makeMutable(0);
const drawerWidth = () => Math.min(330, Dimensions.get('window').width * 0.84);
/** Home is drawn first; then the drawer's list, before it is asked for. */
const READY_MS = 800;
const getReady = () => {
  if (!useDrawer.getState().ready) useDrawer.setState({ready: true});
};

/** What waits for the drawer to be back in: drawing another page meanwhile would hold up both. */
let next: (() => void) | null = null;
const arrived = (open: boolean) => {
  // Turned back on its way: the slide that took over says when.
  if (open !== useDrawer.getState().open) return;
  const go = next;
  next = null;
  go?.();
  if (open) tidy();
};
const headed = (open: boolean) => useDrawer.setState(open ? {open, ready: true} : {open});

function slide(open: boolean) {
  'worklet';
  shown.value = withTiming(open ? 1 : 0, {duration: open ? 240 : 200, easing: Easing.out(Easing.cubic)}, () => runOnJS(arrived)(open));
}
const settle = (open: boolean) => {
  headed(open);
  slide(open);
};
const letGo = (open: boolean) => {
  'worklet';
  slide(open);
  runOnJS(headed)(open);
};

export const openAccounts = () => settle(true);
const close = () => settle(false);
const closeThen = (go: () => void) => {
  next = go;
  close();
};

/** What was kept for accounts no longer on the phone goes; one moved into another keeps its own, to go back to. */
function tidy() {
  const all = useVaults.getState().vaults;
  const ids = [...listPhrases().map((p) => p.id), ...all.flatMap((v) => [groupOf(v, all), ownGroupOf(v, all)])];
  keepPicturesOf(ids);
  keepNamesOf(ids);
  keepWidgetsOf(ids);
  keepListsOf(ids);
  keepOrderOf(ids);
}

/** When Android last took a swipe that began at Home's left edge for its Back. */
let takenAt = 0;
/** The longest a finger rests between that and letting go, which is when Back comes. */
const HELD_MS = 3_000;
/**
 * Android's Back on Home: from the left edge it is the swipe that brings the drawer out, which the system took.
 * The Back button, or a swipe from the right, leaves the app as ever. For a screen's focus effect.
 */
export function drawerOnBack(): () => void {
  const back = BackHandler.addEventListener('hardwareBackPress', () => {
    const edge = Date.now() - takenAt < HELD_MS;
    takenAt = 0;
    if (!edge || useDrawer.getState().open) return false;
    settle(true);
    return true;
  });
  return () => back.remove();
}

/** The swipe from the left edge of Home: the drawer comes out with the finger. */
export const drawerOut: SideDrag = {
  at: shown,
  width: drawerWidth,
  start: getReady,
  end: letGo,
  taken: () => {
    takenAt = Date.now();
    settle(false);
  },
};
/** And the swipe to the left that puts it back, from anywhere on the screen. */
const drawerBack: SideDrag = {at: shown, width: drawerWidth, end: letGo};

/** Off the screen, not there for a screen reader either. */
const hidden = (off: boolean) => ({accessibilityElementsHidden: off, importantForAccessibility: off ? ('no-hide-descendants' as const) : ('auto' as const)});

/**
 * The app with the drawer beside it, off the screen to the left: as it comes in, everything here (`children`, bars
 * included) goes to the right with it, by the avatar at the top left of Home or a swipe from its left edge.
 * Closed by a tap on what is left of the page, or by pushing it back.
 */
export function DrawerFrame({children}: {children: React.ReactNode}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const {open, ready} = useDrawer();
  useEffect(() => {
    const soon = setTimeout(getReady, READY_MS);
    return () => {
      clearTimeout(soon);
      // The app locked, or the wallet deleted: not open when it is back.
      next = null;
      shown.value = 0;
      useDrawer.setState({open: false, ready: false});
    };
  }, []);
  useEffect(() => {
    if (!open) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => back.remove();
  }, [open]);

  const width = drawerWidth();
  const page = useAnimatedStyle(() => ({transform: [{translateX: shown.value * width}]}), [width]);
  const over = useAnimatedStyle(() => ({opacity: shown.value}));
  const beside = useAnimatedStyle(() => ({transform: [{translateX: (shown.value - 1) * width}]}), [width]);
  return (
    <GestureHandlerRootView style={styles.all}>
      <SideSwipe way="back" drag={drawerBack} enabled={open}>
        <View style={styles.frame}>
          <Animated.View style={[styles.all, page]}>
            <View style={styles.all} accessibilityElementsHidden={open} importantForAccessibility={open ? 'no-hide-descendants' : 'auto'}>
              {children}
            </View>
            <Animated.View style={[StyleSheet.absoluteFill, styles.rest, over]} pointerEvents={open ? 'auto' : 'none'} {...hidden(!open)}>
              <Pressable style={styles.all} onPress={close} accessibilityRole="button" accessibilityLabel={t('common.cancel')} />
            </Animated.View>
          </Animated.View>
          {ready ? (
            <Animated.View style={[styles.drawer, {width}, beside]} pointerEvents={open ? 'auto' : 'none'} {...hidden(!open)}>
              <Accounts />
            </Animated.View>
          ) : null}
        </View>
      </SideSwipe>
    </GestureHandlerRootView>
  );
}

/**
 * The wallets, in the drawer. On top the one in front, which Home is of: a tap opens its details, the button beside it shows its
 * address as a QR code (AccountQr). Under it the others: the seed phrases, then each imported key, multisig and watched address. Tapping
 * one puts it in front. A ⋯ opens its details, the one place its name and picture are changed (AccountDetailScreen). Held, a row is
 * moved to another place. Last, always in sight, a new one (AddAccountSheet) and Settings, the whole app's.
 */
const Accounts = memo(function Accounts() {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const vaults = useVaults((s) => s.vaults);
  const front = useGroup();
  const nameOf = useGroupName();
  usePhrasesVersion();

  const details = (id: string) => {
    closeThen(() => navigationRef.isReady() && navigationRef.navigate('AccountDetail', {id}));
  };

  const settings = () => {
    closeThen(() => navigationRef.isReady() && navigationRef.navigate('Settings'));
  };
  // The sheet comes up over the drawer, which goes once something is chosen on it.
  const [adding, setAdding] = useState(false);

  const its = walletsOf(front, vaults);
  const others = everyWallet(
    vaults,
    useWalletOrder((s) => s.order),
  ).filter((id) => id !== front);
  const row = (id: string) => {
    const wallets = walletsOf(id, vaults);
    const count = wallets.length;
    const name = nameOf(id);
    return (
      <Pressable
        style={({pressed}) => [styles.row, styles.wallet, pressed && styles.pressed]}
        onPress={() => {
          // One with every wallet hidden has nothing to put in front.
          if (!count) return details(id);
          closeThen(() => pickGroup(id));
        }}
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${t('mobile.phrases.wallets_count', {count})}`}>
        <PhraseAvatar group={id} size={40} />
        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          {/* Only one goes without saying. */}
          {count === 1 ? null : <WalletStack wallets={wallets} on={c.card} />}
        </View>
        <Pressable
          onPress={() => details(id)}
          // Not towards the name: a tap there chooses the wallet.
          hitSlop={{top: 14, bottom: 14, left: 0, right: 16}}
          style={({pressed}) => [styles.round, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`${t('mobile.phrases.details')}: ${name}`}>
          <MoreIcon color={c.text} />
        </Pressable>
      </Pressable>
    );
  };

  return (
    <View style={[styles.all, {paddingTop: insets.top + 8, paddingBottom: insets.bottom + 8}]} accessibilityViewIsModal>
      <View style={[styles.head, styles.under]}>
        <Pressable
          onPress={() => details(front)}
          style={({pressed}) => [styles.front, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`${t('mobile.phrases.details')}: ${nameOf(front)}`}
          accessibilityState={{selected: true}}>
          <PhraseAvatar group={front} size={56} />
          <View style={styles.text}>
            <Text style={styles.title} numberOfLines={1}>
              {nameOf(front)}
            </Text>
            {its.length === 1 ? null : <WalletStack wallets={its} on={c.card} />}
          </View>
        </Pressable>
        <AccountQr key={front} />
      </View>
      <ScrollView style={styles.all} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
        {/* Not from the ⋯: held or not, that is the way to the details. */}
        <DragList ids={others} render={row} onOrder={keepOrder} look={{radius: 16, inset: 8, rest: c.card, up: c.elevated, end: 52}} />
      </ScrollView>
      <View style={styles.divider}>
        <Pressable style={({pressed}) => [styles.row, styles.foot, pressed && styles.pressed]} onPress={() => setAdding(true)} accessibilityRole="button">
          <View style={styles.round}>
            <Svg width={22} height={22} viewBox="0 0 24 24">
              <Path d="M12 5v14M5 12h14" stroke={c.text} strokeWidth={2} strokeLinecap="round" fill="none" />
            </Svg>
          </View>
          <Text style={[styles.name, styles.text]}>{t('mobile.account.add_account')}</Text>
        </Pressable>
        <Pressable style={({pressed}) => [styles.row, styles.foot, pressed && styles.pressed]} onPress={settings} accessibilityRole="button">
          <View style={styles.round}>
            <TabIcon name="Settings" color={c.text} size={22} />
          </View>
          <Text style={[styles.name, styles.text]}>{t('vault.settings')}</Text>
        </Pressable>
      </View>
      <AddAccountSheet visible={adding} onClose={() => setAdding(false)} onLeave={close} />
    </View>
  );
});

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    all: {flex: 1},
    frame: {flex: 1, overflow: 'hidden', backgroundColor: c.bg},
    // What is left of the page in sight: a tap on it is a way back, not a tap on the page.
    rest: {backgroundColor: c.overlay},
    drawer: {position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: c.card},
    head: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 104, paddingHorizontal: 16, paddingVertical: 16},
    front: {flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14},
    title: {color: c.text, fontSize: 20, fontWeight: '700'},
    row: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingVertical: 12, paddingHorizontal: 16},
    // In from the drawer's sides, for the round corners in hand; what is in it stays in line with the header.
    wallet: {paddingHorizontal: 8, borderRadius: 16},
    // The list between two lines, the wallet in front over it and what is not a wallet under it: a little plainer than the app's own thin ones.
    under: {borderBottomWidth: 1, borderBottomColor: `${c.subtext}40`},
    // Its first icon as far from the line as the picture over the list is from the other one.
    divider: {paddingTop: 16, borderTopWidth: 1, borderTopColor: `${c.subtext}40`},
    foot: {minHeight: 56, paddingVertical: 8},
    // Behind each icon, as behind the QR code's (AccountQr); as wide as a wallet's picture, so the names are in line.
    round: {width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg},
    list: {paddingVertical: 8},
    text: {flex: 1, gap: 4},
    name: {color: c.text, fontSize: 16, fontWeight: '600'},
    pressed: {opacity: 0.6},
  });

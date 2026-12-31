import React, {memo, useCallback, useEffect, useLayoutEffect, useState} from 'react';
import {useFocusEffect, useNavigation, usePreventRemove} from '@react-navigation/native';
import {BackHandler, Dimensions, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
import Animated, {Easing, makeMutable, runOnJS, useAnimatedStyle, withTiming} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Svg, {Path} from 'react-native-svg';
import {create} from 'zustand';
import {AccountQr} from '@/components/AccountQr';
import {DragList} from '@/components/DragList';
import {SideSwipe, type SideDrag} from '@/components/SideSwipe';
import {PhraseAvatar, useGroupName} from '@/components/PhraseAvatar';
import {TabIcon} from '@/components/TabIcon';
import {heldBy, WalletTotal} from '@/components/WalletTotal';
import type {Network} from '@/core/chain';
import {useNetwork} from '@/core/network-store';
import {useAllNetworks, useShowsAll} from '@/core/network-view';
import {readHeld} from '@/vault/all-holdings';
import {MoreIcon} from '@/components/TradeMenu';
import {navigationRef, onHome} from '@/core/open-link';
import {keepListsOf} from '@/core/favorites-store';
import {useHomeWaits} from '@/core/home-view';
import {accountWidgets, keepWidgetsOf, useHomeOne} from '@/core/home-widgets';
import {keepNamesOf} from '@/core/user-names';
import {keepPicturesOf} from '@/core/user-pictures';
import {eachWallet, useVaults, walletKeyOf} from '@/core/vault-store';
import {groupOf, otherUsers, ownGroupOf, pickGroup, useGroup, walletsOf} from '@/core/wallet-groups';
import {inOrder, keepOrderOf, useWalletOrder} from '@/core/wallet-order';
import {listPhrases, usePhrasesVersion} from '@/wallet/keyring';
import {useT} from '@/i18n';
import {useColors, useIsDark, useStyles, type Colors} from '@/theme';

/** Whether the drawer is out, or on its way there. `ready`: its list is there, off the screen, from soon after Home is. */
const useDrawer = create<{open: boolean; ready: boolean}>(() => ({open: false, ready: false}));
const keepOrder = (ids: string[]) => useWalletOrder.getState().set(ids);
/** How far out it is, 0 to 1. Only ever moved on the screen's own thread, by the finger or {slide}. */
const shown = makeMutable(0);
const drawerWidth = () => Math.min(330, Dimensions.get('window').width * 0.84);
/** Home is drawn first; then the drawer's list, before it is asked for. */
const READY_MS = 800;
const getReady = () => {
  if (!useDrawer.getState().ready) useDrawer.setState({ready: true});
};

/** Takes the page the drawer was opened over away, once it covers it ({useBackToDrawer}). */
let under: (() => void) | null = null;

const arrived = (open: boolean) => {
  // Turned back on its way: the slide that took over says when.
  if (open !== useDrawer.getState().open) return;
  loaded();
  if (!open) return;
  tidy();
  under?.();
};
/** Home, until now only loading ({Accounts} `choose`), is drawn: nothing is moving any more. */
const loaded = () => useHomeWaits.setState({on: false});
/** At the latest, whatever became of the drawer. */
const WAITS_MS = 1_500;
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
/** Two frames: what was just drawn is on the screen. */
const onceDrawn = (go: () => void) => requestAnimationFrame(() => requestAnimationFrame(go));

// Chosen on a page over it: at once, as that page still hides it.
onHome(() => {
  loaded();
  shown.value = 0;
  headed(false);
});

/**
 * Android, where nothing of the app's own pages can be drawn over the drawer.
 *
 * A page the drawer opened, which goes back to it and never by Home: it is drawn beside the drawer, which then slides away from it; and
 * back, by its button or the system's, brings the drawer out over it, and the page
 * goes once that is there. Leaving for elsewhere, as Home with a wallet chosen, is left alone.
 */
export function useBackToDrawer(on: boolean): void {
  const nav = useNavigation();
  const [going, setGoing] = useState(false);
  // Not moved itself, as it comes nor as it goes.
  const [still, setStill] = useState(true);
  usePreventRemove(on && !going, ({data: {action}}) => {
    if (action.type === 'GO_BACK' || action.type === 'POP') openAccounts();
    else nav.dispatch(action);
  });
  useLayoutEffect(() => {
    if (on) nav.setOptions({gestureEnabled: false, animation: still || going ? 'none' : 'default'});
  }, [nav, on, still, going]);
  useEffect(() => {
    if (!on) return;
    // Drawn first: the drawer would stutter over a page still being made.
    const drawn = requestAnimationFrame(() => requestAnimationFrame(close));
    const settled = setTimeout(() => setStill(false), 600);
    return () => {
      cancelAnimationFrame(drawn);
      clearTimeout(settled);
    };
  }, [on]);
  useFocusEffect(
    useCallback(() => {
      if (!on) return;
      under = () => setGoing(true);
      return () => {
        under = null;
      };
    }, [on]),
  );
  useEffect(() => {
    if (!going) return;
    // Once the options above are the screen's.
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => nav.goBack()));
    return () => cancelAnimationFrame(frame);
  }, [going, nav]);
}

/** What was kept for accounts no longer on the phone goes; one moved into another keeps its own, to go back to. */
function tidy() {
  const all = useVaults.getState().vaults;
  const ids = [...listPhrases().map((p) => p.id), ...all.flatMap((v) => [groupOf(v, all), ownGroupOf(v, all)])];
  keepPicturesOf(ids);
  keepNamesOf(ids);
  keepWidgetsOf([...ids, ...all.map((v) => accountWidgets(walletKeyOf(v.index, all)))]);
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
      shown.value = 0;
      loaded();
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
 * The wallets, in the drawer. On top the one in front, which Home is of: a tap goes back to it, the button beside it shows its
 * address as a QR code (AccountQr). Under it every wallet: the seed phrases, then each imported key, multisig and watched address. The one in front has its
 * row tinted; tapping another puts it in front. A ⋯ opens its details, the one place its name and picture are changed (AccountDetailScreen). Held, a row is
 * moved to another place. Last, always in sight, a new one (AddWalletScreen) and Settings, the whole app's.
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
    // Over the drawer, which stays out.
    if (navigationRef.isReady()) navigationRef.navigate('Over', {screen: 'AccountDetail', params: {id}});
  };

  const settings = () => {
    if (navigationRef.isReady()) navigationRef.navigate('Over', {screen: 'Settings'});
  };
  const add = () => {
    if (navigationRef.isReady()) navigationRef.navigate('Over', {screen: 'AddWallet'});
  };

  // What each wallet holds, once the drawer is out: read as it comes, it would hold it up.
  const open = useDrawer((s) => s.open);
  const every = useAllNetworks();
  const inFront = useNetwork((s) => s.network);
  const at = (useShowsAll() ? every : [inFront]).join(',');
  useEffect(() => {
    if (!open) return;
    const soon = setTimeout(() => {
      readHeld(heldBy(eachWallet(vaults).filter((v) => !v.hidden), vaults), at.split(',') as Network[]);
      // Loaded ahead, so the first tap on a ⋯, the QR code, Settings or Add wallet does not wait for them.
      require('@/screens/AccountDetailScreen');
      require('@/screens/ChooseAccountScreen');
      require('@/screens/SettingsScreen');
      require('@/screens/AddWalletScreen');
    }, 400);
    return () => clearTimeout(soon);
  }, [open, vaults, at]);

  // The one tapped has its tint at once, and Home is only loading, light to draw as the drawer slides away from it; what it holds is
  // drawn once that has gone. Always all its accounts: the total beside its name here is theirs.
  const [tapped, setTapped] = useState<string | null>(null);
  const choose = (id: string) => {
    if (tapped) return;
    if (id === front && !useHomeOne.getState().of.includes(id)) return close();
    setTapped(id);
    useHomeWaits.setState({on: true});
    setTimeout(loaded, WAITS_MS);
    onceDrawn(() => {
      useHomeOne.getState().set(id, false);
      pickGroup(id);
      onceDrawn(() => {
        close();
        setTapped(null);
      });
    });
  };

  // The accent's tint as it is over the drawer's own colour.
  const chosen = useIsDark() ? '#192F46' : '#E2F0FF';
  const accounts = inOrder([...listPhrases().map((p) => p.id), ...otherUsers(vaults)], useWalletOrder((s) => s.order));
  const row = (id: string) => {
    const count = walletsOf(id, vaults).length;
    const name = nameOf(id);
    const on = id === (tapped ?? front);
    return (
      <Pressable
        style={({pressed}) => [styles.row, styles.wallet, on && {backgroundColor: chosen}, pressed && styles.pressed]}
        onPress={() => {
          // One with every wallet hidden has nothing to put in front.
          if (!count) return details(id);
          choose(id);
        }}
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${t('mobile.phrases.wallets_count', {count})}`}
        accessibilityState={{selected: on}}
        // The ⋯ is inside the row, which a screen reader takes as one.
        accessibilityActions={[{name: 'details', label: t('mobile.phrases.details')}]}
        onAccessibilityAction={(e) => e.nativeEvent.actionName === 'details' && details(id)}>
        <PhraseAvatar group={id} size={40} />
        <View style={styles.text}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          <WalletTotal group={id} style={styles.total} />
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
          onPress={close}
          style={({pressed}) => [styles.front, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={nameOf(front)}
          accessibilityState={{selected: true}}>
          <PhraseAvatar group={front} size={56} />
          <View style={styles.text}>
            <Text style={styles.title} numberOfLines={1}>
              {nameOf(front)}
            </Text>
            <WalletTotal group={front} style={styles.total} />
          </View>
        </Pressable>
        <AccountQr key={front} />
      </View>
      <ScrollView style={styles.all} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
        {/* Not from the ⋯: held or not, that is the way to the details. */}
        <DragList ids={accounts} render={row} onOrder={keepOrder} look={{radius: 16, inset: 8, rest: c.card, up: c.elevated, end: 52}} />
      </ScrollView>
      <View style={styles.divider}>
        <Pressable style={({pressed}) => [styles.row, styles.foot, pressed && styles.pressed]} onPress={add} accessibilityRole="button">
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
    // As the header and the foot have from their lines.
    list: {paddingVertical: 16},
    text: {flex: 1, gap: 4},
    total: {color: c.subtext, fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums']},
    name: {color: c.text, fontSize: 16, fontWeight: '600'},
    pressed: {opacity: 0.6},
  });

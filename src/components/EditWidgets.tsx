import React, {useState} from 'react';
import {Pressable, StyleSheet, Switch, Text, View} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import Svg, {Path} from 'react-native-svg';
import {SHEET_CARD_RADIUS} from '@/components/SheetCard';
import type {RootStackParamList} from '@/App';
import {ChooseList} from '@/components/ChooseList';
import {FormSheet} from '@/components/FormSheet';
import {ChooseActions} from '@/components/QuickActions';
import {ChooseWallets, type WalletSum} from '@/components/HomeWidgets';
import {Sheet} from '@/components/Sheet';
import {SettingsIcon, type SettingsIconName} from '@/components/SettingsIcon';
import {DAYS, HOME_WIDGETS, ROWS, useHomeWidgets, useWidgetOptions, widgetOptions, widgetSections, withWidget, type HomeWidget, type ListWidget} from '@/core/home-widgets';
import {backIn} from '@/core/wallet-order';
import {useWidgetsOf} from '@/core/widgets-of';
import {isAssetsList, unnamedListLabel, useWatchLists, watchListLabel, type WatchList} from '@/core/favorites-store';
import {useT} from '@/i18n';
import {useColors, useSheetStyles, useStyles, type Colors} from '@/theme';

/** How long the sheets take to leave, before the page one leads to is pushed. */
const LEAVE_MS = 350;

const ICON: Record<HomeWidget, SettingsIconName> = {wallets: 'wallet', actions: 'actions', assets: 'assets', watchlist: 'rate', activity: 'activity'};

/**
 * Last on Home: Edit widgets, a sheet over nearly the whole page. On top, what Home shows of what it is of, `group` (core/home-view `id`: one account's own, or All accounts'), in its
 * order: its widgets, the wallets one of them, taken off by the minus, moved by its handle (or a long press); Quick actions, always there, are a section of their own over them, its options behind the gear. Under them, what can be added. Each change
 * is kept as it is made.
 */
export function EditWidgets({group, wallets}: {group: string; wallets: WalletSum[]}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const [open, setOpen] = useState(false);
  // Whose options, apart from their being open: the sheet still says it on the way out.
  const [of, setOf] = useState<ListWidget>('assets');
  const [options, setOptions] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [acting, setActing] = useState(false);
  const [watching, setWatching] = useState(false);
  return (
    <>
      <Pressable onPress={() => setOpen(true)} style={({pressed}) => [styles.edit, pressed && styles.pressed]} accessibilityRole="button">
        {/* lucide SlidersHorizontal. */}
        <Svg width={18} height={18} viewBox="0 0 24 24">
          <Path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4" stroke={c.accent} strokeWidth={2.2} strokeLinecap="round" fill="none" />
        </Svg>
        <Text style={styles.editText}>{t('mobile.widgets.edit')}</Text>
      </Pressable>
      <FormSheet
        visible={open}
        title={t('mobile.widgets.edit')}
        onClose={() => setOpen(false)}
        overlay={
          <>
            <Options group={group} widget={of} visible={options} onClose={() => setOptions(false)} />
            <WatchOptions group={group} visible={watching} onClose={() => setWatching(false)} onLeave={() => setOpen(false)} />
            <ChooseActions group={group} visible={acting} onClose={() => setActing(false)} />
            <ChooseWallets group={group} wallets={wallets} visible={choosing} onClose={() => setChoosing(false)} />
          </>
        }>
        <Lists
          group={group}
          lone={wallets.length < 2}
          onSettings={(w) => {
            if (w === 'actions') return setActing(true);
            if (w === 'wallets') return setChoosing(true);
            if (w === 'watchlist') return setWatching(true);
            setOf(w);
            setOptions(true);
          }}
        />
      </FormSheet>
    </>
  );
}

/** `lone`: Home is of one account, so none to list on a card of them; one kept from when there were more stays where it was. */
function Lists({group, lone, onSettings}: {group: string; lone: boolean; onSettings: (w: HomeWidget) => void}) {
  const {t} = useT();
  const kept = useWidgetsOf(group);
  const off = (w: HomeWidget) => lone && w === 'wallets';
  const on = kept.filter((w) => !off(w));
  const set = useHomeWidgets((s) => s.set);
  // What one is for is only said where it is offered.
  const item = (w: HomeWidget, offered: boolean) => ({
    key: w,
    name: t(`mobile.widgets.${w}`),
    sub: offered ? t(lone && w === 'activity' ? 'mobile.widgets.activity_sub_one' : `mobile.widgets.${w}_sub`) : undefined,
    icon: <SettingsIcon name={ICON[w]} size={34} />,
    onSettings: offered ? undefined : () => onSettings(w),
  });
  return (
    <ChooseList
      shown={widgetSections(on).map(([w, second]) => ({...item(w, false), pinned: w === 'actions', and: second && item(second, false)}))}
      rest={HOME_WIDGETS.filter((w) => !on.includes(w) && !off(w)).map((w) => item(w, true))}
      note={t('mobile.widgets.edit_note')}
      more={t('mobile.widgets.more')}
      noMore={t('mobile.widgets.no_more')}
      onAdd={(w) => set(group, withWidget(kept, w as HomeWidget))}
      onChange={(ws) => set(group, backIn(ws, kept.filter((w) => off(w) || ws.includes(w))) as HomeWidget[])}
    />
  );
}

/** The Watch list's: its lists in their order, a list's gear opening its page, and how much of one is shown. `onLeave`: the sheet under it goes too. */
function WatchOptions({group, visible, onClose, onLeave}: {group: string; visible: boolean; onClose: () => void; onLeave: () => void}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const sheetStyles = useSheetStyles(makeStyles);
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const watch = useWatchLists();
  const lists = watch.lists.filter((l) => !isAssetsList(l.id));
  const labelOf = (l: WatchList) => watchListLabel(l, unnamedListLabel(watch.lists, l, t));
  const {rows} = widgetOptions(useWidgetOptions((s) => s.of[group]), 'watchlist');
  const set = useWidgetOptions((s) => s.set);
  return (
    <FormSheet visible={visible} title={t('mobile.widgets.settings_of', {name: t('mobile.widgets.watchlist')})} onClose={onClose}>
      <ChooseList
        note={lists.length > 1 ? t('mobile.widgets.order_lists') : undefined}
        shown={lists.map((l) => ({
          key: l.id,
          name: labelOf(l),
          onSettings: () => {
            onClose();
            onLeave();
            setTimeout(() => {
              if (l.id !== watch.activeId) watch.select(l.id);
              nav.navigate('Watchlist');
            }, LEAVE_MS);
          },
        }))}
        rest={[]}
        last={
          <View style={sheetStyles.group}>
            <Picks label={t('mobile.widgets.rows')} of={ROWS.watchlist} value={rows} onPick={(n) => set(group, 'watchlist', {rows: n})} />
          </View>
        }
        onChange={(to) => watch.arrange(to, Object.fromEntries(lists.map((l) => [l.id, labelOf(l)])))}
      />
    </FormSheet>
  );
}

/** One widget's own options, over the sheet. */
function Options({group, widget, visible, onClose}: {group: string; widget: ListWidget; visible: boolean; onClose: () => void}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  const sheetStyles = useSheetStyles(makeStyles);
  const {rows, hideSmall, days} = widgetOptions(useWidgetOptions((s) => s.of[group]), widget);
  const set = useWidgetOptions((s) => s.set);
  return (
    <Sheet visible={visible} title={t('mobile.widgets.settings_of', {name: t(`mobile.widgets.${widget}`)})} onClose={onClose}>
      <View style={sheetStyles.group}>
        {widget === 'activity' ? (
          <Picks label={t('mobile.widgets.days')} of={DAYS} value={days} onPick={(n) => set(group, widget, {days: n})} />
        ) : null}
        <Picks label={t(widget === 'assets' ? 'mobile.widgets.top_assets' : 'mobile.widgets.rows')} of={ROWS[widget]} value={rows} onPick={(n) => set(group, widget, {rows: n})} line={widget === 'activity'} />
        {widget === 'assets' ? (
          <View style={[sheetStyles.row, sheetStyles.line]}>
            <Text style={sheetStyles.label}>{t('mobile.widgets.hide_small')}</Text>
            <Switch style={sheetStyles.toggle} value={hideSmall} onValueChange={(v) => set(group, widget, {hideSmall: v})} accessibilityLabel={t('mobile.widgets.hide_small')} />
          </View>
        ) : null}
      </View>
    </Sheet>
  );
}

/** One of a few numbers; 0 reads "All". */
function Picks({label, of, value, onPick, line = false}: {label: string; of: number[]; value: number; onPick: (n: number) => void; line?: boolean}) {
  const {t} = useT();
  const styles = useStyles(makeStyles);
  return (
    <View style={[styles.row, line && styles.line]}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.picks}>
        {of.map((n) => {
          const picked = n === value;
          return (
            <Pressable key={n} onPress={() => onPick(n)} style={[styles.pick, picked && styles.picked]} accessibilityRole="button" accessibilityLabel={`${label}: ${n || t('mobile.widgets.all')}`} accessibilityState={{selected: picked}}>
              <Text style={[styles.pickText, picked && styles.pickedText]}>{n || t('mobile.widgets.all')}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    edit: {alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 46, paddingVertical: 10, paddingHorizontal: 22, marginTop: 8, borderRadius: 23, backgroundColor: c.card},
    editText: {color: c.text, fontSize: 15, fontWeight: '600'},
    group: {backgroundColor: c.card, borderRadius: SHEET_CARD_RADIUS, paddingHorizontal: 16},
    row: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 56, paddingVertical: 10},
    line: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border},
    label: {color: c.text, fontSize: 16, fontWeight: '500', flexShrink: 1},
    // It is drawn wider than it says it is.
    toggle: {marginRight: 12},
    picks: {flexDirection: 'row', gap: 6},
    pick: {minWidth: 44, height: 36, paddingHorizontal: 12, borderRadius: 18, alignItems: 'center', justifyContent: 'center'},
    picked: {backgroundColor: c.accent},
    pickText: {color: c.subtext, fontSize: 15, fontWeight: '600'},
    pickedText: {color: '#fff'},
    pressed: {opacity: 0.6},
  });

import React, {useContext, useRef} from 'react';
import {Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {PAGE_CARD_RADIUS} from '@/components/SheetCard';
import {SheetHeld} from '@/components/useSheetAnim';
import {Sheet} from '@/components/Sheet';
import {rowInView} from '@/core/find-account';
import Svg, {Path} from 'react-native-svg';
import {TokenIcon} from '@/components/TokenIcon';
import {displaySymbol} from '@/core/format';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

export type PickerAsset = {symbol: string; name?: string; tokenName?: string};
export type PickerItem = {
  key: string;
  label: string;
  sub?: string;
  icon?: React.ReactNode;
  /** A figure for the right-hand end of the row — what the vault holds of it, where that is known. */
  value?: string;
  /**
   * A row that is there to be READ, not chosen.
   *
   * Some lists have to account for a balance the user cannot spend here — the float held back for
   * network fees, say. Leaving it out made the amounts in the sheet disagree with the one the form
   * would accept; making it selectable offered a source that funds nothing.
   */
  disabled?: boolean;
  /** Throws something away: its label in red. */
  danger?: boolean;
  /** Beside the label: a multisig's "2/3". */
  after?: React.ReactNode;
};

/**
 * A bottom sheet listing assets with their icons, replacing the plain-text iOS action sheet. Tapping
 * a row selects it and closes; the backdrop or the ✕ dismisses. `selected` gets a check mark.
 */
export function AssetPicker({
  visible,
  title,
  assets,
  selected,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title: string;
  assets: PickerAsset[];
  selected?: string;
  onSelect: (symbol: string) => void;
  onClose: () => void;
}) {
  const {company} = useT();
  return (
    <PickerSheet
      visible={visible}
      title={title}
      items={assets.map((a) => ({key: a.symbol, label: displaySymbol(a.symbol), sub: a.name ?? company(a.symbol, a.tokenName), icon: <TokenIcon symbol={a.symbol} size={30} />}))}
      selected={selected}
      onSelect={onSelect}
      onClose={onClose}
    />
  );
}

/** The sheet itself: any list of icon + label rows with one checked. The network switcher shares it. */
export function PickerSheet({
  visible,
  title,
  items,
  more,
  tall,
  selected,
  onSelect,
  onClose,
  onClosed,
}: {
  visible: boolean;
  title: string;
  items: PickerItem[];
  /** A second section under them; its keys are told apart from the first's. */
  more?: PickerItem[];
  /** Up to the top, for a long list (see {Sheet}). */
  tall?: boolean;
  selected?: string;
  onSelect: (key: string) => void;
  onClose: () => void;
  /** Once it is off the screen (see {Sheet}). */
  onClosed?: () => void;
}) {
  const styles = useStyles(makeStyles);
  const choose = (key: string) => {
    onSelect(key);
    onClose();
  };
  return (
    <Sheet visible={visible} title={title} tall={tall} onClose={onClose} onClosed={onClosed}>
      <RowsScroll at={-1} count={items.length}>
        <PickerList items={items} selected={selected} onSelect={choose} />
        {more?.length ? (
          <View style={styles.second}>
            <PickerList items={more} selected={selected} onSelect={choose} />
          </View>
        ) : null}
      </RowsScroll>
    </Sheet>
  );
}

/** A list in what room there is, opened with row `at` of its `count` in sight; from the top with -1. In a sheet, a swipe down closes that only from the list's top (see {SheetHeld}). */
export function RowsScroll({at, count, bottom, children}: {at: number; count: number; bottom?: number; children: React.ReactNode}) {
  const styles = useStyles(makeStyles);
  const list = useRef<ScrollView>(null);
  const size = useRef({view: 0, content: 0, done: at < 0});
  const held = useContext(SheetHeld);
  const down = useRef(0);
  const hold = (on: boolean) => {
    if (held) held.current = on;
  };
  const place = (of: {view?: number; content?: number}) => {
    const s = Object.assign(size.current, of);
    if (s.done || !s.view || !s.content) return;
    s.done = true;
    const y = rowInView(at, count, s.content - (bottom ?? 0), s.view - (bottom ?? 0));
    if (y > 0) list.current?.scrollTo({y, animated: false});
  };
  return (
    <ScrollView
      ref={list}
      scrollEventThrottle={16}
      onScroll={(e) => {
        down.current = e.nativeEvent.contentOffset.y;
      }}
      onTouchStart={() => hold(down.current > 1)}
      onTouchEnd={() => hold(false)}
      onTouchCancel={() => hold(false)}
      showsVerticalScrollIndicator={false}
      style={styles.listWrap}
      contentContainerStyle={bottom ? {paddingBottom: bottom} : undefined}
      bounces={false}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      onLayout={(e) => place({view: e.nativeEvent.layout.height})}
      onContentSizeChange={(_w, h) => place({content: h})}>
      {children}
    </ScrollView>
  );
}

/**
 * The rows on their own, without a sheet around them.
 *
 * A sheet that asks ONE question is a PickerSheet and closes on the answer. A sheet that asks two
 * — a filter, say — is two of these stacked under their own headings, staying open until the user
 * says they are done. Both draw the same card, the same 56pt rows and the same accent tick,
 * because the second kind was otherwise going to be a second copy of them.
 */
export function PickerList({
  items,
  selected,
  onSelect,
  apart,
}: {
  items: PickerItem[];
  /** Each in a card of its own, as the accounts are on their wallet's page. */
  apart?: boolean;
  selected?: string;
  onSelect: (key: string) => void;
}) {
  const c = useColors();
  const styles = useStyles(makeStyles);
  // In a sheet too, as round as the cards of the page under it.
  const borderRadius = PAGE_CARD_RADIUS;
  return (
    <View style={apart ? styles.apart : [styles.list, {borderRadius}]}>
      {items.map((it, i) => {
        const on = it.key === selected && !it.disabled;
        return (
          <Pressable
            key={it.key}
            disabled={it.disabled}
            onPress={() => onSelect(it.key)}
            style={({pressed}) => [styles.row, ...(apart ? [styles.card, {borderRadius}] : [i === 0 && styles.rowFirst, i === items.length - 1 && styles.rowLast]), pressed && styles.rowPressed]}>
            {/* Dimmed as a whole, icon included: it is the one row here that is not an answer. */}
            <View style={it.disabled ? styles.inert : undefined}>{it.icon ?? null}</View>
            <View style={styles.rowText}>
              <View style={styles.named}>
                <Text style={[styles.sym, it.danger && {color: c.danger}, it.disabled && styles.inertText]}>{it.label}</Text>
                {it.after ?? null}
              </View>
              {it.sub ? <Text style={styles.name}>{it.sub}</Text> : null}
            </View>
            {it.value ? <Text style={[styles.val, it.disabled && styles.inertText]}>{it.value}</Text> : null}
            {on ? <Tick /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** A row, by the icon in it. */
const ROW = 56;

/** On the one chosen. */
export function Tick() {
  const c = useColors();
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24">
      <Path d="M20 6 9 17l-5-5" stroke={c.accent} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    </Svg>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    // The sheet is a fixed height now, so the list takes whatever is left under the title.
    listWrap: {flex: 1},
    second: {marginTop: 16},
    list: {backgroundColor: c.card, paddingHorizontal: 16},
    apart: {gap: 12},
    card: {backgroundColor: c.card, borderTopWidth: 0, paddingHorizontal: 16, minHeight: 64},
    row: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: ROW, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border},
    rowFirst: {borderTopWidth: 0, paddingTop: 16},
    rowLast: {paddingBottom: 16},
    rowPressed: {opacity: 0.6},
    inert: {opacity: 0.45},
    inertText: {color: c.subtext},
    rowText: {flex: 1},
    named: {flexDirection: 'row', alignItems: 'center', gap: 6},
    sym: {flexShrink: 1, color: c.text, fontSize: 16, fontWeight: '600'},
    name: {color: c.subtext, fontSize: 12, marginTop: 1},
    // Tabular, so a column of balances lines up on the decimal point.
    val: {color: c.text, fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums']},
  });

import React, {useState} from 'react';
import {Animated, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import Svg, {Circle, Path} from 'react-native-svg';
import {SHEET_CARD_RADIUS} from '@/components/SheetCard';
import {FORM_SHEET_BODY} from '@/components/FormSheet';
import {TabIcon} from '@/components/TabIcon';
import {useReorder} from '@/components/useReorder';
import {useT} from '@/i18n';
import {useColors, useStyles, type Colors} from '@/theme';

/**
 * A touch on a row is the row's from its start. Left to the sheet's own ground (a Pressable around all of this), its
 * moves would be offered only to what is above that, never to the row: it was lifted and did not follow the finger.
 */
const own = () => true;

export type Choice = {key: string; name: string; sub?: string; icon?: React.ReactNode; /** Its own options: a gear after its name. */ onSettings?: () => void; /** A section of its own over the note and the rest: neither moved nor taken off. */ pinned?: boolean; /** A second one in the same place: under it, and moved with it. */ and?: Choice};

/**
 * What is shown, one list in its order, and under it what can be added, each on its own: for a bare FormSheet (Edit widgets, and the wallets
 * of the Wallets widget). Taken off by the minus, added by the plus, moved by its handle or a long press. Each
 * change is told at once.
 */
export function ChooseList({
  shown,
  rest,
  more,
  noMore,
  least = 0,
  most = Infinity,
  note,
  last,
  onAdd,
  onChange,
}: {
  shown: Choice[];
  rest: Choice[];
  /** Over what can be added; a gap without it. */
  more?: string;
  /** In place of `more` once there is nothing left to add. */
  noMore?: string;
  least?: number;
  most?: number;
  /** What to do here, in a sentence over both. */
  note?: string;
  /** Under it all. */
  last?: React.ReactNode;
  /** None where there is only an order to change: nothing is added or taken off. */
  onAdd?: (key: string) => void;
  /** The ones shown, by key, after one is taken off or moved. */
  onChange: (keys: string[]) => void;
}) {
  const {t} = useT();
  const c = useColors();
  const styles = useStyles(makeStyles);
  const [dragging, setDragging] = useState(false);
  // Scrolls only where it does not fit: otherwise a pull anywhere on it closes the sheet.
  const [room, setRoom] = useState(0);
  const [tall, setTall] = useState(0);
  const pinned = shown.filter((x) => x.pinned);
  const free = shown.filter((x) => !x.pinned);
  const drag = useReorder({items: free, enabled: free.length > 1, onReorder: (next) => onChange(keys([...pinned, ...next])), onDragging: setDragging});
  const keys = (of: Choice[]) => of.flatMap((x) => (x.and ? [x.key, x.and.key] : [x.key]));
  const noRoom = shown.length >= most;

  const gear = (x: Choice) => (
    <Pressable onPress={x.onSettings} hitSlop={12} style={({pressed}) => pressed && styles.pressed} accessibilityRole="button" accessibilityLabel={`${t('mobile.widgets.options')}: ${x.name}`}>
      <TabIcon name="Settings" color={c.subtext} size={20} />
    </Pressable>
  );
  const about = (x: Choice) => (
    <View style={styles.about} onStartShouldSetResponder={own}>
      {x.icon}
      <View style={styles.text}>
        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>
            {x.name}
          </Text>
          {x.onSettings ? gear(x) : null}
        </View>
        {x.sub ? <Text style={styles.sub}>{x.sub}</Text> : null}
      </View>
    </View>
  );
  const sign = (x: Choice, add: boolean) => {
    const off = add ? noRoom : shown.length <= least;
    return (
      <Pressable
        onPress={() => (add ? onAdd?.(x.key) : onChange(keys(shown).filter((y) => y !== x.key)))}
        disabled={off}
        hitSlop={12}
        style={({pressed}) => [off && styles.off, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityState={{disabled: off}}
        accessibilityLabel={`${t(add ? 'mobile.widgets.add' : 'mobile.widgets.remove')}: ${x.name}`}>
        <Svg width={24} height={24} viewBox="0 0 24 24">
          <Circle cx={12} cy={12} r={11} fill={add ? c.success : c.danger} />
          <Path d={add ? 'M12 7v10M7 12h10' : 'M7 12h10'} stroke="#fff" strokeWidth={2.2} strokeLinecap="round" />
        </Svg>
      </Pressable>
    );
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      bounces={false}
      scrollEnabled={!dragging && tall > room + 1}
      onLayout={(e) => setRoom(e.nativeEvent.layout.height)}
      onContentSizeChange={(_, h) => setTall(h)}
      contentContainerStyle={styles.body}>
      {pinned.map((x) => (
        <View key={x.key} style={[styles.group, styles.row]}>
          {about(x)}
        </View>
      ))}
      {note ? <Text style={styles.note}>{note}</Text> : null}
      {free.length ? (
        <View style={styles.group}>
          {free.map((x, i) => {
            const props = drag.rowProps(i);
            return (
              <Animated.View key={x.key} {...props} style={[styles.row, i > 0 && styles.divider, drag.from === i && styles.lifted, props.style]}>
                <View style={styles.lines}>
                  {[x, ...(x.and ? [x.and] : [])].map((y) => (
                    <View key={y.key} style={styles.oneLine}>
                      {onAdd ? sign(y, false) : null}
                      {about(y)}
                    </View>
                  ))}
                </View>
                {free.length > 1 ? (
                  <View style={styles.handle} onStartShouldSetResponder={own} onTouchStart={() => drag.grab(i)}>
                    <Svg width={22} height={22} viewBox="0 0 24 24">
                      <Path d="M4 8h16M4 12h16M4 16h16" stroke={c.subtext} strokeWidth={2} strokeLinecap="round" />
                    </Svg>
                  </View>
                ) : null}
              </Animated.View>
            );
          })}
        </View>
      ) : null}
      {rest.length ? (
        <>
          {more ? <Text style={[styles.note, styles.second]}>{more}</Text> : <View style={styles.apart} />}
          {rest.map((x) => (
            <View key={x.key} style={[styles.group, styles.row]}>
              {sign(x, true)}
              {about(x)}
            </View>
          ))}
        </>
      ) : noMore ? (
        <Text style={[styles.note, styles.second]}>{noMore}</Text>
      ) : null}
      {last}
    </ScrollView>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    pressed: {opacity: 0.6},
    // The sections well apart from each other, and the first from what is over it.
    body: {...FORM_SHEET_BODY, gap: 20, paddingTop: 8},
    note: {color: c.subtext, fontSize: 15, lineHeight: 21, paddingHorizontal: 4, marginTop: 8, marginBottom: -4},
    second: {marginTop: 12},
    apart: {height: 0},
    group: {backgroundColor: c.card, borderRadius: SHEET_CARD_RADIUS},
    row: {flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 68, paddingVertical: 12, paddingLeft: 16},
    divider: {borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border},
    lifted: {zIndex: 2, elevation: 6, borderTopWidth: 0, backgroundColor: c.elevated, shadowColor: '#000', shadowOpacity: 0.22, shadowRadius: 10, shadowOffset: {width: 0, height: 4}},
    lines: {flex: 1, gap: 20},
    oneLine: {flexDirection: 'row', alignItems: 'center', gap: 12},
    off: {opacity: 0.35},
    about: {flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12},
    text: {flex: 1, gap: 2, paddingRight: 16},
    nameRow: {flexDirection: 'row', alignItems: 'center', gap: 10},
    name: {color: c.text, fontSize: 16, fontWeight: '600', flexShrink: 1},
    sub: {color: c.subtext, fontSize: 13},
    // The whole end of the row, so it is easily caught.
    handle: {alignSelf: 'stretch', width: 54, alignItems: 'center', justifyContent: 'center', marginVertical: -12},
  });

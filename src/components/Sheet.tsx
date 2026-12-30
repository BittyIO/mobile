import React, {useEffect, useRef, useState} from 'react';
import {Animated, Keyboard, Modal, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {initialWindowMetrics, useSafeAreaInsets} from 'react-native-safe-area-context';
import {DoneButton} from '@/components/DoneButton';
import {SHEET_RADIUS, sheetTop} from '@/components/SheetCard';
import {useSheetAnim} from '@/components/useSheetAnim';
import {InSheet, useSheetStyles, type Colors} from '@/theme';

/**
 * How much of the screen a sheet covers. One number for every sheet in the app, so they all come up
 * to the same line and the app does not look like it has five different kinds of popup. The trade
 * order form is the exception and sets its own, because it carries a whole form.
 */
export const SHEET_HEIGHT_RATIO = 0.618;
/** Over the first line of every popup sheet, this one, {FormSheet} and {LegalSheet}. */
export const SHEET_TOP = 30;

/**
 * The app's bottom sheet: a dimmed backdrop, a card that slides up from the bottom, and a title row
 * with a close control.
 *
 * Everything that would otherwise be a pushed page but is really one short decision belongs here —
 * an asset choice, the network, the fee coins. The chrome lives in one place so the drag, the
 * corner radius and the safe-area padding cannot drift between sheets.
 *
 * Dismissed three ways, all of which run the same exit: a swipe down on the card, the backdrop,
 * or the close control. The backdrop closes on tap, so the card itself swallows taps that are not
 * aimed at a control.
 */
export function Sheet({
  visible,
  title,
  onClose,
  onClosed,
  children,
  height,
  tall = false,
  done,
  right,
  titleNode,
  bare = false,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  /**
   * Once the sheet is off the screen, however it was closed. A page pushed any sooner slides in under
   * a sheet still leaving, so this is where a choice that opens one does it.
   */
  onClosed?: () => void;
  children: React.ReactNode;
  /** Overrides the shared height, in points. */
  height?: number;
  /** As tall as the forms (Supply, Deposit: {FormSheet}), up to the same line under the clock: for a list too long for the shared height. */
  tall?: boolean;
  /**
   * Label the dismiss control "Done" instead of drawing a ✕.
   *
   * For a sheet the user composes something in — ticking sources, setting amounts — every edit
   * is already applied, so a ✕ reads as "discard" when closing in fact commits. Sheets that
   * pick one thing and close, or that carry their own confirm button, keep the ✕.
   */
  done?: boolean;
  /**
   * Something to show at the right of the title INSTEAD of the dismiss control — a figure the sheet
   * is about. The backdrop and the swipe still close it, so a read-only sheet needs no ✕.
   */
  right?: React.ReactNode;
  /** In place of the title text — the distribution sheet's two tabs, which ARE its title. */
  titleNode?: React.ReactNode;
  /** No title row at all, for a sheet whose rows say what it is. Swiped down, or closed from the backdrop. */
  bare?: boolean;
}) {
  const styles = useSheetStyles(makeStyles);
  const {height: screenHeight} = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const {mounted, sheetStyle, backdropStyle, panHandlers, requestClose} = useSheetAnim(visible, onClose);
  const wasMounted = useRef(mounted);
  const closed = useRef(onClosed);
  closed.current = onClosed;
  useEffect(() => {
    const left = wasMounted.current && !mounted;
    wasMounted.current = mounted;
    if (!left) return;
    // A frame for the modal itself to go.
    const frame = requestAnimationFrame(() => closed.current?.());
    return () => cancelAnimationFrame(frame);
  }, [mounted]);

  /**
   * Get out of the keyboard's way.
   *
   * A sheet is pinned to the bottom of the screen, which is exactly where the keyboard appears, so
   * any sheet with a field in it had its field and its confirm button underneath one — the rename
   * sheets were unusable. Lifting by the keyboard's own height puts the whole card above it.
   *
   * `keyboardWillShow` rather than `Did`: it fires BEFORE the keyboard moves and carries the
   * duration of that movement, so the card travels with it instead of jumping once it has arrived.
   * The height is capped as well as lifted — a tall sheet plus a keyboard is taller than the
   * screen, and without the cap the top of the card would be pushed off it.
   *
   * The lift sits on its OWN view, which is not a tidiness choice. The card below it is animated by
   * `useSheetAnim` with `useNativeDriver: true`, which hands that node to the native animation
   * driver; a JS-driven prop on a node the native driver owns throws, and `marginBottom` is a
   * layout property that can never be native. Putting the two animations on the same view crashed
   * the app the moment a keyboard opened over a sheet. Two nodes, two drivers, no argument.
   */
  const lift = useRef(new Animated.Value(0)).current;
  const [keyboard, setKeyboard] = useState(0);
  /**
   * The offset belongs to a sheet that is ON SCREEN, and to no other.
   *
   * It used to be tracked for the life of the component, which outlives every appearance: a sheet
   * is rendered with `visible={false}` and sits there listening. So a keyboard that had nothing to
   * do with it — the list name being typed in the nav bar, a field in the sheet before this one —
   * moved its lift and shrank its height, and the next time it opened it came up short with a
   * keyboard-sized band of nothing under it. The source picker has no field at all and was showing
   * the gap left by the paste field it replaced.
   *
   * So the listeners live and die with the card, and going off screen puts the offset back to zero
   * rather than waiting for a `keyboardWillHide` that may never arrive — a keyboard dismissed by
   * the modal going away is dismissed by UIKit, not by anything this sheet can hear.
   *
   * Seeded from the keyboard that is already up, because a sheet opened from a focused field has
   * missed the `willShow` that would have told it.
   */
  useEffect(() => {
    if (!mounted) {
      setKeyboard(0);
      lift.setValue(0);
      return;
    }
    const move = (to: number, duration: number) => {
      setKeyboard(to);
      Animated.timing(lift, {toValue: to, duration: duration || 250, useNativeDriver: false}).start();
    };
    const open = Keyboard.metrics?.()?.height ?? 0;
    if (open > 0) {
      setKeyboard(open);
      lift.setValue(open);
    }
    // Android has no `Will` events, only `Did`: the card follows once the keyboard has arrived.
    const [showEvent, hideEvent] = Platform.OS === 'android' ? (['keyboardDidShow', 'keyboardDidHide'] as const) : (['keyboardWillShow', 'keyboardWillHide'] as const);
    const show = Keyboard.addListener(showEvent, (e) => move(e.endCoordinates.height, e.duration));
    const hide = Keyboard.addListener(hideEvent, (e) => move(0, e.duration));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [mounted, lift]);

  // 72 leaves a strip of backdrop above the card, so it never reads as a full-screen page.
  // A height of its own is of what is in it, reckoned before what is under the title was in a card.
  const above = tall ? sheetTop(insets.top || initialWindowMetrics?.insets.top || 44) : 72;
  const wanted = tall ? screenHeight : height != null ? height + SHEET_TOP + 20 : Math.round(screenHeight * SHEET_HEIGHT_RATIO);
  const sheetHeight = Math.min(wanted, screenHeight - keyboard - above);
  return (
    <Modal transparent visible={mounted} animationType="none" onRequestClose={requestClose}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.shade, backdropStyle]} />
      <Pressable style={styles.backdrop} onPress={requestClose}>
        <Animated.View style={{marginBottom: lift}}>
          <Animated.View style={[{height: sheetHeight}, sheetStyle]} {...panHandlers}>
            <Pressable style={styles.sheet} onPress={() => {}}>
              <InSheet.Provider value>
              {bare ? null : (
                <View style={styles.head}>
                  {titleNode ?? <Text style={styles.title}>{title}</Text>}
                  {right ??
                    (done ? (
                      <DoneButton onPress={requestClose} />
                    ) : (
                      <Pressable onPress={requestClose} hitSlop={10}>
                        <Text style={styles.close}>✕</Text>
                      </Pressable>
                    ))}
                </View>
              )}
              <View style={[styles.body, bare && styles.bare]}>{children}</View>
              </InSheet.Provider>
            </Pressable>
          </Animated.View>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    // The shade is its own layer so it can fade with the drag; the backdrop above it only catches
    // taps, which is why it has no colour of its own.
    shade: {backgroundColor: c.overlay},
    backdrop: {flex: 1, justifyContent: 'flex-end'},
    sheet: {
      flex: 1,
      backgroundColor: c.bg,
      borderTopLeftRadius: SHEET_RADIUS,
      borderTopRightRadius: SHEET_RADIUS,
      overflow: 'hidden',
    },
    head: {flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingHorizontal: 24, paddingTop: SHEET_TOP - 4, paddingBottom: 4},
    body: {flex: 1, padding: 16, paddingBottom: 34, gap: 12},
    bare: {paddingTop: SHEET_TOP},
    title: {color: c.text, fontSize: 18, fontWeight: '700'},
    close: {color: c.subtext, fontSize: 18},
  });

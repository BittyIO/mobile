import React, {useEffect, useMemo} from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import {Gesture, GestureDetector} from 'react-native-gesture-handler';
import Animated, {Easing, runOnJS, useAnimatedStyle, useSharedValue, withTiming} from 'react-native-reanimated';
import {useColors, useStyles, type Colors} from '@/theme';

/** How far the row slides to show its action: the button's own width. */
const ACTION_WIDTH = 96;
const SLIDE = {duration: 200, easing: Easing.out(Easing.cubic)};

/**
 * A list row that slides left to show one action behind it, as iOS lists do ("Hide").
 *
 * On the screen's own thread, with the gesture library, as the drawer is (SideSwipe): with React Native's own
 * responders iOS's scrolling took the touch from the row partway, and it slid back. Clearly to the left only: a scroll, a tap, and
 * the swipe right that goes back a page are left alone. `open` is held by the list, so opening one row closes the one before.
 */
export function SwipeRow({
  open,
  onOpen,
  onClose,
  actionLabel,
  onAction,
  disabled = false,
  children,
}: {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  actionLabel: string;
  onAction: () => void;
  /** No action for this row (the last wallet on the phone): it does not slide. */
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const c = useColors();
  const styles = useStyles(makeStyles);
  const x = useSharedValue(0);
  const from = useSharedValue(0);
  useEffect(() => {
    x.value = withTiming(open ? -ACTION_WIDTH : 0, SLIDE);
  }, [open, x]);

  // What the list does with it is new each time it is drawn; the gesture is not made again for that.
  const told = React.useRef({onOpen, onClose});
  told.current = {onOpen, onClose};
  const pan = useMemo(() => {
    const tell = (out: boolean) => (out ? told.current.onOpen() : told.current.onClose());
    const g = Gesture.Pan()
      .enabled(!disabled)
      .maxPointers(1)
      .failOffsetY([-12, 12])
      .onStart((e) => {
        from.value = x.value - e.translationX;
      })
      .onUpdate((e) => {
        x.value = Math.max(-ACTION_WIDTH * 1.3, Math.min(0, from.value + e.translationX));
      })
      .onEnd((e) => {
        const out = e.velocityX < -500 || (e.velocityX < 500 && x.value < -ACTION_WIDTH / 2);
        x.value = withTiming(out ? -ACTION_WIDTH : 0, SLIDE);
        runOnJS(tell)(out);
      })
      .onFinalize((_e, ended) => {
        // Taken from it partway: back to how it was.
        if (!ended && x.value !== 0 && x.value !== -ACTION_WIDTH) x.value = withTiming(open ? -ACTION_WIDTH : 0, SLIDE);
      });
    // Closed, there is only one way to go.
    return open ? g.activeOffsetX([-10, 10]) : g.activeOffsetX(-10).failOffsetX(10);
  }, [disabled, open, x, from]);
  const slid = useAnimatedStyle(() => ({transform: [{translateX: x.value}]}));

  return (
    <View style={styles.wrap}>
      {/* Behind the row, uncovered as it slides. */}
      <Pressable
        style={[styles.action, {backgroundColor: c.danger}]}
        onPress={() => {
          onClose();
          onAction();
        }}
        // Nothing there to find until it is uncovered.
        accessibilityElementsHidden={!open}
        importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
        accessibilityRole="button"
        accessibilityLabel={actionLabel}>
        <Text style={styles.actionText} numberOfLines={2}>
          {actionLabel}
        </Text>
      </Pressable>
      <GestureDetector gesture={pan}>
        <Animated.View
          style={[styles.front, slid]}
          // VoiceOver has no swipe to find: the action is offered as one of the row's own.
          accessibilityActions={disabled ? undefined : [{name: 'remove', label: actionLabel}]}
          onAccessibilityAction={(e) => e.nativeEvent.actionName === 'remove' && onAction()}>
          {children}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

const makeStyles = (c: Colors) =>
  StyleSheet.create({
    wrap: {position: 'relative', overflow: 'hidden'},
    action: {position: 'absolute', top: 0, bottom: 0, right: 0, width: ACTION_WIDTH, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8},
    actionText: {color: '#fff', fontSize: 15, fontWeight: '700', textAlign: 'center'},
    // Opaque, in the card's colour, so the action shows only where the row has slid away.
    front: {backgroundColor: c.card},
  });

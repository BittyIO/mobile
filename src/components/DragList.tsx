import React, {useMemo, useState} from 'react';
import type {LayoutChangeEvent} from 'react-native';
import {Gesture, GestureDetector} from 'react-native-gesture-handler';
import Animated, {Easing, interpolateColor, runOnJS, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming, type SharedValue} from 'react-native-reanimated';
import {droppedAt, topIn} from '@/core/drag-order';

/** Held this long, a row comes up. */
const HOLD_MS = 350;
const SLIDE = {duration: 200, easing: Easing.out(Easing.cubic)};

type Row = {
  /** How it is drawn from top to bottom, for as long as the list is there: a moved row is only shifted, so nothing is laid out again under the finger. */
  base: string[];
  order: SharedValue<string[]>;
  heights: SharedValue<Record<string, number>>;
  held: SharedValue<string | null>;
  onOrder: (ids: string[]) => void;
  look: Look;
};
type Look = {radius: number; inset: number; /** Its own colour, and in hand. */ rest: string; up: string; /** From its right end, where a hold does not lift it. */ end: number};

/**
 * Rows moved by holding and dragging: the one in hand follows the finger, the others slide out of its way, and it slides into its place.
 * All of it on the screen's own thread: nothing is drawn again by React until it is let go. For inside a ScrollView.
 */
export function DragList({ids, ...rest}: {ids: string[]; render: (id: string) => React.ReactNode; onOrder: (ids: string[]) => void; look: Look}) {
  // Another one, or one gone: a new list, as it is now.
  return <Rows key={[...ids].sort().join('|')} ids={ids} {...rest} />;
}

function Rows({ids, render, onOrder, look}: {ids: string[]; render: (id: string) => React.ReactNode; onOrder: (ids: string[]) => void; look: Look}) {
  const [base] = useState(ids);
  const order = useSharedValue(ids);
  const heights = useSharedValue<Record<string, number>>({});
  const held = useSharedValue<string | null>(null);
  return (
    <>
      {base.map((id) => (
        <DragRow key={id} id={id} base={base} order={order} heights={heights} held={held} onOrder={onOrder} look={look}>
          {render(id)}
        </DragRow>
      ))}
    </>
  );
}

function DragRow({id, base, order, heights, held, onOrder, look, children}: Row & {id: string; children: React.ReactNode}) {
  /** From where it is drawn. */
  const y = useSharedValue(0);
  const from = useSharedValue(0);
  const was = useSharedValue<string[]>(base);
  const up = useSharedValue(0);

  useAnimatedReaction(
    () => topIn(order.value, heights.value, id) - topIn(base, heights.value, id),
    (now, before) => {
      if (before === null || now === before || held.value === id) return;
      y.value = withTiming(now, SLIDE);
    },
  );

  const only = base.length < 2;
  const {end} = look;
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!only)
        .maxPointers(1)
        .activateAfterLongPress(HOLD_MS)
        .hitSlop({right: -end})
        .onStart(() => {
          held.value = id;
          from.value = y.value;
          was.value = order.value;
          up.value = withTiming(1, {duration: 140});
        })
        .onUpdate((e) => {
          if (held.value !== id) return;
          const top = topIn(base, heights.value, id);
          const all = base.reduce((sum, x) => sum + (heights.value[x] ?? 0), 0);
          // Not out of the list.
          const at = Math.max(0, Math.min(all - (heights.value[id] ?? 0), top + from.value + e.translationY));
          y.value = at - top;
          const next = droppedAt(order.value, heights.value, id, at);
          if (next !== order.value) order.value = next;
        })
        // However it ended, by the finger or not. Not this row's when it never came up.
        .onFinalize(() => {
          if (held.value !== id) return;
          const to = topIn(order.value, heights.value, id) - topIn(base, heights.value, id);
          held.value = null;
          up.value = withTiming(0, SLIDE);
          y.value = withTiming(to, SLIDE);
          if (order.value.join('|') !== was.value.join('|')) runOnJS(onOrder)([...order.value]);
        }),
    [id, base, only, end, onOrder, order, heights, held, y, from, was, up],
  );

  const {rest, up: lifted} = look;
  const moving = useAnimatedStyle(() => ({
    // Over the ones it passes, until it is down.
    zIndex: up.value > 0 ? 2 : 0,
    elevation: up.value * 6,
    shadowOpacity: up.value * 0.22,
    backgroundColor: interpolateColor(up.value, [0, 1], [rest, lifted]),
    transform: [{translateY: y.value}, {scale: 1 + up.value * 0.02}],
  }));
  const measure = (e: LayoutChangeEvent) => {
    const h = e.nativeEvent.layout.height;
    // Changed there, not read here and written back: the rows are all measured at once, and each would put back the list without the others.
    heights.modify((all) => {
      'worklet';
      const next: Record<string, number> = Object.assign({}, all);
      // Not `{[id]: h}`: Reanimated's build step does not see an id used as a key there, and leaves it behind.
      next[id] = h;
      return next as typeof all;
    });
  };
  return (
    <GestureDetector gesture={pan}>
      <Animated.View onLayout={measure} style={[{marginHorizontal: look.inset, borderRadius: look.radius, shadowColor: '#000', shadowRadius: 10, shadowOffset: {width: 0, height: 4}}, moving]}>
        {children}
      </Animated.View>
    </GestureDetector>
  );
}

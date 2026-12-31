import React, {useMemo} from 'react';
import {Platform} from 'react-native';
import {Gesture, GestureDetector, State, type GestureType} from 'react-native-gesture-handler';
import {runOnJS, useSharedValue, type SharedValue} from 'react-native-reanimated';
import {staysOut} from '@/core/drawer-rest';

/** How far in from the left edge a swipe may start: about where a thumb does. */
const EDGE = 96;
/** Up or down by this much before it has gone sideways, it is a scroll. */
const SCROLLS = 10;
const {CANCELLED} = State;

/** The swipe that brings the drawer out, for the page under it to wait for. */
const swipeOut: React.MutableRefObject<GestureType | undefined> = {current: undefined};

/**
 * Round the scrolling page such a swipe is over: one that starts where the drawer's does scrolls, or pulls to refresh, only once it is
 * known not to be that. A thumb goes across in an arc, and iOS's scrolling took it at the first bit of up or down. On Android the
 * gesture library takes the touch back from the page itself.
 */
export function UnderSwipe({children}: {children: React.ReactElement}) {
  const scroll = useMemo(() => Gesture.Native().requireExternalGestureToFail(swipeOut), []);
  return Platform.OS === 'ios' ? <GestureDetector gesture={scroll}>{children}</GestureDetector> : children;
}

export type SideDrag = {
  /** How far out it is, 0 to 1: moved here, with the finger. */
  at: SharedValue<number>;
  /** How far it goes in all. */
  width: () => number;
  start?: () => void;
  /** Let go, to stay out or not. A worklet: it is to go on from where the finger left it with no wait. */
  end: (out: boolean) => void;
  /** The system took the touch: Android's Back, which starts from the same edge. */
  taken?: () => void;
};

/**
 * What is dragged sideways: `out`, to the right from the left edge; `back`, to the left from anywhere on it.
 * All on the screen's own thread, so it stays under the finger whatever the app is busy with.
 *
 * The gesture library's, not React Native's responders: over a list, iOS's own scrolling took the touch from
 * those partway, and the drag ended where it was. A tap, a scroll and a row's own swipe go another way, and are
 * left alone. `out` is only for pages with nothing to go back to: on the others that swipe is iOS's own back.
 */
export function SideSwipe({way, drag, enabled = true, children}: {way: 'out' | 'back'; drag: SideDrag; enabled?: boolean; children: React.ReactElement}) {
  // By the finger's place on the screen: what is under it moves with it.
  const from = useSharedValue(0);
  const was = useSharedValue(0);
  const {at, start, end, taken} = drag;
  const width = drag.width();
  const pan = useMemo(() => {
    const g = Gesture.Pan()
      .enabled(enabled)
      .maxPointers(1)
      .activeOffsetX(way === 'out' ? 8 : -8)
      .failOffsetY(way === 'out' ? [-SCROLLS, SCROLLS] : [-14, 14])
      .onStart((e) => {
        from.value = e.absoluteX;
        // Caught on its way, it goes on from there.
        was.value = at.value;
        at.value = was.value;
        if (start) runOnJS(start)();
      })
      .onUpdate((e) => {
        at.value = Math.max(0, Math.min(1, was.value + (e.absoluteX - from.value) / width));
      })
      .onEnd((e) => end(staysOut(way === 'out', e.absoluteX - from.value, e.velocityX, width)))
      .onFinalize((e) => {
        if (e.state === CANCELLED && taken) runOnJS(taken)();
      });
    return way === 'out' ? g.withRef(swipeOut).hitSlop({left: 0, width: EDGE}) : g;
  }, [way, at, width, start, end, taken, enabled, from, was]);
  return <GestureDetector gesture={pan}>{children}</GestureDetector>;
}

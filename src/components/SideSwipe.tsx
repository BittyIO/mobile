import React, {useMemo, useRef} from 'react';
import {Gesture, GestureDetector, State} from 'react-native-gesture-handler';

/** How far in from the left edge a swipe may start. */
const EDGE = 40;

/** A sideways drag as it goes: `dx` from where it started, and at its end how fast it was, in points a second. */
export type SideDrag = {start?: () => void; move: (dx: number) => void; end: (dx: number, vx: number) => void; /** The system took the touch: Android's Back, which starts from the same edge. */ taken?: () => void};

/**
 * What is dragged sideways: `out`, to the right from the left edge; `back`, to the left from anywhere on it.
 *
 * The gesture library's, not React Native's responders: over a list, iOS's own scrolling took the touch from
 * those partway, and the drag ended where it was. A tap, a scroll and a row's own swipe go another way, and are
 * left alone. `out` is only for pages with nothing to go back to: on the others that swipe is iOS's own back.
 */
export function SideSwipe({way, drag, enabled = true, children}: {way: 'out' | 'back'; drag: SideDrag; enabled?: boolean; children: React.ReactElement}) {
  // By the finger's place on the screen: what is under it moves with it.
  const from = useRef(0);
  const pan = useMemo(() => {
    const g = Gesture.Pan()
      .runOnJS(true)
      .enabled(enabled)
      .maxPointers(1)
      .activeOffsetX(way === 'out' ? 8 : -8)
      .failOffsetY([-14, 14])
      .onStart((e) => {
        from.current = e.absoluteX;
        drag.start?.();
      })
      .onUpdate((e) => drag.move(e.absoluteX - from.current))
      .onEnd((e) => drag.end(e.absoluteX - from.current, e.velocityX))
      .onFinalize((e) => e.state === State.CANCELLED && drag.taken?.());
    return way === 'out' ? g.hitSlop({left: 0, width: EDGE}) : g;
  }, [way, drag, enabled]);
  return <GestureDetector gesture={pan}>{children}</GestureDetector>;
}

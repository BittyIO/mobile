import {createContext, useContext} from 'react';
import {useHeaderHeight} from '@react-navigation/elements';
import {Platform} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

/** The bar takes its own room, on iOS too: over the drawer (Popup `PopupHeader`). */
export const OwnBar = createContext(false);

/**
 * How far a page must push its content down to clear the navigation header.
 *
 * iOS: the header is translucent and the page draws beneath it (see HEADER_TRANSPARENT in App.tsx),
 * so pages pad/inset by the header height. Android: the header is opaque and already takes its own
 * space, so the inset is 0 — padding by the header height there leaves a header-sized gap.
 */
export function useTransparentHeaderInset(): number {
  const height = useHeaderHeight();
  const own = useContext(OwnBar);
  return Platform.OS === 'ios' && !own ? height : 0;
}

/**
 * The room a scrolling form under the header leaves above and below its content, as padding. For pages
 * with `automaticallyAdjustKeyboardInsets`, which must then set `contentInsetAdjustmentBehavior="never"`:
 * as the keyboard goes, React Native puts the page back no higher than offset 0, and with the header's
 * height as an automatic inset the top is above that, so the first field ended up under the header.
 */
export function useFormInsets(): {top: number; bottom: number} {
  const top = useTransparentHeaderInset();
  const {bottom} = useSafeAreaInsets();
  return {top, bottom: Platform.OS === 'ios' ? bottom : 0};
}

const scrollInsets = (top: number, bottom: number) => ({
  scroll: {contentInset: {top}, contentOffset: {x: 0, y: -top}, scrollIndicatorInsets: {top}, automaticallyAdjustContentInsets: false},
  content: {paddingTop: 8, paddingBottom: bottom + 16},
});

/** What a page's content must clear at the bottom: the home indicator. */
export const useBottomRoom = (): number => useSafeAreaInsets().bottom;

/** A scrolling page's props: its content starts below the translucent header and ends above the home indicator, and shows through both. */
export function usePageInsets() {
  return scrollInsets(useTransparentHeaderInset(), useBottomRoom());
}

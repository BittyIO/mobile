import {useHeaderHeight} from '@react-navigation/elements';
import {Platform} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

/**
 * How far a page must push its content down to clear the navigation header.
 *
 * iOS: the header is translucent and the page draws beneath it (see HEADER_TRANSPARENT in App.tsx),
 * so pages pad/inset by the header height. Android: the header is opaque and already takes its own
 * space, so the inset is 0 — padding by the header height there leaves a header-sized gap.
 */
export function useTransparentHeaderInset(): number {
  const height = useHeaderHeight();
  return Platform.OS === 'ios' ? height : 0;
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

import {Linking, NativeModules} from 'react-native';
import {createNavigationContainerRef, StackActions} from '@react-navigation/native';
import type {RootStackParamList} from '@/App';

/**
 * The navigator, reachable from outside the tree.
 *
 * A toast is mounted ABOVE the NavigationContainer, not inside it — it has to outlive the screen
 * that raised it — so `useNavigation` is not available to the one link that matters most, the
 * explorer link on a confirmed transaction. A ref is how react-navigation answers that, and it
 * also lets {openLink} be a plain function rather than a hook, which is what makes it usable from
 * a row's onPress without threading navigation through every component in between.
 */
export const navigationRef = createNavigationContainerRef<RootStackParamList>();

let leaving: (() => void) | null = null;
/** What else is to go on the way to Home: the drawer, out under the pages over it. */
export const onHome = (go: () => void): void => {
  leaving = go;
};
/** Home, from any page: a page's own `popToTop` stops at the first of the pages over the drawer (App `OverPages`). */
export function toHome(): void {
  if (!navigationRef.isReady()) return;
  leaving?.();
  const root = navigationRef.getRootState();
  if (root) navigationRef.dispatch({...StackActions.popToTop(), target: root.key});
}

/**
 * Open a web page inside the app.
 *
 * Every external link in the app goes through here. Handing a URL to `Linking.openURL` leaves
 * for Safari, and the user comes back — if they come back — to a cold app and a lost place in
 * whatever they were doing; the common case is glancing at a transaction on Etherscan, which is
 * five seconds of reading that should not cost the screen behind it.
 *
 * Falls back to Safari when the navigator is not mounted yet (a link tapped on the lock screen,
 * or before the container has attached) and for anything that is not a web page — a `mailto:` or
 * a wallet deep link has no business in a WebView and iOS will route it properly.
 */
/**
 * Sites that put a Cloudflare "verifying you are human" check in front of their pages, which never
 * passes inside a WebView: the page sat on the spinner for good. Safari passes it, so these open in
 * an in-app Safari sheet (ios/Bitty/SafariView.swift), and only leave for Safari if that is missing.
 */
const OPEN_OUTSIDE = /^https?:\/\/([a-z0-9-]+\.)*tronscan\.org(\/|$|[?#])/i;

export function openLink(url: string, title?: string): void {
  const web = /^https?:\/\//i.test(url);
  if (web && OPEN_OUTSIDE.test(url)) {
    const safari = NativeModules.SafariView as {open?: (u: string) => Promise<boolean>} | undefined;
    if (safari?.open) {
      safari.open(url).catch(() => void Linking.openURL(url).catch(() => {}));
      return;
    }
  }
  if (web && navigationRef.isReady() && !OPEN_OUTSIDE.test(url)) {
    navigationRef.navigate('Browser', {url, title});
    return;
  }
  void Linking.openURL(url).catch(() => {});
}

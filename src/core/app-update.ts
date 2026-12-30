import {Alert, Linking, Platform} from 'react-native';
import {API_BASE, apiFetch} from '@/core/chain';
import {APP_VERSION} from '@/core/app-version';

/**
 * Is there a newer build than this one, and where is it. Asked only when the App version row in
 * Settings is tapped: nothing is raised at launch.
 *
 * Asked of our own server (GET /api/app/version) rather than Apple's lookup directly: the app is on
 * TestFlight, which the lookup does not know, and the server answers for both — its own figures now,
 * the App Store's once the app is listed there. `minimum` is the floor below which the prompt has no
 * "Later".
 *
 * The two stores hold different versions, so the question says which phone is asking. Android always
 * goes to our download page, which has the APK beside Google Play: many Android phones have no
 * Google Play, and a TestFlight link opens nothing there.
 */
export type UpdateInfo = {latest: string; minimum: string; url: string};

const DOWNLOAD_PAGE = 'https://bitty.io/download';

const CURRENT = APP_VERSION.replace(/^v/, '');

/** -1, 0 or 1, comparing dotted numbers part by part ("0.0.10" is after "0.0.9"). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** The server's answer, or null when it could not be asked. */
export async function fetchUpdateInfo(): Promise<UpdateInfo | null> {
  try {
    const res = await apiFetch(`${API_BASE}/api/app/version?platform=${Platform.OS}`);
    if (!res.ok) return null;
    const j = (await res.json()) as Partial<UpdateInfo>;
    const url = Platform.OS === 'android' ? DOWNLOAD_PAGE : j.url;
    return j.latest && url ? {latest: j.latest, minimum: j.minimum ?? '0', url} : null;
  } catch {
    return null;
  }
}

export const isNewer = (info: UpdateInfo) => compareVersions(info.latest, CURRENT) > 0;
export const isRequired = (info: UpdateInfo) => compareVersions(CURRENT, info.minimum) < 0;

type T = (key: string, params?: Record<string, string | number>) => string;

/** The prompt itself: what is out, and a button to it. No "Later" below the minimum. */
export function promptUpdate(info: UpdateInfo, t: T) {
  const required = isRequired(info);
  const open = () => void Linking.openURL(info.url).catch(() => {});
  Alert.alert(
    t('mobile.settings.update_title'),
    t(required ? 'mobile.settings.update_required_body' : 'mobile.settings.update_body', {version: `v${info.latest}`}),
    required
      ? [{text: t('mobile.settings.update_now'), onPress: open}]
      : [
          {text: t('mobile.settings.update_later'), style: 'cancel'},
          {text: t('mobile.settings.update_now'), onPress: open},
        ],
    {cancelable: !required},
  );
}

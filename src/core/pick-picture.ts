import {PermissionsAndroid, Platform} from 'react-native';
import {launchCamera, launchImageLibrary, type CameraOptions} from 'react-native-image-picker';

/** Sharp on the largest disc it is drawn on; small enough to keep beside the other settings. */
const OPTIONS: CameraOptions = {mediaType: 'photo', maxWidth: 320, maxHeight: 320, quality: 0.8, includeBase64: true, includeExtra: false, saveToPhotos: false, cameraType: 'front'};

/**
 * A picture chosen from the phone's photos, or taken now, as a small data URI. Null when the user backs out.
 * The library is the system's own picker: the app sees only the one picture chosen, and asks for no access.
 */
export async function pickPicture(from: 'library' | 'camera'): Promise<string | null> {
  // The app declares the camera for QR codes, so Android wants it granted before another app takes the photo.
  if (from === 'camera' && Platform.OS === 'android') {
    const got = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CAMERA);
    if (got !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('permission');
  }
  const r = from === 'camera' ? await launchCamera(OPTIONS) : await launchImageLibrary({...OPTIONS, selectionLimit: 1});
  if (r.didCancel) return null;
  if (r.errorCode) throw new Error(r.errorCode);
  const a = r.assets?.[0];
  if (!a?.base64) throw new Error('others');
  return `data:${a.type ?? 'image/jpeg'};base64,${a.base64}`;
}

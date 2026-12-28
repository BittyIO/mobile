import {create} from 'zustand';
import {MMKV} from 'react-native-mmkv';

/**
 * The picture a user was given on Users, by its id (core/group-rule): a small JPEG as a data URI. On this
 * phone only, never sent anywhere.
 */
const store = new MMKV({id: 'bitty.user-pictures'});
const load = (): Record<string, string> => Object.fromEntries(store.getAllKeys().map((id) => [id, store.getString(id) ?? '']));

export const useUserPictures = create<{of: Record<string, string>; set: (id: string, uri: string | null) => void}>((set) => ({
  of: load(),
  set: (id, uri) => {
    if (uri) store.set(id, uri);
    else store.delete(id);
    set({of: load()});
  },
}));

/** Only the pictures of `ids` stay: those of a deleted phrase, key or wallet go. */
export function keepPicturesOf(ids: string[]): void {
  const gone = store.getAllKeys().filter((id) => !ids.includes(id));
  if (!gone.length) return;
  for (const id of gone) store.delete(id);
  useUserPictures.setState({of: load()});
}

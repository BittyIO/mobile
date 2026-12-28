import {MMKV} from 'react-native-mmkv';

/**
 * What is kept for each wallet apart: the network chosen at the top right, or every one (network-store,
 * network-view). The home page's Settings are the whole app's.
 *
 * A wallet is its ADDRESS (vault-store `walletKeyOf`), whoever owns it on each network. What a wallet
 * never set is undefined here: its store then answers with what the whole app was set to before
 * settings were each wallet's, else the default. So an update changes nothing until something is set.
 * A wallet added later starts as a copy of the one that was in front.
 *
 * Nothing of the app's is imported: the stores that use this are loaded before the wallet list is.
 * core/wallet-settings-follow says which wallet is in front; until it does on the very first launch,
 * the front is '' and what is set then goes to the first wallet.
 */
const store = new MMKV({id: 'bitty.wallet-settings'});
const FRONT = 'front';
const keyOf = (wallet: string) => `of:${wallet}`;

type Saved = Record<string, string>;
const read = (wallet: string): Saved | null => {
  try {
    const raw = store.getString(keyOf(wallet));
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return {};
  }
};
const write = (wallet: string, saved: Saved) => store.set(keyOf(wallet), JSON.stringify(saved));

let front = store.getString(FRONT) ?? '';
let saved: Saved = read(front) ?? {};

/** What the wallet in front has `name` set to; undefined where it never set it. */
export const walletSetting = (name: string): string | undefined => saved[name];

/** The same of any wallet, by its key. */
export const settingOf = (wallet: string, name: string): string | undefined => (wallet === front ? saved : read(wallet))?.[name];

export function setWalletSetting(name: string, value: string): void {
  saved = {...saved, [name]: value};
  write(front, saved);
}

/**
 * The wallets on the phone, `was` being what each was called while its address was not known, and which
 * is in front. True when that is another one than before, or by another name.
 */
export function walletsAre(wallets: {key: string; was: string}[], inFront: string): boolean {
  const first = !front;
  const before = JSON.stringify([front, saved]);
  for (const {key, was} of wallets) {
    // Its address is known now: what it was set to goes with it.
    if (key !== was) {
      const old = read(was);
      if (old) {
        if (!read(key)) write(key, old);
        store.delete(keyOf(was));
        if (front === was) front = key;
      }
    }
    // Here before settings were each wallet's: as the app was. Added since: as the one in front.
    if (!read(key)) write(key, first ? {} : saved);
  }
  if (first) {
    write(inFront, {...read(inFront), ...saved});
    store.delete(keyOf(''));
  }
  front = inFront;
  store.set(FRONT, front);
  saved = read(front) ?? {};
  return before !== JSON.stringify([front, saved]);
}

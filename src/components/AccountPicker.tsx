import {useEffect} from 'react';
import {create} from 'zustand';
import {navigationRef} from '@/core/open-link';
import type {PickerItem} from '@/components/AssetPicker';

/** `items` by the account's entry, `first`: All accounts, over them. `totals`: what each holds and its multisig's "2/3" are shown. */
type Asked = {totals?: boolean; title: string; first?: PickerItem[]; items: PickerItem[]; selected?: string; onSelect: (key: string) => void; onClose: () => void; onClosed?: () => void};

/** What the page (ChooseAccountScreen) asks: the one who opened it is still under it, but stands still there (App `freezeOnBlur`). */
export const useAsked = create<{asked: Asked | null}>(() => ({asked: null}));

/**
 * Which account: a page with a search, the same however many there are and whoever asks. `onSelect`, then `onClosed` once it has gone.
 * `menu`: asked from the drawer, which the page then comes up over (App `OverPages`).
 */
export function AccountPicker({visible, menu, ...asked}: Asked & {visible: boolean; menu?: true}) {
  useEffect(() => {
    if (visible) useAsked.setState({asked});
  });
  useEffect(() => {
    if (!visible || !navigationRef.isReady()) return;
    if (menu) navigationRef.navigate('Over', {screen: 'ChooseAccount', params: {menu}});
    else navigationRef.navigate('ChooseAccount');
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once each time it is asked
  }, [visible]);
  return null;
}

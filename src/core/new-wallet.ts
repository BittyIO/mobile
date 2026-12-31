import {StackActions, type NavigationProp} from '@react-navigation/native';
import type {RootStackParamList} from '@/App';
import {toHome} from '@/core/open-link';
import {useVaults, walletKeyOf, type VaultRef} from '@/core/vault-store';
import {groupOf} from '@/core/wallet-groups';

/**
 * Where every way of adding a wallet ends, the new one in front: on the page for its name and picture (NameWallet), or, for an account added
 * to the wallet `into`, for its name and icon (NewWallet). One the phone had `before` has them: straight to it. The page takes this one's
 * place, so the way back from it is not into a form already sent.
 */
export function afterAdding(nav: Pick<NavigationProp<RootStackParamList>, 'dispatch' | 'isFocused'>, before: VaultRef[], into?: string): void {
  // Left while it was being added: they are somewhere else now.
  if (!nav.isFocused()) return;
  const {vaults, activeIndex} = useVaults.getState();
  if (into) {
    const at = walletKeyOf(activeIndex, vaults);
    const had = before.some((v) => walletKeyOf(v.index, before) === at);
    nav.dispatch(had ? StackActions.popTo('AccountDetail', {id: into}, {merge: true}) : StackActions.replace('NewWallet', {index: activeIndex}));
    return;
  }
  const front = vaults.find((v) => v.index === activeIndex);
  const id = front && groupOf(front, vaults);
  const had = !id || before.some((v) => groupOf(v, before) === id);
  if (had) toHome();
  else nav.dispatch(StackActions.replace('NameWallet', {id}));
}

/** The phone's first wallet is made before there are any pages: asked about once they are up (App.tsx). */
let first = false;
export const nameFirstWallet = (on: boolean): void => {
  first = on;
};
export const takeFirstWallet = (): string | null => {
  if (!first) return null;
  first = false;
  const {vaults, activeIndex} = useVaults.getState();
  const front = vaults.find((v) => v.index === activeIndex);
  return front ? groupOf(front, vaults) : null;
};

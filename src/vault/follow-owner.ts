import {vaultAddressOf} from '@/core/active-vault';
import {isTronNetwork, publicClientFor} from '@/core/chain';
import {entryFor} from '@/core/follow-rule';
import {useNetwork} from '@/core/network-store';
import {IMPORTED_SECTION, useVaults} from '@/core/vault-store';
import {useWallet} from '@/wallet/store';
import {vaultOwnerOf} from './owned-vaults';
import {keyOnPhone, ownersOnPhone, readSafeState} from './safe-owners';

/**
 * The wallet in front, held to what the chain says. One address can have a different owner on each
 * chain: a key on Ethereum, a multisig on Sepolia. `followActiveVault` moves to the likely entry at once;
 * this reads the owner and moves to that owner's entry, so the name, the "2/3" and who signs are right.
 * A multisig one of this phone's keys is an owner of, with no entry yet, gets one. Anything else (a read
 * that fails, an owner the phone does not know) leaves the wallet in front as it is.
 */
export async function followOwner(): Promise<void> {
  const {network} = useNetwork.getState();
  const {vaults, activeIndex} = useVaults.getState();
  const front = vaults.find((v) => v.index === activeIndex);
  const at = vaultAddressOf(front, network);
  if (!at || isTronNetwork(network)) return;
  const owner = await vaultOwnerOf(network, at);
  // Moved on meanwhile: that switch asks for itself.
  const still = () => useNetwork.getState().network === network && useVaults.getState().activeIndex === activeIndex;
  if (!owner || !still()) return;
  const all = useVaults.getState().vaults.filter((v) => vaultAddressOf(v, network)?.toLowerCase() === at.toLowerCase());
  const isIts = (v: (typeof all)[number]) => (v.safe ?? v.owner)?.toLowerCase() === owner.toLowerCase();
  if (all.some(isIts)) {
    // Never onto one the user hid.
    const pick = entryFor(all.filter((v) => !v.hidden), activeIndex, owner);
    if (pick && isIts(pick) && pick.index !== activeIndex) useWallet.getState().selectVault(pick.index);
    return;
  }
  // The multisig is on the phone already, for a wallet elsewhere: adding would move that entry here.
  if (useVaults.getState().vaults.some((v) => v.safe?.toLowerCase() === owner.toLowerCase())) return;
  const code = await publicClientFor(network).getCode({address: owner});
  // A plain key, or one that delegated (EIP-7702): no multisig.
  if (!code || code === '0x' || code.startsWith('0xef0100')) return;
  const mine = ownersOnPhone((await readSafeState(network, owner)).owners)[0];
  const key = mine && keyOnPhone(mine);
  if (!key || !still()) return;
  const signer = key.phrase === IMPORTED_SECTION ? {address: key.address} : {index: key.index, address: key.address, phrase: key.phrase};
  const name = front?.name;
  const index = useVaults.getState().addSafe(owner, signer, {vault: at, network});
  if (name) useVaults.getState().rename(index, name);
  useWallet.getState().selectVault(index);
}

const run = () => void followOwner().catch(() => {});
/** The address the app says signs is the entry's in front, however that came to be in front. */
function keepAddress(): void {
  const {vaults, activeIndex} = useVaults.getState();
  const owner = vaults.find((v) => v.index === activeIndex)?.owner;
  const {address} = useWallet.getState();
  if (owner && address && address.toLowerCase() !== owner.toLowerCase()) useWallet.setState({account: null, address: owner});
}

/**
 * From the app's start on: now, and each time the network or the entry in front changes. The lists of wallets carry
 * one entry an address, its creator's: chosen there, one a multisig or another key owns here moves on to that entry.
 */
export function startFollowingOwner(): () => void {
  run();
  const offNetwork = useNetwork.subscribe((s, prev) => {
    if (s.network !== prev.network) run();
  });
  const offFront = useVaults.subscribe((s, prev) => {
    if (s.activeIndex === prev.activeIndex) return;
    keepAddress();
    run();
  });
  return () => {
    offNetwork();
    offFront();
  };
}

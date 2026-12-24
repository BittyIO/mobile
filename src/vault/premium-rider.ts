/**
 * Premium bought with the next write: the Premium box over a confirm button arms this, and the next
 * relayed write for that vault puts `buyPremium(asset)` in front of its own calls, in the same
 * transaction — so the operation itself already runs at the premium fee. Taken once; disarmed when
 * the write it was armed for is done, whether it went through or not.
 *
 * Kept free of app imports: the relay reads it, and the premium module imports the relay.
 */
import type {Address, Hex} from 'viem';

/** `calls`: the purchase, with any withdrawals it is paid from in front (vault/premium premiumCalls). */
type Rider = {calls: Hex[]; upgrade: boolean};
const riders = new Map<string, Rider>();
const keyOf = (vault: Address, network: string) => `${network}:${vault.toLowerCase()}`;

export function armPremiumRider(vault: Address, network: string, rider: Rider): void {
  riders.set(keyOf(vault, network), rider);
}

export function disarmPremiumRider(vault: Address, network: string): void {
  riders.delete(keyOf(vault, network));
}

/** The calls to put first, and whether the vault's own upgrade has to ride in front of it; once. */
export function takePremiumRider(vault: Address, network: string): {calls: Hex[]; upgrade: boolean} | null {
  const k = keyOf(vault, network);
  const r = riders.get(k);
  if (!r) return null;
  riders.delete(k);
  return r;
}

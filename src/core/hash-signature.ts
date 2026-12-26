import {keccak_256} from '@noble/hashes/sha3';
import {bytesToHex, utf8ToBytes} from '@noble/hashes/utils';

/**
 * viem's `hashSignature`, each answer kept. Metro puts it in place of viem's own (metro.config.js), which
 * hashes a function's signature again on every contract read and event decode, several milliseconds each
 * on a phone. The same text always has the same hash, and the app's contracts have a fixed few hundred.
 */
const kept = new Map<string, `0x${string}`>();

export function hashSignature(signature: string): `0x${string}` {
  let hash = kept.get(signature);
  if (!hash) kept.set(signature, (hash = `0x${bytesToHex(keccak_256(utf8ToBytes(signature)))}`));
  return hash;
}

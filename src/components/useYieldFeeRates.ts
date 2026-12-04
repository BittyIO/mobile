import {useEffect, useState} from 'react';
import type {Address} from 'viem';
import type {Network} from '@/core/chain';
import {fetchYieldFees} from '@/vault/yield-fee';
import {plannedProtocolUpgrade} from '@/vault/auto-upgrade';

/**
 * Bitty's share of what a position earns, in basis points, and a premium vault's: read from the clone
 * the vault runs, or — with Auto upgrade on — from the build the next call moves it to. `premium`
 * equals `full` where the build has no premium rate. Both 0 until read, and on a build with no fee.
 */
export function useYieldFeeRates(vault: Address | null | undefined, network: Network, protocol: string | null | undefined, nonce: unknown = 0) {
  const [rates, setRates] = useState<{full: number; premium: number}>({full: 0, premium: 0});
  useEffect(() => {
    if (!protocol) return;
    let live = true;
    const next = vault ? plannedProtocolUpgrade(vault, network, protocol) : null;
    const rate = (withPremium: boolean) =>
      next
        ? fetchYieldFees(null, network, [next], withPremium).then((m) => m.get(next.toLowerCase()) ?? 0)
        : fetchYieldFees(vault, network, [protocol as Address], withPremium).then((m) => m.get(protocol.toLowerCase()) ?? 0);
    Promise.all([rate(false), rate(true)])
      .then(([full, premium]) => live && setRates({full, premium}))
      .catch(() => live && setRates({full: 0, premium: 0}));
    return () => {
      live = false;
    };
  }, [vault, network, protocol, nonce]);
  return rates;
}

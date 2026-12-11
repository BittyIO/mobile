/**
 * Referrals (web api/referral): a friend who activates a smart wallet with a code gets 3 months of
 * Premium, and so does the code's smart wallet. Bitty's server grants both as premium passes, so
 * nothing here touches a contract. Codes and claims belong to the SMART WALLET's address, never the
 * owner, which changes with every signature under "New key after signing".
 *
 * A friend's code is CLAIMED AT ACTIVATION, never from an empty smart wallet: until then it waits on
 * this phone (the pending code), and the activation (vault/relay), which needs a deposit, signs and
 * sends it first (EIP-712 ReferralClaim(vault, code), by the owner the factory derives the vault
 * from). A code from a referral link (bitty.io/r/CODE) is FIXED: the first link opened wins, and
 * neither a later link nor a typed code replaces it. A typed code can be changed until activation.
 */
import {Platform} from 'react-native';
import {MMKV} from 'react-native-mmkv';
import {create} from 'zustand';
import type {Address} from 'viem';
import {API_BASE, apiUrl, isTronNetwork, type Network} from '@/core/chain';
import type {Signer} from '@/wallet/signer';

/**
 * On every platform. Premium is not SOLD in the iOS app (PREMIUM_SALE), but a referral gives it, it
 * does not sell it. Set to `Platform.OS !== 'ios'` to take it out of an iOS build for App Review.
 */
export const REFERRAL = Platform.OS === 'ios' || Platform.OS === 'android';

export type ReferralStatus = {
  /** The owner's own code; null until they have a smart wallet. */
  code: string | null;
  /** Referrals rewarded in the last year, of `cap`. */
  rewarded: number;
  cap: number;
  /** Months of Premium each side gets. */
  months: number;
  claimed: {code: string; granted: boolean} | null;
  /** No smart wallet yet and no code claimed: a friend's code can still be entered. */
  canClaim: boolean;
  /** Friends who used this code, newest first; missing from a server older than the history. */
  history?: ReferralHistoryItem[];
};

/** A friend's claim of the code: when, and whether the months came (unix seconds). */
export type ReferralHistoryItem = {claimedAt: number; grantedAt: number | null; rewarded: boolean};

export type ClaimRefusal = 'unknown-code' | 'own-code' | 'already-claimed' | 'has-smart-wallet' | 'failed';

/** As the server tidies a code: what is signed is what it checks. */
export const tidyCode = (raw: string) =>
  raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');

const CODE_RE = /^[0-9A-HJKMNP-TV-Z]{8}$/;

/** A tidied code, or null when it cannot be one. */
export const validCode = (raw: string): string | null => {
  const code = tidyCode(raw);
  return CODE_RE.test(code) ? code : null;
};

/** The link that carries a code. */
export const referralLink = (code: string) => `${API_BASE}/r/${code}`;

/** The code in a referral link: https://bitty.io/r/CODE, or the app's own bitty://r/CODE. */
export function codeFromUrl(url: string): string | null {
  const m = /^(?:https:\/\/(?:www\.)?bitty\.io\/r\/|bitty:\/\/r\/)([^/?#]+)/i.exec(url);
  return m ? validCode(decodeURIComponent(m[1])) : null;
}

export type PendingReferral = {code: string; fromLink: boolean};

const disk = new MMKV({id: 'bitty.referral'});

function readPending(): PendingReferral | null {
  try {
    const p = JSON.parse(disk.getString('pending') ?? 'null') as PendingReferral | null;
    return p && validCode(p.code) ? p : null;
  } catch {
    return null;
  }
}

/** The friend's code this phone will activate a smart wallet with. */
export const usePendingReferral = create<{pending: PendingReferral | null}>(() => ({pending: readPending()}));

function storePending(p: PendingReferral | null) {
  if (p) disk.set('pending', JSON.stringify(p));
  else disk.delete('pending');
  usePendingReferral.setState({pending: p});
}

/** Opened from a referral link: the first link wins and stays. Returns the code kept. */
export function setReferralFromLink(raw: string): PendingReferral | null {
  const have = readPending();
  const code = validCode(raw);
  if (have?.fromLink || !code) return have;
  const p = {code, fromLink: true};
  storePending(p);
  return p;
}

/** Typed by the owner; false when a link already fixed the code. Empty clears it. */
export function setTypedReferral(raw: string): boolean {
  if (readPending()?.fromLink) return false;
  const code = validCode(raw);
  storePending(code ? {code, fromLink: false} : null);
  return true;
}

/** Whether a code exists, before it is kept. */
export async function codeExists(code: string, network: Network): Promise<boolean | null> {
  const res = await fetch(apiUrl(`/api/referral?code=${code}`, network)).catch(() => null);
  const r = (await res?.json().catch(() => null)) as {valid?: boolean} | null;
  return r ? !!r.valid : null;
}

/**
 * Just before a smart wallet's activation: claim the pending code for it. The server only takes a
 * claim for a smart wallet not activated anywhere yet, which is why it comes first. Best effort: a
 * refused claim or no connection never stops the activation. Not on Tron (no premium passes there)
 * nor for a Safe owner (no ERC-1271 signature before it is deployed).
 */
export async function claimPendingReferral(o: {account: Signer; vault: Address; network: Network}): Promise<void> {
  const p = readPending();
  if (!p || !REFERRAL || isTronNetwork(o.network) || o.account.isContract) return;
  try {
    const refused = await claimReferral({account: o.account, vault: o.vault, network: o.network, code: p.code});
    // Claimed, or refused for good: done with. Only an unreachable server keeps it for next time.
    if (refused !== 'failed') storePending(null);
  } catch {
    // Signing failed: activate without it.
  }
}

export async function referralStatus(vault: Address, network: Network): Promise<ReferralStatus | null> {
  const res = await fetch(apiUrl(`/api/referral?vault=${vault}`, network));
  if (!res.ok) return null;
  return (await res.json()) as ReferralStatus;
}

export async function claimReferral(o: {account: Signer; vault: Address; network: Network; code: string}): Promise<ClaimRefusal | null> {
  const code = tidyCode(o.code);
  const signature = await o.account.signTypedData({
    domain: {name: 'Bitty Referral', version: '1'},
    types: {
      ReferralClaim: [
        {name: 'vault', type: 'address'},
        {name: 'code', type: 'string'},
      ],
    },
    primaryType: 'ReferralClaim',
    message: {vault: o.vault, code},
  });
  const res = await fetch(apiUrl('/api/referral', o.network), {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({vault: o.vault, owner: o.account.address, code, signature}),
  }).catch(() => null);
  const r = (await res?.json().catch(() => null)) as {ok?: boolean; reason?: string} | null;
  if (r?.ok) return null;
  const known: ClaimRefusal[] = ['unknown-code', 'own-code', 'already-claimed', 'has-smart-wallet'];
  return known.includes(r?.reason as ClaimRefusal) ? (r!.reason as ClaimRefusal) : 'failed';
}

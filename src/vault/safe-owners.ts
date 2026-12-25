/**
 * Change a multisig's owners and threshold from the app: add an owner, remove one, or change how
 * many must sign. No Safe{Wallet} needed.
 *
 * Each change is a Safe transaction the Safe makes to itself (`addOwnerWithThreshold`,
 * `removeOwner`, `changeThreshold`), valid once `threshold` owners have signed its EIP-712 `SafeTx`
 * hash. The owners' keys on this phone sign it here; once there are enough, it is sent.
 *
 * The network fee is paid by the smart wallet the multisig owns, as every other operation of it is:
 * the Safe transaction is then a MultiSend of the change and the wallet's `send` of the fee to the
 * relayer, which sends `execTransaction` and is paid inside it, all or nothing (web
 * api/safe/ownerChangeGas). The owners sign the fee with the change. Where the wallet cannot pay (no
 * wallet on this network, too little in its dollar coins, a server without the route), the change is
 * the Safe's own call alone and an owner key on this phone sends it and pays, as before.
 */
import {decodeFunctionData, encodeFunctionData, encodePacked, getAddress, hashTypedData, keccak256, parseAbi, size, toHex, zeroAddress, type Address, type Hex, type LocalAccount} from 'viem';
import {apiUrl, isTronNetwork, publicClientFor, type Network} from '@/core/chain';
import {NETWORKS} from '@/core/network-store';
import {IMPORTED_SECTION, useVaults, type VaultRef} from '@/core/vault-store';
import {ownerAnswer} from './owner-answer';
import {importedKeys, unlockImported} from '@/wallet/keyring';
import {unlockOwnKey} from '@/wallet/rotation';
import {deviceKeys, type DeviceKey} from './owned-vaults';
import {sendFromOwner} from './direct';
import {addSafeSignature, listSafeMessages, proposeSafeMessage, type SafeMessageStatus} from './safe';

const SAFE_ABI = parseAbi([
  'function getOwners() view returns (address[])',
  'function getThreshold() view returns (uint256)',
  'function nonce() view returns (uint256)',
  'function addOwnerWithThreshold(address owner, uint256 _threshold)',
  'function removeOwner(address prevOwner, address owner, uint256 _threshold)',
  'function changeThreshold(uint256 _threshold)',
  'function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures) payable returns (bool success)',
]);
const MULTISEND_ABI = parseAbi(['function multiSend(bytes transactions) payable']);
const VAULT_SEND_ABI = parseAbi(['function send(address recipient,address asset,uint256 amount,address[] withdrawProtocols,uint256[] withdrawAmounts)']);
/** Safe's MultiSendCallOnly (1.4.1, 1.3.0, 1.3.0 EIP-155): the only target a fee-paid change delegatecalls. */
const MULTISEND_CALL_ONLY = ['0x9641d764fc13c8B624c04430C7356C1C7C8102e2', '0x40A2aCCbd92BCA938b02010E17A5b8929b49130D', '0xA1dabEF33b3B82c7814B6D82A79e50F4AC44102B'].map((a) => a.toLowerCase());
const EXECUTION_SUCCESS = keccak256(toHex('ExecutionSuccess(bytes32,uint256)')).toLowerCase();
/** The head of a Safe's owner list: the "previous owner" of its first owner. */
const SENTINEL = '0x0000000000000000000000000000000000000001' as Address;

const SAFE_TX_TYPES = {
  SafeTx: [
    {name: 'to', type: 'address'},
    {name: 'value', type: 'uint256'},
    {name: 'data', type: 'bytes'},
    {name: 'operation', type: 'uint8'},
    {name: 'safeTxGas', type: 'uint256'},
    {name: 'baseGas', type: 'uint256'},
    {name: 'gasPrice', type: 'uint256'},
    {name: 'gasToken', type: 'address'},
    {name: 'refundReceiver', type: 'address'},
    {name: 'nonce', type: 'uint256'},
  ],
} as const;

export type SafeState = {owners: Address[]; threshold: number; nonce: bigint};

export type OwnerChange =
  | {kind: 'add'; owner: Address; threshold: number}
  | {kind: 'remove'; owner: Address; threshold: number}
  | {kind: 'threshold'; threshold: number};

/** The smart wallet paying a change's network fee: `fee` of its dollar coin `coin`, to `relayer`. */
export type OwnerChangeFee = {multiSend: Address; relayer: Address; vault: Address; coin: Address; decimals: number; fee: bigint};

/** What the Safe signs and runs: its own call (operation 0), or a MultiSend with the fee (1). */
type SafeCall = {to: Address; data: Hex; operation: 0 | 1};

/** The calls packed in a MultiSend: operation 1 byte, to 20, value 32, data length 32, data. */
function unpack(packed: Hex): {operation: number; to: Address; value: bigint; data: Hex}[] | null {
  const hex = packed.slice(2);
  const out: {operation: number; to: Address; value: bigint; data: Hex}[] = [];
  for (let i = 0; i < hex.length; ) {
    if (i + 170 > hex.length) return null;
    const len = Number(BigInt(`0x${hex.slice(i + 106, i + 170)}`));
    if (i + 170 + len * 2 > hex.length) return null;
    out.push({
      operation: parseInt(hex.slice(i, i + 2), 16),
      to: getAddress(`0x${hex.slice(i + 2, i + 42)}`),
      value: BigInt(`0x${hex.slice(i + 42, i + 106)}`),
      data: `0x${hex.slice(i + 170, i + 170 + len * 2)}`,
    });
    i += 170 + len * 2;
  }
  return out;
}

/** The change and the wallet's fee as one MultiSend, made by the Safe. */
function withFee(safe: Address, ownerData: Hex, f: OwnerChangeFee): SafeCall {
  const pay = encodeFunctionData({abi: VAULT_SEND_ABI, functionName: 'send', args: [f.relayer, f.coin, f.fee, [], []]});
  const leg = (to: Address, data: Hex) => encodePacked(['uint8', 'address', 'uint256', 'uint256', 'bytes'], [0, to, BigInt(0), BigInt(size(data)), data]).slice(2);
  const packed = `0x${leg(safe, ownerData)}${leg(f.vault, pay)}` as Hex;
  return {to: f.multiSend, operation: 1, data: encodeFunctionData({abi: MULTISEND_ABI, functionName: 'multiSend', args: [packed]})};
}

/**
 * A Safe transaction's owner change and, when the wallet pays for it, that fee — or null when it is
 * neither shape: the Safe's own call, or exactly [that call, the wallet's send to the relayer] in a
 * MultiSendCallOnly.
 */
function parseCall(safe: Address, to: string, operation: string | number, data: Hex): {ownerData: Hex; fee: OwnerChangeFee | null} | null {
  if (String(operation) === '0' && to.toLowerCase() === safe.toLowerCase()) return {ownerData: data, fee: null};
  if (String(operation) !== '1' || !MULTISEND_CALL_ONLY.includes(to.toLowerCase())) return null;
  try {
    const legs = unpack(decodeFunctionData({abi: MULTISEND_ABI, data}).args[0]);
    if (!legs || legs.length !== 2) return null;
    const [change, pay] = legs;
    if (change.operation !== 0 || change.value !== BigInt(0) || change.to.toLowerCase() !== safe.toLowerCase()) return null;
    if (pay.operation !== 0 || pay.value !== BigInt(0)) return null;
    const send = decodeFunctionData({abi: VAULT_SEND_ABI, data: pay.data});
    const [relayer, coin, fee, protocols, amounts] = send.args;
    if (protocols.length || amounts.length) return null;
    return {ownerData: change.data, fee: {multiSend: getAddress(to), relayer, vault: pay.to, coin, decimals: 0, fee}};
  } catch {
    return null;
  }
}

/**
 * What `change` costs with `vault` paying, from the server's quote: null when the wallet cannot pay
 * it (then an owner key pays, as before). The quote's Safe transaction is not taken as it is: the
 * change is encoded here, from the Safe's state now, with only the fee's terms from the server.
 */
export async function quoteOwnerChangeFee(network: Network, safe: Address, vault: Address, change: OwnerChange): Promise<OwnerChangeFee | null> {
  try {
    const state = await readSafeState(network, safe);
    checkOwnerChange(state, change);
    const data = ownerChangeData(state, change);
    const res = await fetch(apiUrl(`/api/safe/${safe}/owner-change/quote?vault=${vault}&data=${data}`, network));
    const json = (await res.json().catch(() => null)) as {ok?: boolean; quote?: {multiSend: string; relayer: string; vault: string; coin: string; decimals: number; fee: string}} | null;
    const q = json?.ok ? json.quote : null;
    if (!q || q.vault.toLowerCase() !== vault.toLowerCase() || !MULTISEND_CALL_ONLY.includes(q.multiSend.toLowerCase())) return null;
    return {multiSend: getAddress(q.multiSend), relayer: getAddress(q.relayer), vault, coin: getAddress(q.coin), decimals: Number(q.decimals), fee: BigInt(q.fee)};
  } catch {
    return null;
  }
}

/** The Safe's owners, threshold and nonce, read from the chain now (not the server's cached copy). */
export async function readSafeState(network: Network, safe: Address): Promise<SafeState> {
  const client = publicClientFor(network);
  const [owners, threshold, nonce] = await Promise.all([
    client.readContract({address: safe, abi: SAFE_ABI, functionName: 'getOwners'}),
    client.readContract({address: safe, abi: SAFE_ABI, functionName: 'getThreshold'}),
    client.readContract({address: safe, abi: SAFE_ABI, functionName: 'nonce'}),
  ]);
  return {owners: owners.map((o) => getAddress(o)), threshold: Number(threshold), nonce};
}

/**
 * This phone's keys by address: every imported private key, and each recovery-phrase key the wallet
 * list knows of — a multisig smart wallet's signer is usually one of a phrase's accounts, not an
 * imported key, and counting imported keys alone left such a wallet unable to change its owners.
 */
function keysOnPhone(): Map<string, DeviceKey> {
  const out = new Map<string, DeviceKey>();
  for (const k of deviceKeys(useVaults.getState().vaults)) out.set(k.address.toLowerCase(), k);
  for (const a of importedKeys()) out.set(a.toLowerCase(), {index: 0, address: a, phrase: IMPORTED_SECTION});
  return out;
}

/**
 * The multisigs on this phone (hidden ones too) that `key` is an owner of, on any network. The list
 * alone does not say: it knows only the one owner this phone signs with first, so a second owner's
 * key looked unused though a multisig needed it. `unknown` when one could not be read: never take
 * that as "not an owner".
 */
export async function multisigsOwnedBy(key: Address): Promise<{owned: VaultRef[]; unknown: boolean}> {
  const refs = useVaults.getState().vaults.filter((v) => v.safe);
  const answers = await Promise.all(
    refs.map(async (v) =>
      ownerAnswer(
        await Promise.all(
          NETWORKS.filter((n) => !isTronNetwork(n)).map(async (n) => {
            try {
              const code = await publicClientFor(n).getCode({address: v.safe!});
              return !code || code === '0x' ? null : (await readSafeState(n, v.safe!)).owners;
            } catch {
              return 'failed' as const;
            }
          }),
        ),
        key,
      ),
    ),
  );
  return {owned: refs.filter((_, i) => answers[i] === 'owner'), unknown: answers.includes('unknown')};
}

/** This phone's key at `address`, and where it comes from. Undefined if it is not on this phone. */
export const keyOnPhone = (address: Address): DeviceKey | undefined => keysOnPhone().get(address.toLowerCase());

/** The owners whose keys are on this phone, in the Safe's own order. */
export function ownersOnPhone(owners: Address[]): Address[] {
  const here = keysOnPhone();
  return owners.filter((o) => here.has(o.toLowerCase()));
}

/** The call the Safe makes to itself for `change`. */
export function ownerChangeData(state: SafeState, change: OwnerChange): Hex {
  switch (change.kind) {
    case 'add':
      return encodeFunctionData({abi: SAFE_ABI, functionName: 'addOwnerWithThreshold', args: [getAddress(change.owner), BigInt(change.threshold)]});
    case 'remove': {
      // The Safe keeps its owners as a linked list: removing one names the owner before it.
      const i = state.owners.findIndex((o) => o.toLowerCase() === change.owner.toLowerCase());
      if (i < 0) throw new Error('not an owner');
      const prev = i === 0 ? SENTINEL : state.owners[i - 1];
      return encodeFunctionData({abi: SAFE_ABI, functionName: 'removeOwner', args: [prev, state.owners[i], BigInt(change.threshold)]});
    }
    case 'threshold':
      return encodeFunctionData({abi: SAFE_ABI, functionName: 'changeThreshold', args: [BigInt(change.threshold)]});
  }
}

export class OwnerChangeError extends Error {
  constructor(readonly reason: 'not-enough-keys' | 'bad-threshold' | 'already-owner' | 'last-owner', readonly need = 0, readonly have = 0) {
    super(reason);
  }
}

/** Whether `change` is one the Safe accepts and this phone can sign alone. Throws {OwnerChangeError}. */
export function checkOwnerChange(state: SafeState, change: OwnerChange): void {
  const after = change.kind === 'add' ? state.owners.length + 1 : change.kind === 'remove' ? state.owners.length - 1 : state.owners.length;
  if (change.kind === 'add' && state.owners.some((o) => o.toLowerCase() === change.owner.toLowerCase())) throw new OwnerChangeError('already-owner');
  if (change.kind === 'remove' && state.owners.length <= 1) throw new OwnerChangeError('last-owner');
  if (change.threshold < 1 || change.threshold > after) throw new OwnerChangeError('bad-threshold');
  // One owner key here is enough to start a change; the other owners sign theirs where they are.
  const have = ownersOnPhone(state.owners).length;
  if (have < 1) throw new OwnerChangeError('not-enough-keys', 1, have);
}

/** The Safe transaction for `call` at `nonce`: no value, no gas refund to anyone. */
function safeTxFor(chainId: number, safe: Address, call: SafeCall, nonce: bigint) {
  return {
    domain: {chainId, verifyingContract: safe},
    types: SAFE_TX_TYPES,
    primaryType: 'SafeTx' as const,
    message: {
      to: call.to,
      value: BigInt(0),
      data: call.data,
      operation: call.operation,
      safeTxGas: BigInt(0),
      baseGas: BigInt(0),
      gasPrice: BigInt(0),
      gasToken: zeroAddress,
      refundReceiver: zeroAddress,
      nonce,
    },
  };
}

/** Unlock these owner keys on this phone, one Face ID each. Null if any prompt was cancelled. */
async function unlockAll(keys: Address[]): Promise<LocalAccount[] | null> {
  const here = keysOnPhone();
  const out: LocalAccount[] = [];
  for (const a of keys) {
    const k = here.get(a.toLowerCase());
    const acc = !k || k.phrase === IMPORTED_SECTION ? await unlockImported(a) : await unlockOwnKey(k.index, k.phrase, a);
    if (!acc) return null;
    // A phrase account at the wrong index would sign as someone else: the Safe would reject it.
    if (acc.address.toLowerCase() !== a.toLowerCase()) throw new Error(`Key mismatch for ${a}`);
    out.push(acc);
  }
  return out;
}

/** One owner's key, behind Face ID. Null if cancelled. */
export const unlockOwner = async (owner: Address): Promise<LocalAccount | null> => (await unlockAll([owner]))?.[0] ?? null;

/** `payer` first when it is among `keys`: it signs, and it is the one that sends. */
const payerFirst = (keys: Address[], payer?: Address) =>
  payer ? [...keys.filter((a) => a.toLowerCase() === payer.toLowerCase()), ...keys.filter((a) => a.toLowerCase() !== payer.toLowerCase())] : keys;

/** The relayer sends a wallet-paid change (web api/safe/[safe]/owner-change); its hash. */
async function relay(network: Network, safe: Address, call: SafeCall, nonce: bigint, signatures: Hex): Promise<Hex> {
  const res = await fetch(apiUrl(`/api/safe/${safe}/owner-change`, network), {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({to: call.to, data: call.data, operation: call.operation, nonce: nonce.toString(), signatures}),
  });
  const json = (await res.json().catch(() => null)) as {ok?: boolean; hash?: Hex; reason?: string; error?: string} | null;
  if (!res.ok || !json?.ok || !json.hash) throw new Error(`Multisig change not sent: ${json?.reason ?? json?.error ?? `HTTP ${res.status}`}`);
  return json.hash;
}

/**
 * Send execTransaction for `call` with the combined `signatures`: by the relayer when the wallet pays
 * (a MultiSend), else from `sender`, an owner key. Waits and checks it ran. Null if Face ID was cancelled.
 */
async function execute(network: Network, safe: Address, call: SafeCall, nonce: bigint, signatures: Hex, sender: () => Promise<LocalAccount | null>): Promise<Hex | null> {
  const client = publicClientFor(network);
  let hash: Hex;
  if (call.operation === 1) {
    hash = await relay(network, safe, call, nonce, signatures);
  } else {
    const account = await sender();
    if (!account) return null;
    const exec = encodeFunctionData({
      abi: SAFE_ABI,
      functionName: 'execTransaction',
      args: [safe, BigInt(0), call.data, 0, BigInt(0), BigInt(0), BigInt(0), zeroAddress, zeroAddress, signatures],
    });
    hash = (await sendFromOwner({account, network, to: safe, data: exec})).hash;
  }
  const receipt = await client.waitForTransactionReceipt({hash});
  if (receipt.status !== 'success') throw new Error(`Multisig change reverted (${hash})`);
  // A Safe whose inner call fails still mines (and still uses up its nonce): it logs
  // ExecutionFailure instead of ExecutionSuccess.
  const ok = receipt.logs.some((l) => l.address.toLowerCase() === safe.toLowerCase() && l.topics[0]?.toLowerCase() === EXECUTION_SUCCESS);
  if (!ok) throw new Error(`Multisig change did not run (${hash})`);
  return hash;
}

export type OwnerChangeResult = {kind: 'done'; hash: Hex} | {kind: 'pending'; status: SafeMessageStatus};

/**
 * Make `change`. The owners' keys on this phone sign it (Face ID each, at most `threshold` of them).
 * With enough of them it is executed at once; otherwise it is filed for the other owners, who sign
 * it on their own phones from this same page, and it runs once one of them brings it to the
 * threshold. With `fee` (see {quoteOwnerChangeFee}) the smart wallet pays the network fee and the
 * relayer sends it; without, `payer` (one of those keys) or else the first sends it and pays. Null if
 * a Face ID prompt was cancelled; throws what the send throws (OwnerGasShort: the payer needs gas).
 */
export async function applyOwnerChange(o: {network: Network; safe: Address; change: OwnerChange; payer?: Address; fee?: OwnerChangeFee | null}): Promise<OwnerChangeResult | null> {
  const state = await readSafeState(o.network, o.safe);
  checkOwnerChange(state, o.change);
  const data = ownerChangeData(state, o.change);
  const call: SafeCall = o.fee ? withFee(o.safe, data, o.fee) : {to: o.safe, data, operation: 0};
  const chainId = await publicClientFor(o.network).getChainId();
  const td = safeTxFor(chainId, o.safe, call, state.nonce);

  const local = payerFirst(ownersOnPhone(state.owners), o.payer).slice(0, state.threshold);
  const accounts = await unlockAll(local);
  if (!accounts) return null;
  const sigs = await Promise.all(accounts.map(async (acc) => ({owner: acc.address, sig: await acc.signTypedData(td)})));

  if (sigs.length >= state.threshold) {
    // The Safe wants its signatures ordered by owner address, ascending.
    const sorted = [...sigs].sort((a, b) => (BigInt(a.owner) < BigInt(b.owner) ? -1 : 1));
    const signatures = `0x${sorted.map((s) => s.sig.slice(2)).join('')}` as Hex;
    const hash = await execute(o.network, o.safe, call, state.nonce, signatures, async () => accounts[0]);
    return hash ? {kind: 'done', hash} : null;
  }
  let status = await proposeSafeMessage(o.network, o.safe, td, sigs[0].sig);
  for (const s of sigs.slice(1)) status = await addSafeSignature(o.network, status.messageHash, s.sig);
  return {kind: 'pending', status};
}

/** A filed Safe transaction, as one of the three changes, read from its own calldata. Null for any other. */
export function describeOwnerChange(status: SafeMessageStatus): OwnerChange | null {
  if (status.primaryType !== 'SafeTx') return null;
  const m = status.typedData.message;
  const parsed = parseCall(status.safe, String(m.to), String(m.operation), m.data as Hex);
  if (!parsed) return null;
  try {
    const d = decodeFunctionData({abi: SAFE_ABI, data: parsed.ownerData});
    if (d.functionName === 'addOwnerWithThreshold') return {kind: 'add', owner: getAddress(d.args[0]), threshold: Number(d.args[1])};
    if (d.functionName === 'removeOwner') return {kind: 'remove', owner: getAddress(d.args[1]), threshold: Number(d.args[2])};
    if (d.functionName === 'changeThreshold') return {kind: 'threshold', threshold: Number(d.args[0])};
  } catch {
    // not one of ours
  }
  return null;
}

/** The changes to `safe` filed and waiting for owners, newest first. */
export async function pendingOwnerChanges(network: Network, safe: Address): Promise<SafeMessageStatus[]> {
  return (await listSafeMessages(network, safe)).filter((m) => m.primaryType === 'SafeTx' && describeOwnerChange(m));
}

/** The fee the smart wallet pays for a filed change, or null when an owner key pays it. */
export function filedChangeFee(status: SafeMessageStatus): OwnerChangeFee | null {
  const m = status.typedData.message;
  return parseCall(status.safe, String(m.to), String(m.operation), m.data as Hex)?.fee ?? null;
}

/**
 * The typed data of a filed change, rebuilt here from its parts — never the server's own hash — and
 * checked to be a change the Safe makes to its owners: its own call, or that call with the smart
 * wallet's fee (what was shown is what is signed). Throws if the server's id does not match what it
 * hashes to here.
 */
function rebuild(status: SafeMessageStatus) {
  const m = status.typedData.message;
  if (String(m.value) !== '0' || !parseCall(status.safe, String(m.to), String(m.operation), m.data as Hex)) throw new Error('Not a change to this multisig');
  const call: SafeCall = {to: getAddress(String(m.to)), data: m.data as Hex, operation: String(m.operation) === '1' ? 1 : 0};
  const td = safeTxFor(Number(status.typedData.domain.chainId), status.safe, call, BigInt(String(m.nonce)));
  if (!describeOwnerChange(status)) throw new Error('Not an owner change');
  if (hashTypedData(td).toLowerCase() !== status.messageHash.toLowerCase()) throw new Error('message-mismatch');
  return td;
}

/**
 * Sign a filed change with the owners' keys on this phone that have not signed it yet (Face ID
 * each), and if that brings it to the threshold, execute it from `payer` (or the first of them).
 */
export async function signOwnerChange(o: {network: Network; status: SafeMessageStatus; payer?: Address}): Promise<OwnerChangeResult | null> {
  const td = rebuild(o.status);
  const state = await readSafeState(o.network, o.status.safe);
  const signed = new Set(o.status.signers.map((a) => a.toLowerCase()));
  const need = Math.max(0, state.threshold - o.status.signers.length);
  const mine = payerFirst(ownersOnPhone(state.owners).filter((a) => !signed.has(a.toLowerCase())), o.payer).slice(0, need);
  let status = o.status;
  if (mine.length) {
    const accounts = await unlockAll(mine);
    if (!accounts) return null;
    for (const acc of accounts) status = await addSafeSignature(o.network, status.messageHash, await acc.signTypedData(td));
  }
  if (!status.ready || !status.signature) return {kind: 'pending', status};
  return executeOwnerChange({network: o.network, status, payer: o.payer});
}

/**
 * Execute a filed change that has all its signatures: sent by the relayer when the smart wallet pays
 * its fee, else sent and paid for by an owner key on this phone.
 */
export async function executeOwnerChange(o: {network: Network; status: SafeMessageStatus; payer?: Address}): Promise<OwnerChangeResult | null> {
  const td = rebuild(o.status);
  if (!o.status.signature) throw new Error('Not signed by enough owners yet');
  const signature = o.status.signature;
  const call: SafeCall = {to: td.message.to, data: td.message.data, operation: td.message.operation === 1 ? 1 : 0};
  const sender = async () => {
    const state = await readSafeState(o.network, o.status.safe);
    const key = payerFirst(ownersOnPhone(state.owners), o.payer)[0] ?? o.payer;
    if (!key) throw new OwnerChangeError('not-enough-keys', 1, 0);
    return (await unlockAll([key]))?.[0] ?? null;
  };
  const hash = await execute(o.network, o.status.safe, call, td.message.nonce, signature, sender);
  return hash ? {kind: 'done', hash} : null;
}

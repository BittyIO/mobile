/**
 * A Ledger, as an account that signs (wallet/signer): the key stays on the device, and
 * every signature is confirmed there. The app only ever holds the address and its path.
 *
 * Ledger's Device Management Kit does the talking. It is loaded on first use: most phones never
 * connect a Ledger, and building it starts the Bluetooth manager.
 *
 * iPhones reach it over Bluetooth. Android uses the USB cable for now, which every Ledger has.
 */
import {Platform} from 'react-native';
import {
  getTypesForEIP712Domain,
  hashTypedData,
  hexToBytes,
  keccak256,
  parseTransaction,
  recoverAddress,
  serializeSignature,
  serializeTransaction,
  type Address,
  type Hex,
  type LocalAccount,
  type TransactionSerializable,
  type TypedDataDefinition,
} from 'viem';
import {toAccount} from 'viem/accounts';
import type {DeviceManagementKit, DiscoveredDevice, ExecuteDeviceActionReturnType} from '@ledgerhq/device-management-kit';
import type {SignerEth} from '@ledgerhq/device-signer-kit-ethereum';

export type LedgerDevice = DiscoveredDevice;
/** What the device is doing or waiting for: the kit's step, and what the user must do on the Ledger. */
export type LedgerStep = {step: string; needs: string};

/** The path of account `i`, as Ledger's own app and Bitty's phrases both derive it. No "m/": the kit's form. */
export const ledgerPath = (i: number) => `44'/60'/${i}'/0/0`;

let kit: DeviceManagementKit | null = null;
function dmk(): DeviceManagementKit {
  if (!kit) {
    const {DeviceManagementKitBuilder} = require('@ledgerhq/device-management-kit') as typeof import('@ledgerhq/device-management-kit');
    const transport =
      Platform.OS === 'android'
        ? (require('@ledgerhq/device-transport-kit-react-native-hid') as typeof import('@ledgerhq/device-transport-kit-react-native-hid')).RNHidTransportFactory
        : (require('@ledgerhq/device-transport-kit-react-native-ble') as typeof import('@ledgerhq/device-transport-kit-react-native-ble')).RNBleTransportFactory;
    kit = new DeviceManagementKitBuilder().addTransport(transport).build();
  }
  return kit;
}

/** The Ledgers in range, as they appear. iOS asks for Bluetooth the first time; Android asks for USB on connecting. Returns what stops the scan. */
export function scanLedgers(onDevices: (d: LedgerDevice[]) => void, onError: (e: Error) => void): () => void {
  const sub = dmk()
    .listenToAvailableDevices({})
    .subscribe({next: onDevices, error: (e: unknown) => onError(ledgerError(e))});
  return () => sub.unsubscribe();
}

export async function connectLedger(device: LedgerDevice): Promise<string> {
  try {
    return await dmk().connect({device});
  } catch (e) {
    throw ledgerError(e);
  }
}

export const disconnectLedger = (sessionId: string): Promise<void> => dmk().disconnect({sessionId});

export class LedgerError extends Error {
  constructor(
    message: string,
    /** The kit's error name, and the device's status word when it gave one (6985: refused on the device). */
    readonly tag: string,
    readonly code?: string,
  ) {
    super(message);
  }
}

export function ledgerError(e: unknown): LedgerError {
  if (e instanceof LedgerError) return e;
  const x = (e ?? {}) as {_tag?: string; errorCode?: string; message?: string; originalError?: {message?: string}};
  const tag = x._tag ?? 'Unknown';
  const said = x.message || x.originalError?.message || tag;
  return new LedgerError(`${said} (${tag}${x.errorCode ? ` ${x.errorCode}` : ''})`, tag, x.errorCode);
}

/** One of the kit's actions as a promise, its steps reported as they come. */
export function runAction<O>(
  // The kit types each action's error and steps on its own; only the output matters here.
  action: Pick<ExecuteDeviceActionReturnType<O, any, any>, 'observable'>,
  onStep?: (s: LedgerStep) => void,
): Promise<O> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const end = (f: () => void) => {
      if (settled) return;
      settled = true;
      f();
    };
    action.observable.subscribe({
      next: (s) => {
        const status = s.status as string;
        if (status === 'completed') end(() => resolve((s as {output: O}).output));
        else if (status === 'error') end(() => reject(ledgerError((s as {error: unknown}).error)));
        else if (status === 'stopped') end(() => reject(new LedgerError('Stopped', 'Stopped')));
        else if (status === 'pending') {
          const v = (s as {intermediateValue?: {step?: string; requiredUserInteraction?: string}}).intermediateValue;
          onStep?.({step: v?.step ?? '', needs: v?.requiredUserInteraction ?? 'none'});
        }
      },
      error: (e: unknown) => end(() => reject(ledgerError(e))),
      complete: () => end(() => reject(new LedgerError('The Ledger stopped answering', 'NoAnswer'))),
    });
  });
}

function signerFor(sessionId: string): SignerEth {
  const {SignerEthBuilder} = require('@ledgerhq/device-signer-kit-ethereum') as typeof import('@ledgerhq/device-signer-kit-ethereum');
  return new SignerEthBuilder({dmk: dmk(), sessionId}).build();
}

/** The address at `path`. With `check`, the Ledger shows it and waits for the user to confirm it there. */
export async function ledgerAddress(sessionId: string, path: string, check: boolean, onStep?: (s: LedgerStep) => void): Promise<Address> {
  const r = await runAction(signerFor(sessionId).getAddress(path, {checkOnDevice: check}), onStep);
  return r.address;
}

type RS = {r: Hex; s: Hex};

/**
 * Which of the two keys a signature could come from is `address`, or an error if neither is. The
 * device's `v` is not trusted for it: its form differs by payload, and a Ledger holding another
 * phrase would sign just as readily, for a wallet that is not the one on screen.
 */
export async function parityFor(address: Address, hash: Hex, sig: RS): Promise<0 | 1> {
  for (const yParity of [0, 1] as const) {
    const who = await recoverAddress({hash, signature: {...sig, yParity}}).catch(() => null);
    if (who?.toLowerCase() === address.toLowerCase()) return yParity;
  }
  throw new LedgerError('This Ledger does not hold the account on screen', 'WrongDevice');
}

/** The Ledger's key at `path` as an account. `signer` is the kit's, or a stand-in in tests. */
export function ledgerAccount(o: {
  sessionId: string;
  address: Address;
  path: string;
  onStep?: (s: LedgerStep) => void;
  signer?: Pick<SignerEth, 'signTransaction' | 'signTypedData'>;
}): LocalAccount {
  const signer = () => o.signer ?? signerFor(o.sessionId);
  return toAccount({
    address: o.address,
    async signTransaction(tx) {
      const unsigned = serializeTransaction(tx as TransactionSerializable);
      const {r, s} = await runAction(signer().signTransaction(o.path, hexToBytes(unsigned)), o.onStep);
      const yParity = await parityFor(o.address, keccak256(unsigned), {r, s});
      return serializeTransaction(parseTransaction(unsigned) as TransactionSerializable, {r, s, yParity});
    },
    async signTypedData(td) {
      const def = td as unknown as TypedDataDefinition & {domain?: Record<string, unknown>; types: Record<string, {name: string; type: string}[]>; message: Record<string, unknown>};
      const domain = def.domain ?? {};
      const {r, s} = await runAction(
        signer().signTypedData(o.path, {
          domain: {...domain, chainId: domain.chainId === undefined ? undefined : Number(domain.chainId)} as never,
          // Copied: the kit writes the domain's type into what it is given.
          types: {...def.types, EIP712Domain: getTypesForEIP712Domain({domain: domain as never})} as never,
          primaryType: def.primaryType,
          message: def.message,
        }),
        o.onStep,
      );
      const yParity = await parityFor(o.address, hashTypedData(td as never), {r, s});
      return serializeSignature({r, s, yParity});
    },
    async signMessage() {
      throw new LedgerError('Signing a message on a Ledger is not supported yet', 'Unsupported');
    },
  }) as LocalAccount;
}

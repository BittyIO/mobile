import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/screens/MakeMultisigScreen.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true},
}).outputText;
const vault = '0x0000000000000000000000000000000000000001';
const safe = '0x0000000000000000000000000000000000000002';
const owner = '0x0000000000000000000000000000000000000003';
const hash = `0x${'ab'.repeat(32)}`;
const replacementHash = `0x${'cd'.repeat(32)}`;
const receiptBlock = 42n;

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return {promise, resolve};
};

// As in vault-balances.test.mjs, run the production module with its React Native imports replaced.
// Render only this screen's element tree; child components and navigation are not under test.
function screen({finish = false, statusCheck = false, automatic = false, deployed = true, pendingTransfer = true, pendingAt = 1, initialOwner = owner, receipt, ownerRead = async () => safe, ownerAtReceipt = ownerRead} = {}) {
  const calls = {addSafe: 0, saved: [], relayed: 0, receipt: 0, owner: 0, ownerBlocks: [], alerts: []};
  const handover = {safe, owners: [owner], threshold: 1, factory: safe, data: '0x', ...(finish ? {acceptMessage: hash} : {}), ...(statusCheck ? {acceptTx: hash} : {})};
  let saved = handover;
  let readOwner = ownerRead;
  let readOwnerAtReceipt = ownerAtReceipt;
  const pending = pendingTransfer ? {address: safe, at: pendingAt} : null;
  const state = [automatic ? safe : initialOwner, 0, pending, false, handover, deployed, finish ? {ready: true, signature: '0x', signers: [owner], threshold: 1} : null, false, null, [''], 2, null, null, false, Math.floor(Date.now() / 1000)];
  let slot = 0;
  let effects = [];
  const element = (type, props, ...children) => ({type, props: {...props, children}});
  const react = {__esModule: true, default: {createElement: element}, useState: (initial) => { const i = slot++; return [i in state ? state[i] : typeof initial === 'function' ? initial() : initial, (value) => { state[i] = typeof value === 'function' ? value(state[i]) : value; }]; }, useCallback: (fn) => fn, useEffect: (fn) => effects.push(fn)};
  const vaultState = {vaults: [{index: 0, imported: true, signer: owner, owner}], activeIndex: 0,
    addSafe: () => { calls.addSafe++; return 1; }, rename: () => {}};
  const getReceipt = async () => { calls.receipt++; return {status: 'success', transactionHash: hash, blockNumber: receiptBlock, ...(await (receipt?.promise ?? {}))}; };
  const client = {waitForTransactionReceipt: getReceipt, getTransactionReceipt: getReceipt,
    readContract: async ({functionName, blockNumber}) => {
      if (functionName !== 'owner') throw Error(functionName);
      calls.owner++;
      calls.ownerBlocks.push(blockNumber);
      return blockNumber === undefined ? readOwner() : readOwnerAtReceipt();
    }};
  const useVaults = (selector) => selector(vaultState);
  useVaults.getState = () => vaultState;
  const modules = {
    react,
    'react-native': {StyleSheet: {create: (x) => x}, Keyboard: {dismiss: () => {}}, Alert: {alert: (...args) => calls.alerts.push(args)}},
    '@react-navigation/native': {useNavigation: () => ({dispatch: () => {}}), useFocusEffect: () => {}, StackActions: {popToTop: () => ({})}},
    viem: {getAddress: (a) => a, isAddress: () => false},
    '@/core/chain': {isTronNetwork: () => false, publicClientFor: () => client},
    '@/core/abi': {VAULT_OWNERSHIP_ABI: []},
    '@/core/network-store': {networkLabel: (n) => n},
    '@/core/vault-store': {IMPORTED_SECTION: 'imported', useVaults},
    '@/core/format': {asShown: (a) => a, shortAddress: (a) => a},
    '@/components/ClearBtn': {}, '@/vault/risk': {getRiskConfig: async () => ({timelock: 0n}), getPendingChanges: async () => pending ? [{kind: 'newOwner', ...pending}] : [], getLockLevel: async () => 0}, '@/vault/ownership': {},
    '@/vault/multisig-handover': {savedHandover: () => saved, saveHandover: (_n, _v, h) => { saved = h; calls.saved.push(h); },
      safeDeployed: async () => true, acceptAsMultisig: async () => { calls.relayed++; return hash; }},
    '@/vault/safe': {SafeSignaturePending: class extends Error {}, getSafeMessage: async () => state[6]},
    '@/vault/safe-finish': {finishSafeMessage: async () => { calls.relayed++; return {kind: 'tx', hash}; }},
    '@/components/Button': {Button: 'Button'}, '@/components/PendingRow': {PendingRow: 'PendingRow'}, '@/components/SettingsRow': {},
    '@/components/Toast': {showToast: () => {}},
    '@/components/useVaultWrite': {useVaultWrite: () => ({vault, network: 'sepolia', stable: {address: owner}, busy: null, ready: true})},
    '@/components/CopyButton': {}, '@/components/ScanIcon': {}, '@/components/QrScanner': {},
    '@/wallet/keyring': {unlockImported: async () => ({address: owner})},
    '@/wallet/rotation': {isOwnKey: (a, b) => a === b}, '@/wallet/store': {useWallet: (selector) => selector({address: owner})},
    '@/i18n': {useT: () => ({t: (key) => key})}, '@/theme': {useColors: () => ({}), useStyles: () => ({})},
  };
  const exports = {};
  runInNewContext(compiled, {exports, require: (id) => { if (!(id in modules)) throw Error(`Unexpected import ${id}`); return modules[id]; }, setInterval: () => 0, clearInterval: () => {}});
  const render = () => {
    slot = 0;
    effects = [];
    const tree = exports.MakeMultisigScreen();
    effects.forEach((effect) => effect());
    return tree;
  };
  const tree = render();
  const find = (node, title) => {
    if (!node || typeof node !== 'object') return null;
    if (node.type === 'Button' && node.props.title === title) return node;
    for (const child of node.props?.children ?? []) {
      const found = Array.isArray(child) ? child.map((x) => find(x, title)).find(Boolean) : find(child, title);
      if (found) return found;
    }
    return null;
  };
  const button = find(tree, statusCheck ? 'mobile.multisigsetup.check_status' : finish ? 'mobile.multisigsetup.finish' : 'mobile.multisigsetup.accept');
  assert.ok(button, 'expected handover action');
  return {
    press: button.props.onPress,
    pressButton: (title) => { const found = find(render(), title); assert.ok(found, `expected ${title}`); return found.props.onPress(); },
    confirmAlert: () => { const buttons = calls.alerts.at(-1)?.[2]; assert.ok(buttons); return buttons.at(-1).onPress(); },
    cancelAlert: () => { const buttons = calls.alerts.at(-1)?.[2]; assert.ok(buttons); return buttons[0].onPress?.(); },
    calls,
    rerender: render,
    hasButton: (title) => !!find(render(), title),
    pendingCancel: () => {
      const row = (function visit(node) {
        if (!node || typeof node !== 'object') return null;
        if (node.type === 'PendingRow') return node;
        for (const child of node.props?.children ?? []) {
          const found = Array.isArray(child) ? child.map(visit).find(Boolean) : visit(child);
          if (found) return found;
        }
        return null;
      })(render());
      return row?.props.onCancel;
    },
    setOwnerRead: (fn) => { readOwner = fn; readOwnerAtReceipt = fn; },
  };
}

test('an automatically settled vault still finishes from a confirmed owner read', () => {
  const {calls} = screen({automatic: true});
  assert.equal(calls.addSafe, 1);
  assert.equal(calls.saved.at(-1), null);
  assert.equal(calls.receipt, 0);
});

test('a saved acceptance hash offers a status check without resubmitting', async () => {
  const {press, calls} = screen({statusCheck: true, deployed: false, receipt: {promise: Promise.reject(new Error('still pending'))}, ownerRead: async () => owner});
  await press();
  assert.equal(calls.relayed, 0);
  assert.equal(calls.receipt, 1);
  assert.equal(calls.addSafe, 0);
  assert.equal(calls.saved.length, 0);
});

test('status check releases a reverted acceptance for retry', async () => {
  const {press, calls, hasButton} = screen({finish: true, statusCheck: true, receipt: {promise: Promise.resolve({status: 'reverted'})}, ownerRead: async () => owner});
  await press();
  assert.equal(calls.relayed, 0);
  assert.equal(calls.addSafe, 0);
  assert.equal(calls.saved.length, 1);
  assert.equal(calls.saved[0].acceptTx, undefined);
  assert.equal(hasButton('mobile.multisigsetup.finish'), true);
});

test('a reverted receipt with no pending transfer returns to setup without relaying', async () => {
  const {press, calls, hasButton} = screen({statusCheck: true, pendingTransfer: false, receipt: {promise: Promise.resolve({status: 'reverted'})}, ownerRead: async () => owner});
  await press();
  assert.equal(calls.saved.at(-1).acceptTx, undefined);
  assert.equal(calls.relayed, 0);
  assert.equal(hasButton('mobile.multisigsetup.start'), true);
});

for (const unavailable of [false, true]) {
  test(`saved acceptance remains checkable with no pending transfer and ${unavailable ? 'unavailable' : 'old'} owner read`, async () => {
    let confirmed = false;
    const receipt = {get promise() { return confirmed ? Promise.resolve({status: 'success'}) : Promise.reject(new Error('still pending')); }};
    const {press, calls, rerender, setOwnerRead, hasButton} = screen({
      statusCheck: true,
      pendingTransfer: false,
      initialOwner: unavailable ? null : owner,
      receipt,
      ownerRead: unavailable ? async () => { throw Error('RPC unavailable'); } : async () => owner,
    });
    assert.equal(hasButton('mobile.multisigsetup.check_status'), true);
    await press();
    assert.equal(calls.relayed, 0);
    assert.equal(calls.addSafe, 0);
    confirmed = true;
    setOwnerRead(async () => safe);
    await press();
    rerender();
    assert.equal(calls.relayed, 0);
    assert.equal(calls.addSafe, 1);
    assert.equal(calls.saved.at(-1), null);
  });
}

test('a later status check finishes after receipt and owner are confirmed', async () => {
  const {press, calls, rerender} = screen({statusCheck: true});
  await press();
  assert.equal(calls.relayed, 0);
  rerender();
  assert.equal(calls.addSafe, 1);
  assert.equal(calls.saved.at(-1), null);
});

test('a successful receipt with the old owner at its block releases the saved acceptance', async () => {
  const s = screen({finish: true, statusCheck: true, ownerRead: async () => owner, ownerAtReceipt: async () => owner});
  await s.press();
  assert.equal(s.calls.ownerBlocks.includes(receiptBlock), true);
  assert.equal(s.calls.addSafe, 0);
  assert.equal(s.calls.saved.at(-1).acceptTx, undefined);
  assert.equal(s.calls.saved.at(-1).acceptMessage, undefined, 'a successful transaction may have consumed the signed nonce');
  assert.equal(s.hasButton('mobile.multisigsetup.accept'), true);
  assert.equal(s.calls.relayed, 0);
});

test('a replaced transaction with a successful receipt cannot confirm an old owner', async () => {
  const s = screen({finish: true, receipt: {promise: Promise.resolve({status: 'success', transactionHash: replacementHash})}, ownerRead: async () => owner, ownerAtReceipt: async () => owner});
  await s.press();
  assert.equal(s.calls.addSafe, 0);
  assert.equal(s.calls.saved.at(-1).acceptMessage, undefined);
  assert.equal(s.calls.saved.at(-1).acceptTx, undefined);
  assert.equal(s.hasButton('mobile.multisigsetup.accept'), true);
});

test('an owner read at the receipt block cannot complete a handover if the current owner differs', async () => {
  const s = screen({finish: true, statusCheck: true, ownerRead: async () => owner, ownerAtReceipt: async () => safe});
  await s.press();
  assert.equal(s.calls.ownerBlocks.includes(receiptBlock), true);
  assert.equal(s.calls.addSafe, 0);
  assert.equal(s.calls.saved.length, 0);
  assert.equal(s.hasButton('mobile.multisigsetup.check_status'), true);
});

test('a later Safe owner can complete the handover even when the receipt block had the old owner', async () => {
  const s = screen({statusCheck: true, ownerRead: async () => safe, ownerAtReceipt: async () => owner});
  await s.press();
  s.rerender();
  assert.equal(s.calls.ownerBlocks.includes(receiptBlock), true);
  assert.equal(s.calls.saved.at(-1), null);
  assert.equal(s.calls.addSafe, 1);
});

for (const finish of [false, true]) {
  for (const receipt of [undefined, {status: 'success'}]) {
    const outcome = receipt ? 'successful receipt with old owner' : 'missing receipt';
    test(`${finish ? 'Finish' : 'Accept'}: ${outcome} can be deliberately restarted`, async () => {
      const s = screen({finish, statusCheck: true, receipt: {get promise() { return receipt ? Promise.resolve(receipt) : Promise.reject(new Error('not found')); }}, ownerRead: async () => owner});
      assert.equal(s.hasButton('mobile.multisigsetup.recover'), true);
      s.pressButton('mobile.multisigsetup.recover');
      assert.equal(s.calls.saved.length, 0, 'the warning must not clear the hash');
      await s.confirmAlert();
      assert.equal(s.calls.relayed, 0, 'recovery never submits on its own');
      assert.equal(s.calls.saved.at(-1).acceptTx, undefined);
      assert.equal(s.calls.saved.at(-1).acceptMessage, undefined, 'a fresh signature is needed if the old request executed');
      assert.equal(s.hasButton('mobile.multisigsetup.accept'), true);
    });
  }
}

test('recovery keeps the saved hash when the owner cannot be checked', async () => {
  const s = screen({statusCheck: true, receipt: {get promise() { return Promise.reject(new Error('not found')); }}, ownerRead: async () => { throw Error('RPC unavailable'); }});
  s.pressButton('mobile.multisigsetup.recover');
  await s.confirmAlert();
  assert.equal(s.calls.saved.length, 0);
  assert.equal(s.calls.relayed, 0);
  assert.equal(s.hasButton('mobile.multisigsetup.check_status'), true);
});

test('dismissing the recovery warning keeps the saved transaction and actions unchanged', () => {
  const s = screen({finish: true, statusCheck: true, ownerRead: async () => owner});
  s.pressButton('mobile.multisigsetup.recover');
  s.cancelAlert();
  assert.equal(s.calls.alerts.length, 1);
  assert.equal(s.calls.saved.length, 0);
  assert.equal(s.hasButton('mobile.multisigsetup.check_status'), true);
  assert.equal(s.hasButton('mobile.multisigsetup.finish'), false);
});

test('recovery rechecks a reverted receipt and restores the existing Finish signatures', async () => {
  const s = screen({finish: true, statusCheck: true, receipt: {promise: Promise.resolve({status: 'reverted'})}, ownerRead: async () => owner});
  s.pressButton('mobile.multisigsetup.recover');
  await s.confirmAlert();
  assert.equal(s.calls.saved.at(-1).acceptTx, undefined);
  assert.equal(s.calls.saved.at(-1).acceptMessage, hash);
  assert.equal(s.hasButton('mobile.multisigsetup.finish'), true);
  assert.equal(s.calls.relayed, 0);
});

test('Finish recovery restores the pending handover Cancel action', async () => {
  const s = screen({finish: true, statusCheck: true, pendingAt: Math.floor(Date.now() / 1000) + 3600, ownerRead: async () => owner});
  assert.equal(s.pendingCancel(), undefined);
  s.pressButton('mobile.multisigsetup.recover');
  await s.confirmAlert();
  assert.equal(typeof s.pendingCancel(), 'function');
  assert.equal(s.calls.relayed, 0);
});

test('recovery with no pending transfer returns to setup without resubmitting', async () => {
  const s = screen({finish: true, statusCheck: true, pendingTransfer: false, ownerRead: async () => owner});
  s.pressButton('mobile.multisigsetup.recover');
  await s.confirmAlert();
  assert.equal(s.hasButton('mobile.multisigsetup.start'), true);
  assert.equal(s.calls.relayed, 0);
});

test('recovery completes instead of restarting when the latest receipt and owner confirm the Safe', async () => {
  const s = screen({finish: true, statusCheck: true, ownerRead: async () => safe});
  s.pressButton('mobile.multisigsetup.recover');
  await s.confirmAlert();
  assert.equal(s.calls.saved.at(-1), null);
  assert.equal(s.calls.addSafe, 1);
  assert.equal(s.calls.relayed, 0);
});

for (const finish of [false, true]) {
  const action = finish ? 'Finish' : 'Accept';
  test(`${action}: a pending receipt leaves the handover and wallet unchanged`, async () => {
    const receipt = deferred();
    const {press, calls} = screen({finish, receipt});
    const pending = press();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(calls.relayed, 1);
    assert.equal(calls.addSafe, 0);
    assert.equal(calls.saved.includes(null), false);
    assert.equal(calls.saved.at(-1).acceptTx, hash);
    receipt.resolve({status: 'success'});
    await pending;
    assert.equal(calls.addSafe, 1);
  });

  test(`${action}: a reverted receipt does not finish and remains retryable`, async () => {
    const {press, calls, hasButton} = screen({finish, receipt: {promise: Promise.resolve({status: 'reverted'})}});
    await press();
    assert.equal(calls.addSafe, 0);
    assert.equal(calls.saved.includes(null), false);
    assert.equal(calls.saved.at(-1).acceptTx, undefined);
    assert.equal(hasButton(finish ? 'mobile.multisigsetup.finish' : 'mobile.multisigsetup.accept'), true);
  });

  test(`${action}: a successful receipt requires the Safe to be read as owner`, async () => {
    const {press, calls} = screen({finish});
    await press();
    assert.equal(calls.addSafe, 1);
    assert.ok(calls.owner > 0);
    assert.equal(calls.saved.at(-1), null);
  });

  test(`${action}: an inconclusive owner read preserves the handover`, async () => {
    const {press, calls} = screen({finish, ownerRead: async () => { throw Error('RPC unavailable'); }});
    await press();
    assert.equal(calls.addSafe, 0);
    assert.equal(calls.saved.includes(null), false);
    assert.equal(calls.saved.at(-1).acceptTx, hash);
  });

  test(`${action}: a successful receipt without Safe ownership starts a new acceptance`, async () => {
    const {press, calls, hasButton} = screen({finish, ownerRead: async () => owner});
    await press();
    assert.equal(calls.addSafe, 0);
    assert.equal(calls.ownerBlocks.includes(receiptBlock), true);
    assert.equal(calls.saved.at(-1).acceptTx, undefined);
    assert.equal(calls.saved.at(-1).acceptMessage, undefined);
    assert.equal(hasButton('mobile.multisigsetup.accept'), true);
  });
}

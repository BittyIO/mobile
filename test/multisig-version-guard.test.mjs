import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const vault = '0x0000000000000000000000000000000000000001';
const safe = '0x0000000000000000000000000000000000000002';
const owner = '0x0000000000000000000000000000000000000003';
const hash = `0x${'ab'.repeat(32)}`;

function setup(version) {
  const calls = {relay: [], versions: 0};
  const saved = new Map();
  const source = readFileSync(new URL('../src/vault/multisig-handover.ts', import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText;
  const modules = {
    'react-native-mmkv': {MMKV: class {
      getString(key) { return saved.get(key); }
      set(key, value) { saved.set(key, value); }
      delete(key) { saved.delete(key); }
    }},
    viem: {getAddress: (address) => address},
    '@/core/chain': {apiUrl: (path) => path, publicClientFor: () => ({waitForTransactionReceipt: async () => ({status: 'success'})})},
    '@/core/abi': {VAULT_OWNERSHIP_ABI: [], VAULT_PAYMENTS_ABI: []},
    '@/i18n': {translate: (_language, key) => key},
    '@/core/language-store': {useLanguage: {getState: () => ({language: 'en'})}},
    './safe-create': {planNewSafe: async () => { throw Error('not used'); }},
    './relay': {relayVaultMulticall: async (args) => { calls.relay.push(args); return {hash}; }},
    './manage': {vaultImplVersion: async () => { calls.versions++; return version; }},
  };
  const exports = {};
  runInNewContext(compiled, {
    exports,
    require: (id) => {
      if (!(id in modules)) throw Error(`Unexpected import: ${id}`);
      return modules[id];
    },
    fetch: async () => ({ok: true, json: async () => ({ok: true})}),
  });
  const plan = {safe: {address: safe, factory: safe, data: '0x'}, owners: [owner], threshold: 1, relayer: owner, coin: owner, decimals: 6, fee: 1n};
  const start = () => exports.startHandover({account: {address: owner}, vault, network: 'sepolia', stableCoin: owner}, plan);
  return {start, calls, saved};
}

test('a legacy vault cannot start an automatic multisig handover', async () => {
  for (const version of [0, 1_000_003]) {
    const s = setup(version);
    await assert.rejects(s.start(), {message: 'mobile.multisigsetup.version_required'});
    assert.equal(s.calls.relay.length, 0);
    assert.equal(s.calls.versions, 1);
    assert.equal(s.saved.size, 0);
  }
});

test('vault 1.0.4 can start the automatic handover', async () => {
  const s = setup(1_000_004);
  assert.equal(await s.start(), hash);
  assert.equal(s.calls.relay.length, 1);
  assert.equal(s.calls.relay[0].calls[0].functionName, 'transferOwnership');
  assert.equal(s.calls.versions, 1);
});

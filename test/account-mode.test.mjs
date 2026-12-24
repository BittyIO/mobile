import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const source = readFileSync(new URL('../src/core/account-mode.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
const KEY = '0x1111111111111111111111111111111111111111';

/** The module on a phone with one wallet, its storage in memory. */
function load({vaults = [{index: 0, owner: KEY}], at = () => '0x2222222222222222222222222222222222222222'} = {}) {
  class MMKV {
    m = new Map();
    getString(k) { return typeof this.m.get(k) === 'string' ? this.m.get(k) : undefined; }
    getBoolean(k) { return typeof this.m.get(k) === 'boolean' ? this.m.get(k) : undefined; }
    set(k, v) { this.m.set(k, v); }
    getAllKeys() { return [...this.m.keys()]; }
    clearAll() { this.m.clear(); }
  }
  const state = {vaults, activeIndex: 0};
  const stubs = {
    'react-native-mmkv': {MMKV},
    '@/core/network-store': {useNetwork: {getState: () => ({network: 'mainnet'})}},
    '@/core/vault-store': {useVaults: {getState: () => state}, keyIndexOf: () => 0, phraseOf: () => 'main', vaultNumber: () => 1},
    '@/core/active-vault': {vaultAddressOf: at, activeEntryOn: (n) => state.vaults.find((v) => at(v, n))},
  };
  const mod = {};
  runInNewContext(compiled, {exports: mod, require: (id) => stubs[id] ?? require(id)});
  return mod;
}

test('switching the general wallet on stays on the smart wallet, whatever was in front before', () => {
  const m = load();
  m.useGeneralWallet.getState().set(true);
  assert.equal(m.activeAccount().kind, 'vault');
  assert.equal(m.activeAccount().canSwitch, true);

  // Left on the general wallet, by the switch and by choosing it on the list, then off and on again.
  m.toggleAccount('mainnet');
  m.useAccountModes.getState().set('mainnet', KEY, 'wallet');
  assert.equal(m.activeAccount().kind, 'wallet');
  m.useGeneralWallet.getState().set(false);
  assert.equal(m.activeAccount().kind, 'vault');
  m.useGeneralWallet.getState().set(true);
  assert.equal(m.activeAccount().kind, 'vault');

  // And the switch on Overview still goes there.
  m.toggleAccount('mainnet');
  assert.equal(m.activeAccount().kind, 'wallet');
});

test('another network’s account is the same kind as the one in front, whatever was saved there', () => {
  const m = load();
  const VAULT = '0x2222222222222222222222222222222222222222';
  m.useGeneralWallet.getState().set(true);
  // Smart wallet in front on Ethereum, the general one last chosen on Base.
  m.useAccountModes.getState().set('base', KEY, 'wallet');
  assert.equal(m.activeAccount().kind, 'vault');
  assert.equal(m.accountOn('base').address, VAULT);
  // Moving there by tapping an asset keeps the smart wallet.
  m.keepKindOn('base');
  assert.equal(m.activeAccount('base').address, VAULT);
  // And the other way round.
  m.useAccountModes.getState().set('mainnet', KEY, 'wallet');
  assert.equal(m.accountOn('base').address, KEY);
  m.keepKindOn('base');
  assert.equal(m.activeAccount('base').address, KEY);
});

test('a multisig added on one network is still read at its address on the others', () => {
  const VAULT = '0x3333333333333333333333333333333333333333';
  const m = load({vaults: [{index: 0, owner: KEY, safe: KEY, vault: VAULT, network: 'sepolia'}], at: (v, n) => (v.network === n ? v.vault : null)});
  assert.equal(m.accountOn('base').address, null);
  assert.equal(m.readAddressOn('mainnet'), VAULT);
  assert.equal(m.readAddressOn('base'), VAULT);
});
